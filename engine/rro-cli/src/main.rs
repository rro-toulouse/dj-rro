//! Banc d'essai du moteur, sans graphisme (engine.md §1).
//!
//! `rro-cli render <mix> -o <sortie.wav> [--script <script.json>]` : rend un Mix hors ligne.
//! Sans script, du Pré-roll jusqu'à la fin ; avec un script, en rejouant ses commandes de transport.
//!
//! `rro-cli play <mix> [--from <s>]` : joue un Mix sur la sortie audio par défaut, du Pré-roll
//! (ou de `--from` secondes) jusqu'à la fin. Le clavier pilote le Crossfader (← → ↓ Espace, 1 à 9),
//! P met en pause et Q quitte ; une ligne d'état montre la Song Position et le Crossfader.
//! Avec `--wii`, la platine Wii s'ajoute au clavier (calibration de `wii-calibrate`).
//! Avec `--midi <port>`, un contrôleur MIDI s'y ajoute aussi, selon `--midi-mapping <fichier>` ou,
//! sans fichier, le mapping enregistré pour ce port par `midi-learn`.
//!
//! `rro-cli midi-list` liste les ports d'entrée MIDI ; `rro-cli midi-learn --port <port>
//! [-o <mapping.json>] [--attente <s>]` apprend le mapping d'un contrôleur (PRD M7b, #160).
//!
//! `rro-cli golden-compare <expected.wav> <rendu.wav>` : compare un rendu à un golden WAV, à la
//! tolérance des tests golden ; en erreur, donne le premier bloc hors tolérance et le pire bloc,
//! en dBFS (PRD M12 : les rendus du navigateur).
//!
//! `rro-cli chart-from-midi <chart.mid> <dossier-du-mix> --difficulty <d> [--force]` : convertit
//! un Chart charté dans REAPER en `chart_<d>.json` du Mix, puis recharge le Mix
//! (`docs/import/midi.md`).
//!
//! `rro-cli chart-to-midi <dossier-du-mix> --difficulty <d> -o <chart.mid> [--force]` : l'inverse,
//! le Chart d'une Difficulté en MIDI, à retoucher dans REAPER.
//!
//! `rro-cli judge-trace <mix> <script.json> --difficulty <d> -o <trace.json>` : rend hors ligne la
//! Partie scriptée et écrit ce que voit le Judge, ses Notes et ses Engine Events (PRD M13,
//! `engine/tests/golden/judge/README.md`).

mod judge_trace;
mod jugement;
mod midi;

use jugement::{Fenetres, Jugement, Verdict};

use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::time::{Duration, Instant};

use rro_adapters::{
    golden, open_terminal_keyboard, wav, AppKey, CpalBackend, NativeMixSource, OfflineBackend,
    Script, SymphoniaDecoder,
};
use rro_core::ports::{AudioBackend, MixSource};
use rro_core::{
    channel_with_effects, frames_from_us, Command, CrossfaderZone, Difficulty, EngineEvent,
    EngineEventKind, InputPump, Renderer, RendererConfig, Snapshot, TransportCommand,
    TransportState, ZoneKind, SAMPLE_RATE,
};
use rro_import::midi::chart_from_midi;
use rro_import::midi_export::export_chart_midi;

const USAGE_RENDER: &str = "rro-cli render <mix> -o <sortie.wav> [--script <script.json>]";
const USAGE_PLAY: &str = "rro-cli play <mix> [--from <s>] [--difficulty <d>] [--wii] [--midi <port> [--midi-mapping <fichier>]] [--scratch-smoothing <ms>] [--scratch-ref <tours/s>] [--platter-window <ms>] [--rewind-speed <tours/s>] [--rewind-duration <ms>] [--rewind-effect <ms>] [--perfect-window <ms>] [--good-window <ms>]";
const USAGE_CHART_FROM_MIDI: &str =
    "rro-cli chart-from-midi <chart.mid> <dossier-du-mix> --difficulty <d> [--force]";
const USAGE_CHART_TO_MIDI: &str =
    "rro-cli chart-to-midi <dossier-du-mix> --difficulty <d> -o <chart.mid> [--force]";
const USAGE_GOLDEN_COMPARE: &str = "rro-cli golden-compare <expected.wav> <rendu.wav>";
const USAGE_JUDGE_TRACE: &str =
    "rro-cli judge-trace <mix> <script> --difficulty <d> -o <trace.json>";
const USAGE_MIDI_LIST: &str = "rro-cli midi-list";
const USAGE_MIDI_LEARN: &str =
    "rro-cli midi-learn --port <port> [-o <mapping.json>] [--attente <s>]";
const USAGE_WII_DUMP: &str = "rro-cli wii-dump [--record <fichier.jsonl>] [--duration <s>]";
const USAGE_WII_CALIBRATE: &str = "rro-cli wii-calibrate [--settings <fichier.json>]";
const USAGE: &str = "usage :\n  rro-cli render <mix> -o <sortie.wav> [--script <script.json>]\n  rro-cli play <mix> [--from <s>] [--difficulty <d>] [--wii] [--midi <port> [--midi-mapping <fichier>]] [--scratch-smoothing <ms>] [--scratch-ref <tours/s>] [--platter-window <ms>] [--rewind-speed <tours/s>] [--rewind-duration <ms>] [--rewind-effect <ms>] [--perfect-window <ms>] [--good-window <ms>]\n  rro-cli wii-dump [--record <fichier.jsonl>] [--duration <s>]\n  rro-cli wii-calibrate [--settings <fichier.json>]
  rro-cli midi-list
  rro-cli midi-learn --port <port> [-o <mapping.json>] [--attente <s>]
  rro-cli chart-from-midi <chart.mid> <dossier-du-mix> --difficulty <d> [--force]
  rro-cli chart-to-midi <dossier-du-mix> --difficulty <d> -o <chart.mid> [--force]
  rro-cli golden-compare <expected.wav> <rendu.wav>
  rro-cli judge-trace <mix> <script> --difficulty <d> -o <trace.json>";

/// Taille des buffers du rendu hors ligne.
const BLOCK_FRAMES: usize = 128;

/// Garde-fou : un rendu ne dépasse pas une heure.
const MAX_FRAMES: usize = 3600 * SAMPLE_RATE as usize;

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let resultat = match args.first().map(String::as_str) {
        Some("render") => parse_render(&args[1..]).and_then(|r| render(&r)),
        Some("play") => parse_play(&args[1..]).and_then(|p| play(&p)),
        Some("wii-dump") => parse_wii_dump(&args[1..]).and_then(|d| wii_dump(&d)),
        Some("wii-calibrate") => parse_wii_calibrate(&args[1..]).and_then(|c| wii_calibrate(&c)),
        Some("midi-list") => match &args[1..] {
            [] => midi::lister(rro_adapters::midi::list_ports, &mut std::io::stdout()),
            _ => Err(format!("usage : {USAGE_MIDI_LIST}")),
        },
        Some("midi-learn") => parse_midi_learn(&args[1..]).and_then(|m| midi_learn(&m)),
        Some("chart-from-midi") => {
            parse_chart_from_midi(&args[1..]).and_then(|c| convertir_chart_midi(&c))
        }
        Some("chart-to-midi") => {
            parse_chart_to_midi(&args[1..]).and_then(|c| exporter_chart_midi(&c))
        }
        Some("golden-compare") => match &args[1..] {
            [attendu, rendu] => golden_compare(Path::new(attendu), Path::new(rendu)),
            _ => Err(format!("usage : {USAGE_GOLDEN_COMPARE}")),
        },
        Some("judge-trace") => parse_judge_trace(&args[1..]).and_then(|t| ecrire_judge_trace(&t)),
        _ => Err(USAGE.to_string()),
    };
    match resultat {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("rro-cli : {message}");
            ExitCode::FAILURE
        }
    }
}

/// Compare `rendu` au golden `attendu` (`rro_adapters::golden`).
fn golden_compare(attendu: &Path, rendu: &Path) -> Result<(), String> {
    let lire = |chemin: &Path| {
        wav::read(chemin).map_err(|e| format!("lecture de {} : {e}", chemin.display()))
    };
    let (attendu_pcm, rendu_pcm) = (lire(attendu)?, lire(rendu)?);
    match golden::compare(&rendu_pcm, &attendu_pcm) {
        Ok(()) => {
            println!(
                "{} : conforme à {} ({} dBFS par bloc de {} frames)",
                rendu.display(),
                attendu.display(),
                golden::THRESHOLD_DBFS,
                golden::BLOCK_FRAMES
            );
            Ok(())
        }
        Err(ecart @ golden::Mismatch::Length { .. }) => {
            Err(format!("{} : {ecart}", rendu.display()))
        }
        Err(ecart) => {
            let (index, dbfs) =
                golden::worst_block(&rendu_pcm, &attendu_pcm).expect("un bloc hors tolérance");
            Err(format!(
                "{} : {ecart} ; pire bloc {index} (t = {:.4} s) : {dbfs:.1} dBFS",
                rendu.display(),
                golden::block_time_s(index)
            ))
        }
    }
}

struct JudgeTraceArgs {
    mix: PathBuf,
    script: PathBuf,
    difficulty: Difficulty,
    sortie: PathBuf,
}

fn parse_judge_trace(args: &[String]) -> Result<JudgeTraceArgs, String> {
    let usage = || format!("usage : {USAGE_JUDGE_TRACE}");
    let [mix, script, options @ ..] = args else {
        return Err(usage());
    };
    let mut difficulty = None;
    let mut sortie = None;
    let mut options = options.iter();
    while let Some(option) = options.next() {
        let valeur = options.next().ok_or_else(usage)?;
        match option.as_str() {
            "--difficulty" if difficulty.is_none() => {
                difficulty = Some(Difficulty::from_name(valeur).ok_or_else(|| {
                    let noms: Vec<&str> = Difficulty::ALL.iter().map(|d| d.name()).collect();
                    format!("--difficulty attend {}, pas « {valeur} »", noms.join(", "))
                })?);
            }
            "-o" if sortie.is_none() => sortie = Some(PathBuf::from(valeur)),
            _ => return Err(usage()),
        }
    }
    Ok(JudgeTraceArgs {
        mix: PathBuf::from(mix),
        script: PathBuf::from(script),
        difficulty: difficulty.ok_or_else(usage)?,
        sortie: sortie.ok_or_else(usage)?,
    })
}

fn ecrire_judge_trace(args: &JudgeTraceArgs) -> Result<(), String> {
    let script = lire_script(&args.script)?;
    let mix = NativeMixSource::new(SymphoniaDecoder)
        .load(&args.mix, Some(args.difficulty))
        .map_err(|e| format!("chargement de {} : {e}", args.mix.display()))?;
    let trace = judge_trace::tracer(mix, args.difficulty, &script, MAX_FRAMES)?;
    std::fs::write(&args.sortie, trace)
        .map_err(|e| format!("écriture de {} : {e}", args.sortie.display()))?;
    println!("{} : trace du Judge écrite", args.sortie.display());
    Ok(())
}

struct RenderArgs {
    mix: PathBuf,
    sortie: PathBuf,
    script: Option<PathBuf>,
}

fn parse_render(args: &[String]) -> Result<RenderArgs, String> {
    let (mix, options) = args
        .split_first()
        .ok_or_else(|| format!("usage : {USAGE_RENDER}"))?;
    let mut sortie = None;
    let mut script = None;
    let mut options = options.iter();
    while let Some(option) = options.next() {
        let valeur = options
            .next()
            .ok_or_else(|| format!("usage : {USAGE_RENDER}"))?;
        match option.as_str() {
            "-o" if sortie.is_none() => sortie = Some(PathBuf::from(valeur)),
            "--script" if script.is_none() => script = Some(PathBuf::from(valeur)),
            _ => return Err(format!("usage : {USAGE_RENDER}")),
        }
    }
    Ok(RenderArgs {
        mix: PathBuf::from(mix),
        sortie: sortie.ok_or_else(|| format!("usage : {USAGE_RENDER}"))?,
        script,
    })
}

#[derive(Debug)]
struct ChartFromMidiArgs {
    midi: PathBuf,
    mix: PathBuf,
    difficulty: Difficulty,
    force: bool,
}

fn parse_chart_from_midi(args: &[String]) -> Result<ChartFromMidiArgs, String> {
    let usage = || format!("usage : {USAGE_CHART_FROM_MIDI}");
    let mut chemins = Vec::new();
    let mut difficulty = None;
    let mut force = false;
    let mut args = args.iter();
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--force" if !force => force = true,
            "--difficulty" if difficulty.is_none() => {
                let valeur = args.next().ok_or_else(usage)?;
                difficulty = Some(Difficulty::from_name(valeur).ok_or_else(|| {
                    let noms: Vec<&str> = Difficulty::ALL.iter().map(|d| d.name()).collect();
                    format!("--difficulty attend {}, pas « {valeur} »", noms.join(", "))
                })?);
            }
            option if option.starts_with("--") => return Err(usage()),
            chemin => chemins.push(PathBuf::from(chemin)),
        }
    }
    let (Ok([midi, mix]), Some(difficulty)) = (<[PathBuf; 2]>::try_from(chemins), difficulty)
    else {
        return Err(usage());
    };
    Ok(ChartFromMidiArgs {
        midi,
        mix,
        difficulty,
        force,
    })
}

/// `--difficulty <d>` lu, ou le message qui donne les Difficultés connues.
fn lire_difficulte(valeur: &str) -> Result<Difficulty, String> {
    Difficulty::from_name(valeur).ok_or_else(|| {
        let noms: Vec<&str> = Difficulty::ALL.iter().map(|d| d.name()).collect();
        format!("--difficulty attend {}, pas « {valeur} »", noms.join(", "))
    })
}

#[derive(Debug)]
struct ChartToMidiArgs {
    mix: PathBuf,
    sortie: PathBuf,
    difficulty: Difficulty,
    force: bool,
}

fn parse_chart_to_midi(args: &[String]) -> Result<ChartToMidiArgs, String> {
    let usage = || format!("usage : {USAGE_CHART_TO_MIDI}");
    let (mut mix, mut sortie, mut difficulty, mut force) = (None, None, None, false);
    let mut args = args.iter();
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--force" if !force => force = true,
            "--difficulty" if difficulty.is_none() => {
                difficulty = Some(lire_difficulte(args.next().ok_or_else(usage)?)?);
            }
            "-o" if sortie.is_none() => {
                sortie = Some(PathBuf::from(args.next().ok_or_else(usage)?))
            }
            option if option.starts_with('-') => return Err(usage()),
            chemin if mix.is_none() => mix = Some(PathBuf::from(chemin)),
            _ => return Err(usage()),
        }
    }
    let (Some(mix), Some(sortie), Some(difficulty)) = (mix, sortie, difficulty) else {
        return Err(usage());
    };
    Ok(ChartToMidiArgs {
        mix,
        sortie,
        difficulty,
        force,
    })
}

fn exporter_chart_midi(args: &ChartToMidiArgs) -> Result<(), String> {
    export_chart_midi(&args.mix, args.difficulty, &args.sortie, args.force)
        .map_err(|e| e.to_string())?;
    println!(
        "{} écrit (chart_{}.json). Dans REAPER : Stems à 0 s, tempo et marqueurs importés du MIDI ; \
         puis rro-cli chart-from-midi pour le relire (docs/import/midi.md).",
        args.sortie.display(),
        args.difficulty.name()
    );
    Ok(())
}

fn convertir_chart_midi(args: &ChartFromMidiArgs) -> Result<(), String> {
    let import = chart_from_midi(&args.midi, &args.mix, args.difficulty, args.force)
        .map_err(|e| e.to_string())?;
    println!(
        "{} : chart_{}.json écrit et rechargé",
        args.mix.display(),
        args.difficulty.name()
    );
    let rapport = import.report.to_string();
    if !rapport.is_empty() {
        println!(
            "Rapport :
{rapport}"
        );
    }
    Ok(())
}

fn lire_script(chemin: &Path) -> Result<Script, String> {
    let texte = std::fs::read_to_string(chemin)
        .map_err(|e| format!("lecture de {} : {e}", chemin.display()))?;
    Script::parse(&texte).map_err(|e| format!("{} : {e}", chemin.display()))
}

fn render(args: &RenderArgs) -> Result<(), String> {
    let RenderArgs {
        mix: mix_path,
        sortie,
        script,
    } = args;
    let script = script.as_deref().map(lire_script).transpose()?;
    let mix = NativeMixSource::new(SymphoniaDecoder)
        .load(mix_path, None)
        .map_err(|e| format!("chargement de {} : {e}", mix_path.display()))?;
    let mut renderer = Renderer::new(RendererConfig::default());
    renderer.load(mix);
    let mut backend = OfflineBackend::new(BLOCK_FRAMES);
    let pcm = match &script {
        Some(script) => {
            backend.start(renderer).map_err(|e| e.to_string())?;
            backend.render_script(script, MAX_FRAMES)
        }
        None => {
            renderer.apply(TransportCommand::Play);
            backend.start(renderer).map_err(|e| e.to_string())?;
            backend.render_until_ended(MAX_FRAMES)
        }
    }
    .map_err(|e| e.to_string())?;
    wav::write(sortie, &pcm).map_err(|e| format!("écriture de {} : {e}", sortie.display()))?;
    println!(
        "{} : {:.3} s rendues",
        sortie.display(),
        pcm.len() as f64 / 2.0 / f64::from(SAMPLE_RATE)
    );
    Ok(())
}

struct PlayArgs {
    mix: PathBuf,
    from_s: Option<f64>,
    /// Charge le Chart de cette Difficulté (et donc ses Scratch Zones).
    difficulty: Option<Difficulty>,
    /// Ajoute la platine Wii comme Input Device, à côté du clavier.
    wii: bool,
    /// Ajoute le contrôleur MIDI de ce port comme Input Device.
    midi: Option<String>,
    /// Mapping JSON du contrôleur MIDI ; sans lui, celui enregistré pour le port.
    midi_mapping: Option<PathBuf>,
    /// Réglages du Scratch pour la séance d'écoute (sinon, ceux du moteur).
    scratch_smoothing_ms: Option<f32>,
    scratch_ref: Option<f32>,
    /// Fenêtre glissante de la Platter Speed de la platine Wii, en ms.
    platter_window_ms: Option<f32>,
    /// Réglages du geste et de l'effet de Rewind pour la séance d'écoute (sinon, ceux du moteur).
    rewind_speed: Option<f32>,
    rewind_duration_ms: Option<f32>,
    rewind_effect_ms: Option<f32>,
    /// Fenêtres du jugement des Notes, en ms (sinon ±50 et ±100 ms).
    perfect_window_ms: Option<f32>,
    good_window_ms: Option<f32>,
}

fn parse_play(args: &[String]) -> Result<PlayArgs, String> {
    let usage = || format!("usage : {USAGE_PLAY}");
    let (mix, options) = args.split_first().ok_or_else(usage)?;
    let mut parsed = PlayArgs {
        mix: PathBuf::from(mix),
        from_s: None,
        difficulty: None,
        wii: false,
        midi: None,
        midi_mapping: None,
        scratch_smoothing_ms: None,
        scratch_ref: None,
        platter_window_ms: None,
        rewind_speed: None,
        rewind_duration_ms: None,
        rewind_effect_ms: None,
        perfect_window_ms: None,
        good_window_ms: None,
    };
    let mut options = options.iter();
    while let Some(option) = options.next() {
        match option.as_str() {
            "--wii" if !parsed.wii => parsed.wii = true,
            "--midi" if parsed.midi.is_none() => {
                parsed.midi = Some(options.next().ok_or_else(usage)?.clone());
            }
            "--midi-mapping" if parsed.midi_mapping.is_none() => {
                parsed.midi_mapping = Some(PathBuf::from(options.next().ok_or_else(usage)?));
            }
            "--from" if parsed.from_s.is_none() => {
                let valeur = options.next().ok_or_else(usage)?;
                let from_s = valeur
                    .parse::<f64>()
                    .ok()
                    .filter(|s| s.is_finite())
                    .ok_or_else(|| {
                        format!("--from attend un nombre de secondes, pas « {valeur} »")
                    })?;
                parsed.from_s = Some(from_s);
            }
            "--difficulty" if parsed.difficulty.is_none() => {
                let valeur = options.next().ok_or_else(usage)?;
                let difficulty = Difficulty::from_name(valeur).ok_or_else(|| {
                    let noms: Vec<&str> = Difficulty::ALL.iter().map(|d| d.name()).collect();
                    format!("--difficulty attend {}, pas « {valeur} »", noms.join(", "))
                })?;
                parsed.difficulty = Some(difficulty);
            }
            "--scratch-smoothing" if parsed.scratch_smoothing_ms.is_none() => {
                let valeur = options.next().ok_or_else(usage)?;
                let ms = nombre(valeur).filter(|ms| *ms >= 0.0).ok_or_else(|| {
                    format!("--scratch-smoothing attend une durée en ms ≥ 0, pas « {valeur} »")
                })?;
                parsed.scratch_smoothing_ms = Some(ms);
            }
            "--scratch-ref" if parsed.scratch_ref.is_none() => {
                let valeur = options.next().ok_or_else(usage)?;
                let tours = nombre(valeur).filter(|t| *t > 0.0).ok_or_else(|| {
                    format!("--scratch-ref attend une vitesse en tours/s > 0, pas « {valeur} »")
                })?;
                parsed.scratch_ref = Some(tours);
            }
            "--perfect-window" if parsed.perfect_window_ms.is_none() => {
                let valeur = options.next().ok_or_else(usage)?;
                let ms = nombre(valeur).filter(|ms| *ms >= 0.0).ok_or_else(|| {
                    format!("--perfect-window attend une durée en ms ≥ 0, pas « {valeur} »")
                })?;
                parsed.perfect_window_ms = Some(ms);
            }
            "--good-window" if parsed.good_window_ms.is_none() => {
                let valeur = options.next().ok_or_else(usage)?;
                let ms = nombre(valeur).filter(|ms| *ms >= 0.0).ok_or_else(|| {
                    format!("--good-window attend une durée en ms ≥ 0, pas « {valeur} »")
                })?;
                parsed.good_window_ms = Some(ms);
            }
            "--platter-window" if parsed.platter_window_ms.is_none() => {
                let valeur = options.next().ok_or_else(usage)?;
                let ms = nombre(valeur).filter(|ms| *ms >= 0.0).ok_or_else(|| {
                    format!("--platter-window attend une durée en ms ≥ 0, pas « {valeur} »")
                })?;
                parsed.platter_window_ms = Some(ms);
            }
            "--rewind-speed" if parsed.rewind_speed.is_none() => {
                let valeur = options.next().ok_or_else(usage)?;
                let v = nombre(valeur).filter(|v| *v < 0.0).ok_or_else(|| {
                    format!("--rewind-speed attend une vitesse en tours/s < 0, pas « {valeur} »")
                })?;
                parsed.rewind_speed = Some(v);
            }
            "--rewind-duration" if parsed.rewind_duration_ms.is_none() => {
                let valeur = options.next().ok_or_else(usage)?;
                let ms = nombre(valeur).filter(|ms| *ms > 0.0).ok_or_else(|| {
                    format!("--rewind-duration attend une durée en ms > 0, pas « {valeur} »")
                })?;
                parsed.rewind_duration_ms = Some(ms);
            }
            "--rewind-effect" if parsed.rewind_effect_ms.is_none() => {
                let valeur = options.next().ok_or_else(usage)?;
                let ms = nombre(valeur).filter(|ms| *ms > 0.0).ok_or_else(|| {
                    format!("--rewind-effect attend une durée en ms > 0, pas « {valeur} »")
                })?;
                parsed.rewind_effect_ms = Some(ms);
            }
            _ => return Err(usage()),
        }
    }
    if parsed.midi_mapping.is_some() && parsed.midi.is_none() {
        return Err("--midi-mapping demande aussi --midi <port>".to_string());
    }
    Ok(parsed)
}

/// Lit un mapping MIDI JSON ; l'erreur nomme le fichier, ou le champ fautif.
fn lire_mapping(chemin: &Path) -> Result<rro_adapters::midi::MidiMapping, String> {
    let json = std::fs::read_to_string(chemin)
        .map_err(|e| format!("lecture de {} : {e}", chemin.display()))?;
    rro_adapters::midi::MidiMapping::from_json(&json)
        .map_err(|e| format!("{} : {e}", chemin.display()))
}

/// Ouvre le contrôleur MIDI du port `port`, avec `mapping` ou, sans lui, le mapping enregistré
/// pour ce port ; en cas d'échec, explique pourquoi et renvoie `None` (la lecture continue).
fn ouvrir_midi(
    port: &str,
    mapping: Option<rro_adapters::midi::MidiMapping>,
) -> Option<rro_adapters::midi::MidiInput> {
    use rro_adapters::midi::{MidiInput, MidiMapping, MidirTransport};
    use rro_adapters::JsonSettingsStore;

    let transport = match MidirTransport::open(port) {
        Ok(transport) => transport,
        Err(e) => {
            println!("Contrôleur MIDI indisponible ({e}) : lecture sans lui.");
            return None;
        }
    };
    let nom = transport.port_name().to_string();
    let mapping = match mapping {
        Some(mapping) => mapping,
        None => {
            let store = JsonSettingsStore::new(JsonSettingsStore::default_path());
            match MidiMapping::load(&store, &nom) {
                Ok(Some(mapping)) => {
                    println!(
                        "MIDI : mapping de « {nom} » lu dans {}.",
                        store.path().display()
                    );
                    mapping
                }
                Ok(None) => {
                    println!(
                        "MIDI : aucun mapping pour « {nom} » (lancer rro-cli midi-learn --port \"{nom}\" ou donner --midi-mapping) : lecture sans lui."
                    );
                    return None;
                }
                Err(e) => {
                    println!("MIDI : {e} : lecture sans lui.");
                    return None;
                }
            }
        }
    };
    match MidiInput::new(nom.clone(), transport, mapping) {
        Ok(entree) => {
            println!("Contrôleur MIDI « {nom} » connecté.");
            Some(entree)
        }
        Err(e) => {
            println!("MIDI : {e} : lecture sans lui.");
            None
        }
    }
}

struct MidiLearnArgs {
    port: String,
    /// Fichier du mapping ; sans lui, le mapping est enregistré pour le port dans settings.json.
    sortie: Option<PathBuf>,
    /// Délai d'attente de chaque contrôle, en s.
    attente_s: f32,
}

/// Délai d'attente par défaut de chaque contrôle de `midi-learn`, en s.
const ATTENTE_MIDI_S: f32 = 10.0;
/// Silence qui termine le tour de jog de `midi-learn`.
const SILENCE_JOG: Duration = Duration::from_secs(1);

fn parse_midi_learn(args: &[String]) -> Result<MidiLearnArgs, String> {
    let usage = || format!("usage : {USAGE_MIDI_LEARN}");
    let mut port = None;
    let mut sortie = None;
    let mut attente_s = None;
    let mut options = args.iter();
    while let Some(option) = options.next() {
        match option.as_str() {
            "--port" if port.is_none() => port = Some(options.next().ok_or_else(usage)?.clone()),
            "-o" if sortie.is_none() => {
                sortie = Some(PathBuf::from(options.next().ok_or_else(usage)?));
            }
            "--attente" if attente_s.is_none() => {
                let valeur = options.next().ok_or_else(usage)?;
                let s = nombre(valeur).filter(|s| *s > 0.0).ok_or_else(|| {
                    format!("--attente attend une durée en s > 0, pas « {valeur} »")
                })?;
                attente_s = Some(s);
            }
            _ => return Err(usage()),
        }
    }
    Ok(MidiLearnArgs {
        port: port.ok_or_else(usage)?,
        sortie,
        attente_s: attente_s.unwrap_or(ATTENTE_MIDI_S),
    })
}

/// Apprend le mapping du contrôleur de `args.port`, puis l'écrit dans `-o` ou dans settings.json.
fn midi_learn(args: &MidiLearnArgs) -> Result<(), String> {
    use rro_adapters::midi::MidirTransport;
    use rro_adapters::JsonSettingsStore;

    let mut transport = MidirTransport::open(&args.port).map_err(|e| e.to_string())?;
    let nom = transport.port_name().to_string();
    println!(
        "Apprentissage de « {nom} ». Sans réponse en {} s, un contrôle est ignoré.",
        args.attente_s
    );
    let delais = midi::Delais {
        attente_us: (f64::from(args.attente_s) * 1_000_000.0).round() as u64,
        silence_us: SILENCE_JOG.as_micros() as u64,
    };
    let mapping = midi::apprendre(&mut transport, delais, &mut std::io::stdout(), &mut || {
        std::thread::sleep(Duration::from_millis(5))
    })?;
    match &args.sortie {
        Some(chemin) => {
            std::fs::write(chemin, mapping.to_json() + "\n")
                .map_err(|e| format!("écriture de {} : {e}", chemin.display()))?;
            println!("Mapping écrit dans {}.", chemin.display());
        }
        None => {
            let mut store = JsonSettingsStore::new(JsonSettingsStore::default_path());
            mapping.save(&mut store, &nom).map_err(|e| e.to_string())?;
            println!(
                "Mapping de « {nom} » enregistré dans {}.",
                store.path().display()
            );
        }
    }
    Ok(())
}

/// Ouvre la platine Wii avec la calibration enregistrée ; en cas d'échec, explique
/// pourquoi et renvoie `None` (la lecture continue au clavier).
fn ouvrir_platine(platter_window_ms: Option<f32>) -> Option<rro_adapters::wii::WiiTurntableInput> {
    use rro_adapters::wii::{
        CalibrationSource, HidTransport, WiiCalibration, WiiOptions, WiiTurntableInput,
    };
    use rro_adapters::JsonSettingsStore;

    let store = JsonSettingsStore::new(JsonSettingsStore::default_path());
    let calibration = match WiiCalibration::load(&store) {
        Ok((calibration, CalibrationSource::Stored)) => {
            println!("Platine : calibration lue dans {}.", store.path().display());
            calibration
        }
        Ok((calibration, CalibrationSource::Defaults)) => {
            println!("Platine : calibration par défaut (lancer rro-cli wii-calibrate).");
            calibration
        }
        Err(e) => {
            println!("Platine : {e} ; calibration par défaut.");
            WiiCalibration::default()
        }
    };
    let mut options = WiiOptions::default();
    if let Some(ms) = platter_window_ms {
        options.platter_window = Duration::from_secs_f32(ms / 1000.0);
        println!("Platine : fenêtre de vitesse de {ms} ms.");
    }
    match HidTransport::open().and_then(|t| WiiTurntableInput::open(t, calibration, options)) {
        Ok(platine) => {
            println!("Platine Wii connectée.");
            Some(platine)
        }
        Err(e) => {
            println!("Platine indisponible ({e}) : lecture au clavier seulement.");
            None
        }
    }
}

/// Intervalle de rafraîchissement de la ligne d'état.
const AFFICHAGE: Duration = Duration::from_millis(100);

/// Joue le Mix sur la sortie par défaut jusqu'à `Ended`, puis ferme le flux.
/// Nombre décimal fini, ou `None`.
fn nombre(texte: &str) -> Option<f32> {
    texte.parse::<f32>().ok().filter(|v| v.is_finite())
}

fn play(args: &PlayArgs) -> Result<(), String> {
    // Le mapping MIDI est lu d'abord : une erreur arrive avant le chargement du Mix.
    let mapping_midi = args.midi_mapping.as_deref().map(lire_mapping).transpose()?;
    let mix = NativeMixSource::new(SymphoniaDecoder)
        .load(&args.mix, args.difficulty)
        .map_err(|e| format!("chargement de {} : {e}", args.mix.display()))?;
    let mut config = RendererConfig::default();
    if let Some(ms) = args.scratch_smoothing_ms {
        config.scratch.smoothing_s = ms / 1000.0;
    }
    if let Some(tours) = args.scratch_ref {
        config.scratch.reference_speed = tours;
    }
    if args.scratch_smoothing_ms.is_some() || args.scratch_ref.is_some() {
        println!(
            "Scratch : lissage {} ms, référence {} tours/s.",
            config.scratch.smoothing_s * 1000.0,
            config.scratch.reference_speed
        );
    }
    if let Some(v) = args.rewind_speed {
        config.gestures.rewind_speed = v;
    }
    if let Some(ms) = args.rewind_duration_ms {
        config.gestures.rewind_duration_s = ms / 1000.0;
    }
    if let Some(ms) = args.rewind_effect_ms {
        config.rewind.effect_s = ms / 1000.0;
    }
    if args.rewind_speed.is_some()
        || args.rewind_duration_ms.is_some()
        || args.rewind_effect_ms.is_some()
    {
        println!(
            "Rewind : geste sous {} tours/s pendant {} ms, effet de {} ms.",
            config.gestures.rewind_speed,
            config.gestures.rewind_duration_s * 1000.0,
            config.rewind.effect_s * 1000.0
        );
    }
    // Jugement des Notes (PRD M7a, #140), construit avant que le Mix ne parte vers le thread audio.
    let mut juge = MiniJuge::default();
    if args.difficulty.is_some() {
        let mut fenetres = Fenetres::default();
        if let Some(ms) = args.perfect_window_ms {
            fenetres.perfect = frames_from_us((f64::from(ms) * 1000.0).round() as i64);
        }
        if let Some(ms) = args.good_window_ms {
            fenetres.good = frames_from_us((f64::from(ms) * 1000.0).round() as i64);
        }
        println!(
            "Jugement : Perfect ±{:.0} ms, Good ±{:.0} ms.",
            fenetres.perfect as f64 / 48.0,
            fenetres.good as f64 / 48.0
        );
        juge.jugement = Some(Jugement::new(mix.timeline(), fenetres));
    }
    // Noms des Sections, copiés avant que le Mix ne parte vers le thread audio.
    let sections: Vec<String> = mix
        .timeline()
        .sections()
        .iter()
        .map(|s| s.name.clone())
        .collect();
    // Garde-fou : Pré-roll + durée du Mix + 10 s.
    let limite = Duration::from_secs_f64(
        (config.preroll_frames + mix.frames() as i64) as f64 / f64::from(SAMPLE_RATE) + 10.0,
    );

    // Banque d'effets construite ici, hors du thread audio (M5b).
    let (mut controller, renderer) = channel_with_effects(config, rro_adapters::effects::bank());
    controller
        .submit(mix)
        .map_err(|_| "bascule du Mix refusée".to_string())?;
    if let Some(from_s) = args.from_s {
        let us = (from_s * 1_000_000.0).round() as i64;
        controller
            .send(TransportCommand::Seek(frames_from_us(us)))
            .map_err(|_| "file de commandes pleine".to_string())?;
    }
    // Calibration de la latence enregistrée (PRD M7b, #153).
    let store =
        rro_adapters::JsonSettingsStore::new(rro_adapters::JsonSettingsStore::default_path());
    match rro_adapters::LatencyCalibration::load(&store) {
        Ok(calibration) => {
            let (audio, video) = calibration.frames();
            if (audio, video) != (0, 0) {
                println!(
                    "Calibration : audio {:+.1} ms, vidéo {:+.1} ms.",
                    calibration.audio_us as f64 / 1000.0,
                    calibration.video_us as f64 / 1000.0
                );
            }
            controller
                .send(Command::SetOffsets { audio, video })
                .map_err(|_| "file de commandes pleine".to_string())?;
        }
        Err(e) => println!("Calibration ignorée : {e}."),
    }
    controller
        .send(TransportCommand::Play)
        .map_err(|_| "file de commandes pleine".to_string())?;

    let mut backend = CpalBackend::new();
    backend.start(renderer).map_err(|e| e.0)?;
    println!(
        "Périphérique : {}",
        backend.device_name().unwrap_or("(inconnu)")
    );
    println!(
        "Sortie audio ouverte : {}",
        match backend.fixed_buffer_accepted() {
            Some(true) => "buffer de 128 frames demandé et accepté",
            _ => "buffer de 128 frames refusé, taille par défaut du périphérique",
        }
    );
    let mut platine = if args.wii {
        ouvrir_platine(args.platter_window_ms)
    } else {
        None
    };

    let mut controleur_midi = args
        .midi
        .as_deref()
        .and_then(|port| ouvrir_midi(port, mapping_midi));

    // Clavier facultatif : sans terminal (sortie redirigée), la lecture se fait sans contrôle.
    println!(
        "Clavier : ← → ↓ Espace et 1 à 9 pour le Crossfader, P pause, Q ou Échap pour quitter."
    );
    let mut clavier = match open_terminal_keyboard() {
        Ok((device, keys, guard)) => Some((InputPump::new(vec![Box::new(device)]), keys, guard)),
        Err(e) => {
            println!("Clavier indisponible ({e}) : lecture sans contrôle.");
            None
        }
    };

    let debut = Instant::now();
    let mut prochain = debut;
    let mut quitter = false;
    let mut sortie = std::io::stdout();
    loop {
        if let Some((pompe, keys, _)) = clavier.as_mut() {
            pompe.poll(&mut controller);
            while let Some(key) = keys.try_recv() {
                match key {
                    AppKey::Quit => quitter = true,
                    AppKey::TogglePause => {
                        let commande = if controller.snapshot().state == TransportState::Playing {
                            TransportCommand::Pause
                        } else {
                            TransportCommand::Play
                        };
                        let _ = controller.send(commande);
                    }
                }
            }
        }
        if let Some(platine) = platine.as_mut() {
            use rro_core::InputDevice;
            // Le dernier état reçu l'emporte, comme avec l'InputPump.
            while let Some(etat) = platine.try_read() {
                let _ = controller.send(etat);
            }
        }
        if let Some(entree) = controleur_midi.as_mut() {
            use rro_core::InputDevice;
            while let Some(etat) = entree.try_read() {
                let _ = controller.send(etat);
            }
        }
        // Mini-Judge sans jauge : le geste lance le Rewind, le bouton bascule l'Euphoria.
        let commandes: Vec<_> = controller
            .events()
            .filter_map(|e| juge.juger(&e, &sections))
            .collect();
        for commande in commandes {
            let _ = controller.send(commande);
        }
        let snap = controller.snapshot();
        juge.avancer(snap.song_position_frames);
        if Instant::now() >= prochain {
            // Une seule ligne réécrite sur place : `\r` fonctionne aussi en mode brut.
            let _ = write!(
                sortie,
                "\r{:<150}",
                format!(
                    "{} · {} · section {} · {} · {}",
                    ligne_etat(&snap, &backend, platine.as_ref().map(|p| p.is_connected())),
                    effets_etat(&juge.effets(), snap.effects_param),
                    juge.section(&sections),
                    juge.dernier(),
                    juge.verdict()
                )
            );
            let _ = sortie.flush();
            prochain += AFFICHAGE;
        }
        if quitter || snap.state == TransportState::Ended {
            break;
        }
        // Sans clavier, le Mix ne peut pas être mis en pause : garde-fou de durée.
        if clavier.is_none() && debut.elapsed() > limite {
            return Err(format!(
                "le Mix ne s'est pas terminé après {:.1} s",
                limite.as_secs_f64()
            ));
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    // Restaure le terminal avant les derniers messages.
    drop(clavier);
    drop(platine);
    drop(controleur_midi);
    drop(backend);
    println!();
    println!(
        "{}",
        if quitter {
            "Arrêt demandé."
        } else {
            "Fin du Mix."
        }
    );
    Ok(())
}

/// Ligne d'état : Song Position, transport, Crossfader, platine, sortie audio.
/// `platine` : `None` sans `--wii`, sinon l'état de connexion de la Wiimote.
fn ligne_etat(snap: &Snapshot, backend: &CpalBackend, platine: Option<bool>) -> String {
    let zone = match snap.crossfader_zone {
        CrossfaderZone::Green => "Green",
        CrossfaderZone::Centre => "Centre",
        CrossfaderZone::Blue => "Blue",
    };
    let forcage = snap
        .crossfader_override
        .map_or("—".to_string(), |source| format!("{source:?}"));
    let boutons: String = [
        (rro_core::buttons::GREEN, 'G'),
        (rro_core::buttons::RED, 'R'),
        (rro_core::buttons::BLUE, 'B'),
        (rro_core::buttons::EUPHORIA, 'E'),
        (rro_core::buttons::PLUS, '+'),
        (rro_core::buttons::MINUS, '-'),
    ]
    .into_iter()
    .map(|(bit, lettre)| {
        if snap.buttons & bit != 0 {
            lettre
        } else {
            '·'
        }
    })
    .collect();
    let wiimote = match platine {
        None => String::new(),
        Some(true) => " · platine".to_string(),
        Some(false) => " · WIIMOTE DÉCONNECTÉE".to_string(),
    };
    format!(
        "{:>8.3} s · {:<7} · fader {:>+5.2} {:<6} · override {} · platine {:>+6.2} t/s {}{} · {} · buffer {} · latence {} · crête {}",
        snap.song_position_frames as f64 / f64::from(SAMPLE_RATE),
        format!("{:?}", snap.state),
        snap.crossfader_position,
        zone,
        forcage,
        snap.platter_speed,
        boutons,
        wiimote,
        decks_etat(snap),
        backend
            .buffer_frames()
            .map_or("?".to_string(), |f| f.to_string()),
        backend.output_latency_frames(),
        crete_dbfs(backend.take_output_peak())
    )
}

/// Mini-Judge de `play`, sans jauge (ADR 0008) : il traduit les gestes en commandes, et garde
/// la Section courante et le dernier fait notable pour la ligne d'état.
#[derive(Debug, Default)]
struct MiniJuge {
    euphoria: bool,
    section: Option<u32>,
    dernier: Option<String>,
    /// Zones d'effet en cours : effet et Lane (`None` pour une Zone `all`), dans l'ordre d'entrée.
    effets: Vec<(rro_core::EffectKind, Option<rro_core::Lane>)>,
    /// Jugement des Notes, avec une Difficulté (PRD M7a, #140).
    jugement: Option<Jugement>,
    /// Dernier jugement d'une Note.
    verdict: Option<Verdict>,
}

impl MiniJuge {
    /// Commande à envoyer en réponse à un Engine Event, s'il y en a une.
    fn juger(&mut self, event: &EngineEvent, sections: &[String]) -> Option<Command> {
        if let Some(jugement) = self.jugement.as_mut() {
            if let Some(&v) = jugement.evenement(event).last() {
                self.verdict = Some(v);
            }
        }
        match event.kind {
            EngineEventKind::RewindGesture => {
                self.dernier = Some("Rewind demandé".to_string());
                Some(Command::TriggerRewind)
            }
            EngineEventKind::EuphoriaButton(true) => {
                self.euphoria = !self.euphoria;
                self.dernier = Some(
                    if self.euphoria {
                        "Euphoria ON"
                    } else {
                        "Euphoria OFF"
                    }
                    .to_string(),
                );
                Some(Command::SetEuphoria(self.euphoria))
            }
            EngineEventKind::SectionStart(index) => {
                self.section = Some(index);
                None
            }
            EngineEventKind::ZoneEnter {
                kind: ZoneKind::Effect { effect, all },
                lane,
            } => {
                self.effets.push((effect, (!all).then_some(lane)));
                None
            }
            EngineEventKind::ZoneExit {
                kind: ZoneKind::Effect { effect, all },
                lane,
            } => {
                let cle = (effect, (!all).then_some(lane));
                if let Some(i) = self.effets.iter().position(|e| *e == cle) {
                    self.effets.remove(i);
                }
                None
            }
            EngineEventKind::SampleTriggered(n) => {
                self.dernier = Some(format!("Sample {n}"));
                None
            }
            EngineEventKind::RewindDone(index) => {
                self.section = index;
                let cible = index
                    .and_then(|i| sections.get(i as usize))
                    .map_or("début", String::as_str);
                self.dernier = Some(format!("Rewind → {cible}"));
                None
            }
            _ => None,
        }
    }

    /// Nom de la Section courante, « — » avant toute Section.
    fn section<'a>(&self, sections: &'a [String]) -> &'a str {
        self.section
            .and_then(|i| sections.get(i as usize))
            .map_or("—", String::as_str)
    }

    /// Effets des Zones en cours, « — » hors Zone d'effet.
    fn effets(&self) -> String {
        if self.effets.is_empty() {
            return "—".to_string();
        }
        self.effets
            .iter()
            .map(|(effet, lane)| {
                format!(
                    "{effet:?} {}",
                    lane.map_or("all".to_string(), |l| format!("{l:?}"))
                )
            })
            .collect::<Vec<_>>()
            .join(" + ")
    }

    /// Clôt les Notes dont la fenêtre est passée à la Song Position `position`.
    fn avancer(&mut self, position: i64) {
        if let Some(jugement) = self.jugement.as_mut() {
            if let Some(&v) = jugement.avancer(position).last() {
                self.verdict = Some(v);
            }
        }
    }

    /// Dernier jugement et série, par exemple « Perfect +12 ms · série 5 » ; « — » sans
    /// jugement.
    fn verdict(&self) -> String {
        let Some(jugement) = &self.jugement else {
            return "—".to_string();
        };
        let ms = |ecart: i64| ecart as f64 / 48.0;
        let dernier = match self.verdict {
            None => "—".to_string(),
            Some(Verdict::Perfect(e)) => format!("Perfect {:+.0} ms", ms(e)),
            Some(Verdict::Good(e)) => format!("Good {:+.0} ms", ms(e)),
            Some(Verdict::Miss) => "Miss".to_string(),
        };
        format!("{dernier} · série {}", jugement.serie())
    }

    /// Dernier fait notable (Rewind, Euphoria, sample), « — » au départ.
    fn dernier(&self) -> &str {
        self.dernier.as_deref().unwrap_or("—")
    }
}

/// Effet actif et paramètre du dial, pour la ligne d'état.
fn effets_etat(effets: &str, param: f32) -> String {
    format!("effet {effets} · param {param:.2}")
}

/// Mode de chaque Deck, avec sa vitesse pendant un Scratch.
fn decks_etat(snap: &Snapshot) -> String {
    let deck = |nom: &str, d: rro_core::DeckState| match d.mode {
        rro_core::DeckMode::Play => format!("{nom} PLAY"),
        rro_core::DeckMode::Scratch => format!("{nom} SCRATCH ×{:+.2}", d.rate),
    };
    format!(
        "{} · {}",
        deck("Green", snap.green_deck),
        deck("Blue", snap.blue_deck)
    )
}

/// Crête en dBFS, « silence » pour un zéro exact.
fn crete_dbfs(peak: f32) -> String {
    if peak > 0.0 {
        format!("{:.1} dBFS", 20.0 * peak.log10())
    } else {
        "silence".to_string()
    }
}

struct WiiDumpArgs {
    record: Option<PathBuf>,
    duration_s: Option<f64>,
}

fn parse_wii_dump(args: &[String]) -> Result<WiiDumpArgs, String> {
    let usage = || format!("usage : {USAGE_WII_DUMP}");
    let mut parsed = WiiDumpArgs {
        record: None,
        duration_s: None,
    };
    let mut options = args.iter();
    while let Some(option) = options.next() {
        let valeur = options.next().ok_or_else(usage)?;
        match option.as_str() {
            "--record" if parsed.record.is_none() => parsed.record = Some(PathBuf::from(valeur)),
            "--duration" if parsed.duration_s.is_none() => {
                let secondes = valeur
                    .parse::<f64>()
                    .ok()
                    .filter(|s| s.is_finite() && *s > 0.0)
                    .ok_or_else(|| {
                        format!("--duration attend un nombre de secondes positif, pas « {valeur} »")
                    })?;
                parsed.duration_s = Some(secondes);
            }
            _ => return Err(usage()),
        }
    }
    Ok(parsed)
}

/// Sans rapport pendant ce délai, la Wiimote est considérée comme perdue.
const WII_SILENCE: Duration = Duration::from_secs(1);

/// Affiche en direct les octets bruts de la platine, les champs décodés et l'état normalisé ;
/// enregistre tous les rapports avec `--record`.
fn wii_dump(args: &WiiDumpArgs) -> Result<(), String> {
    use rro_adapters::wii::{
        decode, initialize, next_extension, normalize, CaptureRecord, HidTransport, WiiCalibration,
        WiiOptions,
    };

    let mut transport = HidTransport::open().map_err(|e| e.to_string())?;
    initialize(&mut transport, &WiiOptions::default()).map_err(|e| e.to_string())?;
    let mut fichier = match &args.record {
        Some(chemin) => Some(std::io::BufWriter::new(
            std::fs::File::create(chemin)
                .map_err(|e| format!("création de {} : {e}", chemin.display()))?,
        )),
        None => None,
    };
    println!(
        "Platine Wii reconnue. {}",
        match args.duration_s {
            Some(s) => format!("Capture pendant {s} s."),
            None => "Ctrl+C pour arrêter.".to_string(),
        }
    );

    let calibration = WiiCalibration::default();
    let debut = Instant::now();
    let limite = args.duration_s.map(Duration::from_secs_f64);
    let mut dernier = debut;
    let mut precedent: Option<Instant> = None;
    let mut ecarts_us: Vec<f64> = Vec::new();
    let mut prochain_affichage = debut;
    let mut sortie = std::io::stdout();
    loop {
        if limite.is_some_and(|l| debut.elapsed() >= l) {
            break;
        }
        let Some(ext) = next_extension(&mut transport, Duration::from_millis(100))
            .map_err(|e| e.to_string())?
        else {
            if dernier.elapsed() > WII_SILENCE {
                return Err("plus aucun rapport de la Wiimote depuis 1 s".to_string());
            }
            continue;
        };
        let maintenant = Instant::now();
        dernier = maintenant;
        let dt = precedent.map_or(Duration::ZERO, |p| maintenant.duration_since(p));
        if precedent.is_some() {
            ecarts_us.push(dt.as_secs_f64() * 1e6);
        }
        precedent = Some(maintenant);
        let t_us = maintenant.duration_since(debut).as_micros() as u64;
        if let Some(f) = fichier.as_mut() {
            writeln!(f, "{}", CaptureRecord { t_us, ext }.to_line())
                .map_err(|e| format!("écriture de la capture : {e}"))?;
        }
        if maintenant >= prochain_affichage {
            let brut = decode(ext);
            let etat = normalize(&brut, &calibration, dt);
            let hex = ext.map(|b| format!("{b:02X}")).join(" ");
            let bin = ext.map(|b| format!("{b:08b}")).join(" ");
            let b = brut.buttons;
            let boutons: Vec<&str> = [
                (b.right_green, "RG"),
                (b.right_red, "RR"),
                (b.right_blue, "RB"),
                (b.left_green, "LG"),
                (b.left_red, "LR"),
                (b.left_blue, "LB"),
                (b.euphoria, "E"),
                (b.plus, "+"),
                (b.minus, "-"),
            ]
            .into_iter()
            .filter_map(|(appuye, nom)| appuye.then_some(nom))
            .collect();
            let _ = write!(
                sortie,
                "\r{hex} | {bin} | RTT {:+3} LTT {:+3} CS {:2} ED {:2} SX {:2} SY {:2} | {:<12} | fader {:+.2} vitesse {:+6.2} t/s",
                brut.right_platter,
                brut.left_platter,
                brut.crossfader,
                brut.dial,
                brut.stick.0,
                brut.stick.1,
                boutons.join(" "),
                etat.crossfader,
                etat.platter_speed
            );
            let _ = sortie.flush();
            prochain_affichage = maintenant + Duration::from_millis(50);
        }
    }
    if let Some(mut f) = fichier {
        f.flush()
            .map_err(|e| format!("écriture de la capture : {e}"))?;
    }
    let n = ecarts_us.len();
    let moyenne = ecarts_us.iter().sum::<f64>() / n.max(1) as f64;
    let ecart_type =
        (ecarts_us.iter().map(|e| (e - moyenne).powi(2)).sum::<f64>() / n.max(1) as f64).sqrt();
    println!();
    println!(
        "{} rapports en {:.1} s : Δt moyen {:.0} µs ({:.0} Hz), écart-type {:.0} µs",
        n + 1,
        debut.elapsed().as_secs_f64(),
        moyenne,
        if moyenne > 0.0 { 1e6 / moyenne } else { 0.0 },
        ecart_type
    );
    Ok(())
}

struct WiiCalibrateArgs {
    settings: PathBuf,
}

fn parse_wii_calibrate(args: &[String]) -> Result<WiiCalibrateArgs, String> {
    let usage = || format!("usage : {USAGE_WII_CALIBRATE}");
    match args {
        [] => Ok(WiiCalibrateArgs {
            settings: rro_adapters::JsonSettingsStore::default_path(),
        }),
        [flag, chemin] if flag == "--settings" => Ok(WiiCalibrateArgs {
            settings: PathBuf::from(chemin),
        }),
        _ => Err(usage()),
    }
}

/// Tours complets demandés pendant l'étape de la platine.
const CALIBRATION_TURNS: f32 = 5.0;

/// Une étape de l'assistant : consigne, attente d'Entrée, puis capture pendant `duree`.
fn etape_calibration(
    transport: &mut rro_adapters::wii::HidTransport,
    titre: &str,
    consigne: &str,
    duree: Duration,
) -> Result<Vec<rro_adapters::wii::CaptureRecord>, String> {
    use rro_adapters::wii::{next_extension, CaptureRecord};

    println!();
    println!("== {titre}");
    println!("{consigne}");
    println!(
        "Appuyez sur Entrée pour commencer ({:.0} s).",
        duree.as_secs_f64()
    );
    let mut ligne = String::new();
    std::io::stdin()
        .read_line(&mut ligne)
        .map_err(|e| format!("lecture du clavier : {e}"))?;
    // Les rapports reçus pendant la lecture de la consigne fausseraient la cadence.
    rro_adapters::wii::drain_pending(transport).map_err(|e| e.to_string())?;
    let debut = Instant::now();
    let mut dernier = debut;
    let mut rapports = Vec::new();
    while debut.elapsed() < duree {
        match next_extension(transport, Duration::from_millis(100)).map_err(|e| e.to_string())? {
            Some(ext) => {
                dernier = Instant::now();
                rapports.push(CaptureRecord {
                    t_us: dernier.duration_since(debut).as_micros() as u64,
                    ext,
                });
            }
            None if dernier.elapsed() > WII_SILENCE => {
                return Err("plus aucun rapport de la Wiimote depuis 1 s".to_string());
            }
            None => {}
        }
    }
    println!("{} rapports.", rapports.len());
    Ok(rapports)
}

/// Assistant de calibration : côté, bornes du crossfader, tours par tick, cadence, polarité.
fn wii_calibrate(args: &WiiCalibrateArgs) -> Result<(), String> {
    use rro_adapters::wii::{
        calibration, decode, initialize, HidTransport, RawTurntable, WiiCalibration, WiiOptions,
    };
    use rro_adapters::JsonSettingsStore;

    let mut transport = HidTransport::open().map_err(|e| e.to_string())?;
    initialize(&mut transport, &WiiOptions::default()).map_err(|e| e.to_string())?;
    println!("Platine Wii reconnue. Calibration en 4 étapes.");
    let decodes = |r: &[rro_adapters::wii::CaptureRecord]| -> Vec<RawTurntable> {
        r.iter().map(|x| decode(x.ext)).collect()
    };

    let repos = etape_calibration(
        &mut transport,
        "1/4 Repos",
        "Ne touchez à rien.",
        Duration::from_secs(3),
    )?;
    let polarite_ok = calibration::idle_buttons_released(&decodes(&repos));
    let cadence = calibration::report_rate_hz(&repos);

    let crossfader = etape_calibration(
        &mut transport,
        "2/4 Crossfader",
        "Poussez le crossfader tout à gauche, puis tout à droite.",
        Duration::from_secs(6),
    )?;
    let (crossfader_min, crossfader_max) = calibration::crossfader_bounds(&decodes(&crossfader))
        .filter(|(min, max)| max > min)
        .ok_or("le crossfader n'a pas bougé : recommencez la calibration")?;

    let platine = etape_calibration(
        &mut transport,
        "3/4 Platine",
        "Faites exactement 5 tours complets dans le sens horaire, LENTEMENT et régulièrement.",
        Duration::from_secs(15),
    )?;
    let platine = decodes(&platine);
    let side = calibration::detect_side(&platine)
        .ok_or("la platine n'a pas tourné : recommencez la calibration")?;
    let somme = calibration::platter_ticks(&platine, side);
    let turns_per_tick = calibration::turns_per_tick(CALIBRATION_TURNS, somme)
        .ok_or("aucun tick reçu pendant les tours : recommencez la calibration")?;

    let boutons = etape_calibration(
        &mut transport,
        "4/4 Boutons",
        "Appuyez une fois sur chaque bouton : vert, rouge, bleu, Euphoria, +, −.",
        Duration::from_secs(8),
    )?;
    let vus = decodes(&boutons)
        .iter()
        .filter(|r| r.buttons != Default::default())
        .count();

    let resultat = WiiCalibration {
        side,
        crossfader_min,
        crossfader_max,
        turns_per_tick,
        report_rate_hz: cadence,
    };
    println!();
    println!("== Résultat");
    println!("côté de montage   : {side:?}");
    println!("crossfader        : {crossfader_min} à {crossfader_max}");
    println!("platine           : {somme} ticks pour {CALIBRATION_TURNS} tours, soit {turns_per_tick:.6} tour par tick ({:.1} ticks par tour)", 1.0 / turns_per_tick);
    println!(
        "cadence           : {}",
        cadence.map_or("inconnue".to_string(), |hz| format!("{hz:.1} Hz"))
    );
    println!(
        "polarité          : {}",
        if polarite_ok && vus > 0 {
            "conforme (aucun bouton au repos, appuis vus)"
        } else {
            "À VÉRIFIER (bouton vu au repos, ou aucun appui vu)"
        }
    );
    let mut store = JsonSettingsStore::new(&args.settings);
    resultat.save(&mut store).map_err(|e| e.to_string())?;
    println!("Calibration enregistrée dans {}.", store.path().display());
    Ok(())
}

#[cfg(test)]
mod tests {
    use rro_core::{
        Command, DeckMode, EngineEvent, EngineEventKind, Lane, Renderer, RendererConfig, ZoneKind,
    };

    use super::{decks_etat, effets_etat, parse_chart_from_midi, parse_chart_to_midi, MiniJuge};

    fn args(texte: &str) -> Vec<String> {
        texte.split_whitespace().map(String::from).collect()
    }

    #[test]
    fn chart_from_midi_lit_le_midi_le_mix_la_difficulte_et_force() {
        let lu = parse_chart_from_midi(&args("chart.mid mymix --difficulty hard --force")).unwrap();
        assert_eq!(lu.midi, std::path::PathBuf::from("chart.mid"));
        assert_eq!(lu.mix, std::path::PathBuf::from("mymix"));
        assert_eq!(lu.difficulty, rro_core::Difficulty::Hard);
        assert!(lu.force);

        let lu = parse_chart_from_midi(&args("--difficulty easy chart.mid mymix")).unwrap();
        assert_eq!(lu.difficulty, rro_core::Difficulty::Easy);
        assert!(!lu.force);
    }

    #[test]
    fn chart_from_midi_exige_une_difficulte_connue() {
        let e = parse_chart_from_midi(&args("chart.mid mymix")).unwrap_err();
        assert!(e.contains("usage"), "{e}");
        let e = parse_chart_from_midi(&args("chart.mid mymix --difficulty legend")).unwrap_err();
        assert!(e.contains("expert"), "{e}");
    }

    #[test]
    fn chart_to_midi_lit_le_mix_la_sortie_la_difficulte_et_force() {
        let lu =
            parse_chart_to_midi(&args("mymix -o medium.mid --difficulty medium --force")).unwrap();
        assert_eq!(lu.mix, std::path::PathBuf::from("mymix"));
        assert_eq!(lu.sortie, std::path::PathBuf::from("medium.mid"));
        assert_eq!(lu.difficulty, rro_core::Difficulty::Medium);
        assert!(lu.force);

        let e = parse_chart_to_midi(&args("mymix --difficulty medium")).unwrap_err();
        assert!(e.contains("usage"), "{e}");
        let e = parse_chart_to_midi(&args("mymix -o a.mid --difficulty legend")).unwrap_err();
        assert!(e.contains("expert"), "{e}");
    }

    fn ev(kind: EngineEventKind) -> EngineEvent {
        EngineEvent { kind, position: 0 }
    }

    fn sections() -> Vec<String> {
        vec!["Intro".into(), "Drop".into()]
    }

    #[test]
    fn le_mini_judge_affiche_le_dernier_jugement_et_la_serie() {
        use super::{Fenetres, Jugement};
        use rro_core::{Lane, PlayNote, PlayNoteKind, Timeline};
        let tap = |start| PlayNote {
            kind: PlayNoteKind::Tap(Lane::Red),
            start,
            end: None,
        };
        let timeline = Timeline::default().with_play_notes(vec![tap(48_000), tap(96_000)]);
        let mut juge = MiniJuge {
            jugement: Some(Jugement::new(&timeline, Fenetres::default())),
            ..MiniJuge::default()
        };
        assert_eq!(juge.verdict(), "— · série 0");

        let appui = EngineEvent {
            kind: EngineEventKind::ButtonDown(Lane::Red),
            position: 48_000 + 576,
        };
        assert_eq!(juge.juger(&appui, &sections()), None);
        assert_eq!(juge.verdict(), "Perfect +12 ms · série 1");

        juge.avancer(96_000 + 4_801);
        assert_eq!(juge.verdict(), "Miss · série 0");
        // Sans Difficulté, pas de jugement.
        assert_eq!(MiniJuge::default().verdict(), "—");
    }

    #[test]
    fn le_mini_judge_lance_le_rewind_sur_le_geste() {
        let mut juge = MiniJuge::default();
        assert_eq!(
            juge.juger(&ev(EngineEventKind::RewindGesture), &sections()),
            Some(Command::TriggerRewind)
        );
    }

    #[test]
    fn le_bouton_euphoria_bascule_l_euphoria_et_le_relachement_ne_fait_rien() {
        let mut juge = MiniJuge::default();
        let s = sections();
        let appui = ev(EngineEventKind::EuphoriaButton(true));
        let relache = ev(EngineEventKind::EuphoriaButton(false));
        assert_eq!(juge.juger(&appui, &s), Some(Command::SetEuphoria(true)));
        assert_eq!(juge.dernier(), "Euphoria ON");
        assert_eq!(juge.juger(&relache, &s), None);
        assert_eq!(juge.juger(&appui, &s), Some(Command::SetEuphoria(false)));
        assert_eq!(juge.dernier(), "Euphoria OFF");
    }

    #[test]
    fn les_autres_evenements_ne_donnent_aucune_commande() {
        let mut juge = MiniJuge::default();
        let s = sections();
        for kind in [
            EngineEventKind::Beat,
            EngineEventKind::SectionStart(1),
            EngineEventKind::ZoneEnter {
                kind: ZoneKind::Euphoria,
                lane: Lane::Red,
            },
            EngineEventKind::MixEnded,
            EngineEventKind::RewindDone(Some(0)),
        ] {
            assert_eq!(juge.juger(&ev(kind), &s), None, "{kind:?}");
        }
    }

    #[test]
    fn la_section_et_le_dernier_rewind_sont_affiches_par_leur_nom() {
        let mut juge = MiniJuge::default();
        let s = sections();
        assert_eq!(juge.section(&s), "—");
        assert_eq!(juge.dernier(), "—");
        juge.juger(&ev(EngineEventKind::SectionStart(1)), &s);
        assert_eq!(juge.section(&s), "Drop");
        juge.juger(&ev(EngineEventKind::RewindDone(Some(0))), &s);
        assert_eq!(juge.section(&s), "Intro");
        assert_eq!(juge.dernier(), "Rewind → Intro");
        juge.juger(&ev(EngineEventKind::RewindDone(None)), &s);
        assert_eq!(juge.section(&s), "—");
        assert_eq!(juge.dernier(), "Rewind → début");
    }

    fn zone_effet(
        effect: rro_core::EffectKind,
        lane: Lane,
        all: bool,
        entree: bool,
    ) -> EngineEvent {
        let kind = ZoneKind::Effect { effect, all };
        ev(if entree {
            EngineEventKind::ZoneEnter { kind, lane }
        } else {
            EngineEventKind::ZoneExit { kind, lane }
        })
    }

    #[test]
    fn le_mini_judge_suit_les_zones_d_effet_actives() {
        use rro_core::EffectKind::{Delay, Filter};
        let mut juge = MiniJuge::default();
        let s = sections();
        assert_eq!(juge.effets(), "—");
        assert_eq!(
            juge.juger(&zone_effet(Filter, Lane::Green, false, true), &s),
            None
        );
        assert_eq!(juge.effets(), "Filter Green");
        // Une Zone `all` est affichée comme telle, quelle que soit sa Lane dans le Chart.
        juge.juger(&zone_effet(Delay, Lane::Red, true, true), &s);
        assert_eq!(juge.effets(), "Filter Green + Delay all");
        juge.juger(&zone_effet(Filter, Lane::Green, false, false), &s);
        assert_eq!(juge.effets(), "Delay all");
        juge.juger(&zone_effet(Delay, Lane::Red, true, false), &s);
        assert_eq!(juge.effets(), "—");
    }

    #[test]
    fn un_sample_declenche_devient_le_dernier_fait() {
        let mut juge = MiniJuge::default();
        let fait = juge.juger(&ev(EngineEventKind::SampleTriggered(2)), &sections());
        assert_eq!(fait, None);
        assert_eq!(juge.dernier(), "Sample 2");
    }

    #[test]
    fn la_ligne_des_effets_donne_l_effet_actif_et_le_parametre() {
        assert_eq!(effets_etat("—", 0.5), "effet — · param 0.50");
        assert_eq!(
            effets_etat("BeatRoll Blue", 0.137),
            "effet BeatRoll Blue · param 0.14"
        );
    }

    #[test]
    fn decks_en_play_puis_en_scratch_avec_leur_vitesse() {
        let mut snap = Renderer::new(RendererConfig::default()).snapshot();
        assert_eq!(decks_etat(&snap), "Green PLAY · Blue PLAY");
        snap.green_deck.mode = DeckMode::Scratch;
        snap.green_deck.rate = -0.984;
        assert_eq!(decks_etat(&snap), "Green SCRATCH ×-0.98 · Blue PLAY");
        snap.blue_deck.mode = DeckMode::Scratch;
        snap.blue_deck.rate = 0.5;
        assert_eq!(
            decks_etat(&snap),
            "Green SCRATCH ×-0.98 · Blue SCRATCH ×+0.50"
        );
    }
}
