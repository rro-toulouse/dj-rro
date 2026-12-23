//! Génère les Mixes de test synthétiques dans `engine/tests/golden/mixes/` (PRD M1).
//!
//! `cargo run -p rro-adapters --example gen-test-mix`
//!
//! Signaux déterministes, une signature par Lane pour reconnaître les Stems dans un WAV :
//! Green = sinus 440 Hz, Blue = sinus 660 Hz, Red = un clic par temps à 120 BPM.
//! FLAC 24 bits, 48 kHz, stéréo (L = R).
//!
//! Mixes invalides (1 s, refusés au chargement, ticket #15) : `invalides/stem-manquant`,
//! `stem-44k1`, `stem-mono`, `durees-inegales`, `format-inconnu`.
//!
//! Mix `scratch` (PRD M4, 12 s) : Green = balayage 200 → 2000 Hz répété chaque seconde, pour
//! entendre et mesurer le sens et la vitesse du Scratch ; Blue = sinus 440 Hz ; Red = silence.
//! `chart_expert.json` : Scratch Zone Green de 2 s à 6 s, Scratch Zone Blue de 8 s à 10 s.
//!
//! Mix `chart` (PRD M5a, 16 s) : Green = sinus 440 Hz, Blue = sinus 660 Hz, Red = un clic par
//! temps à 120 BPM, aligné sur le Marker de tempo. `chart_expert.json` : tempo à 0, Sections
//! « Intro » (0 s) et « Drop » (8 s), Notes de crossfade (Green 2 s, Blue 4 s, centre 6 s,
//! Blue 10 s), centre forcé de 11 à 12 s, Euphoria Phrase de 12 à 14 s.
//!
//! Mix `fx` (PRD M5b, 12 s, 120 BPM) : Green = sinus 100 Hz + 5 kHz, Blue = balayage répété,
//! Red = un clic par temps. `chart_expert.json` : tempo à 0, Filter Green de 1 à 4 s, BeatRoll
//! Blue de 5 à 7 s, Delay Red de 8 à 10 s, Filter `all` de 10,5 à 11,5 s, Zone de sample Red
//! (sample 1) de 2 à 3 s. `samples/01.wav` : salve de 200 ms à 880 Hz ; `samples/02.wav` : 300 ms
//! à 660 Hz (dans le dossier, mais visé par aucune Zone).
//!
//! `invalides/samples` (1 s) : `expert` vise un sample absent (05), `hard` un sample mono (01).
//!
//! `invalides/charts` (1 s) : un Chart invalide par Difficulté (#68) — `beginner` Zone inversée,
//! `easy` Zone hors durée, `medium` type inconnu (`spike`), `hard` Scratch Zone Red, `expert` chevauchement.
//!
//! Mixes `judge/<partie>` (PRD M13, 16 s) : les Stems du Mix `chart`, et un Chart Easy et un
//! Chart Expert par famille de gestes, pour les traces golden du Judge
//! (`engine/tests/golden/judge/README.md`) : `taps`, `tenue`, `scratch`, `crossfade`, `euphoria`
//! et `rewind`. Tempo à 120 BPM depuis 0.
//!
//! `cargo run -p rro-adapters --example gen-test-mix -- perf <dossier>` : seulement le Mix de la
//! mesure de performance du jeu web (PRD M14, CA-5), hors des golden et jamais commité. 64 s,
//! les Stems du Mix `chart` ; `chart_expert.json` répète toutes les 8 s des taps en croches, un
//! accord, une Note tenue, des crossfades et une Euphoria Phrase ; `script.json` joue chaque tap
//! et chaque tenue, en Song Position, et active l'Euphoria après chaque Phrase.

use std::f64::consts::TAU;
use std::fs;
use std::path::Path;

use flacenc::component::BitRepr;
use flacenc::error::Verify;

const SAMPLE_RATE: usize = 48_000;
const BITS: usize = 24;
/// Taille des blocs FLAC : 0,1 s, diviseur de toute durée au dixième de seconde.
const BLOCK_FRAMES: usize = 4_800;
const FULL_SCALE: f64 = ((1 << (BITS - 1)) - 1) as f64;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if let [mode, dossier] = args.as_slice() {
        assert_eq!(mode, "perf", "usage : gen-test-mix [perf <dossier>]");
        perf(Path::new(dossier));
        println!("Mix de la mesure de performance écrit dans {dossier}");
        return;
    }
    let racine = Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/golden/mixes");
    sinus_3_lanes(&racine.join("sinus-3-lanes"));
    invalides(&racine.join("invalides"));
    scratch(&racine.join("scratch"));
    chart(&racine.join("chart"));
    fx(&racine.join("fx"));
    samples_invalides(&racine.join("invalides/samples"));
    charts_invalides(&racine.join("invalides/charts"));
    judge(&racine.join("judge"));
    println!("Mixes de test écrits dans {}", racine.display());
}

/// Mix de référence : 4 s.
fn sinus_3_lanes(dossier: &Path) {
    let frames = 4 * SAMPLE_RATE;
    fs::create_dir_all(dossier).expect("création du dossier");
    Flac::stereo_48k(sinus(440.0, 0.25, frames)).ecrire(&dossier.join("green.flac"));
    Flac::stereo_48k(sinus(660.0, 0.25, frames)).ecrire(&dossier.join("blue.flac"));
    Flac::stereo_48k(clics(120.0, 0.5, frames)).ecrire(&dossier.join("red.flac"));
    fs::write(
        dossier.join("mix.json"),
        "{\n  \"format\": 1,\n  \"title\": \"Sinus 3 Lanes\",\n  \"artist\": \"rro-adapters gen-test-mix\"\n}\n",
    )
    .expect("écriture de mix.json");
}

const MIX_JSON_INVALIDE: &str = "{
  \"format\": 1,
  \"title\": \"Mix invalide\"
}
";

/// Mixes de 1 s qui violent chacun une règle du format natif.
fn invalides(racine: &Path) {
    let une_seconde = SAMPLE_RATE;
    let ecrire = |nom: &str, green: Flac, blue: Flac, red: Option<Flac>, json: &str| {
        let dossier = racine.join(nom);
        let _ = fs::remove_dir_all(&dossier);
        fs::create_dir_all(&dossier).expect("création du dossier");
        green.ecrire(&dossier.join("green.flac"));
        blue.ecrire(&dossier.join("blue.flac"));
        if let Some(red) = red {
            red.ecrire(&dossier.join("red.flac"));
        }
        fs::write(dossier.join("mix.json"), json).expect("écriture de mix.json");
    };
    let stem = |frequence| Flac::stereo_48k(sinus(frequence, 0.25, une_seconde));

    ecrire(
        "stem-manquant",
        stem(440.0),
        stem(660.0),
        None,
        MIX_JSON_INVALIDE,
    );
    ecrire(
        "stem-44k1",
        stem(440.0),
        Flac {
            sample_rate: 44_100,
            channels: 2,
            block_frames: 4_410,
            mono: sinus_a(44_100, 660.0, 0.25, 44_100),
        },
        Some(stem(880.0)),
        MIX_JSON_INVALIDE,
    );
    ecrire(
        "stem-mono",
        stem(440.0),
        stem(660.0),
        Some(Flac {
            channels: 1,
            ..stem(880.0)
        }),
        MIX_JSON_INVALIDE,
    );
    ecrire(
        "durees-inegales",
        Flac::stereo_48k(sinus(440.0, 0.25, une_seconde - SAMPLE_RATE / 10)),
        stem(660.0),
        Some(stem(880.0)),
        MIX_JSON_INVALIDE,
    );
    ecrire(
        "format-inconnu",
        stem(440.0),
        stem(660.0),
        Some(stem(880.0)),
        "{
  \"format\": 2,
  \"title\": \"Mix d'un format futur\"
}
",
    );
}

/// Mix du Scratch : 12 s.
fn scratch(dossier: &Path) {
    let frames = 12 * SAMPLE_RATE;
    let _ = fs::remove_dir_all(dossier);
    fs::create_dir_all(dossier).expect("création du dossier");
    Flac::stereo_48k(balayages(200.0, 2000.0, 0.25, frames)).ecrire(&dossier.join("green.flac"));
    Flac::stereo_48k(sinus(440.0, 0.25, frames)).ecrire(&dossier.join("blue.flac"));
    Flac::stereo_48k(vec![0.0; frames]).ecrire(&dossier.join("red.flac"));
    fs::write(
        dossier.join("mix.json"),
        "{\n  \"format\": 1,\n  \"title\": \"Scratch\",\n  \"artist\": \"rro-adapters gen-test-mix\"\n}\n",
    )
    .expect("écriture de mix.json");
    fs::write(
        dossier.join("chart_expert.json"),
        r#"{
  "format": 1,
  "zones": [
    { "type": "scratch", "lane": "green", "start_us": 2000000, "end_us": 6000000 },
    { "type": "scratch", "lane": "blue", "start_us": 8000000, "end_us": 10000000 }
  ]
}
"#,
    )
    .expect("écriture du Chart");
}

/// Mix du jalon M5a : 16 s, Chart `expert` avec tempo, Sections, Notes de crossfade et Zones.
fn chart(dossier: &Path) {
    let frames = 16 * SAMPLE_RATE;
    let _ = fs::remove_dir_all(dossier);
    fs::create_dir_all(dossier).expect("création du dossier");
    Flac::stereo_48k(sinus(440.0, 0.25, frames)).ecrire(&dossier.join("green.flac"));
    Flac::stereo_48k(sinus(660.0, 0.25, frames)).ecrire(&dossier.join("blue.flac"));
    Flac::stereo_48k(clics(120.0, 0.5, frames)).ecrire(&dossier.join("red.flac"));
    fs::write(
        dossier.join("mix.json"),
        "{\n  \"format\": 1,\n  \"title\": \"Chart\",\n  \"artist\": \"rro-adapters gen-test-mix\"\n}\n",
    )
    .expect("écriture de mix.json");
    fs::write(
        dossier.join("chart_expert.json"),
        r#"{
  "format": 1,
  "markers": [
    { "type": "tempo", "start_us": 0, "beat_us": 500000 },
    { "type": "section", "start_us": 0, "name": "Intro" },
    { "type": "section", "start_us": 8000000, "name": "Drop" }
  ],
  "notes": [
    { "type": "crossfade", "target": "green", "start_us": 2000000 },
    { "type": "crossfade", "target": "blue", "start_us": 4000000 },
    { "type": "crossfade", "target": "centre", "start_us": 6000000 },
    { "type": "crossfade", "target": "blue", "start_us": 10000000 }
  ],
  "zones": [
    { "type": "forced-centre", "lane": "red", "start_us": 11000000, "end_us": 12000000 },
    { "type": "euphoria", "lane": "red", "start_us": 12000000, "end_us": 14000000 }
  ]
}
"#,
    )
    .expect("écriture du Chart");
}

/// Mix du jalon M5b : 12 s, Zones d'effets et de sample, samples en WAV.
fn fx(dossier: &Path) {
    let frames = 12 * SAMPLE_RATE;
    let _ = fs::remove_dir_all(dossier);
    fs::create_dir_all(dossier.join("samples")).expect("création du dossier");
    let deux_sinus: Vec<f64> = sinus(100.0, 0.2, frames)
        .iter()
        .zip(sinus(5_000.0, 0.2, frames))
        .map(|(a, b)| a + b)
        .collect();
    Flac::stereo_48k(deux_sinus).ecrire(&dossier.join("green.flac"));
    Flac::stereo_48k(balayages(200.0, 2000.0, 0.25, frames)).ecrire(&dossier.join("blue.flac"));
    Flac::stereo_48k(clics(120.0, 0.5, frames)).ecrire(&dossier.join("red.flac"));
    fs::write(
        dossier.join("mix.json"),
        "{\n  \"format\": 1,\n  \"title\": \"Effets\",\n  \"artist\": \"rro-adapters gen-test-mix\"\n}\n",
    )
    .expect("écriture de mix.json");
    fs::write(
        dossier.join("chart_expert.json"),
        r#"{
  "format": 1,
  "markers": [
    { "type": "tempo", "start_us": 0, "beat_us": 500000 }
  ],
  "zones": [
    { "type": "fx", "lane": "green", "effect": "filter", "start_us": 1000000, "end_us": 4000000 },
    { "type": "fx", "lane": "blue", "effect": "beatroll", "start_us": 5000000, "end_us": 7000000 },
    { "type": "fx", "lane": "red", "effect": "delay", "start_us": 8000000, "end_us": 10000000 },
    { "type": "fx", "lane": "all", "effect": "filter", "start_us": 10500000, "end_us": 11500000 },
    { "type": "sample", "lane": "red", "sample": 1, "start_us": 2000000, "end_us": 3000000 }
  ]
}
"#,
    )
    .expect("écriture du Chart");
    ecrire_wav(
        &dossier.join("samples/01.wav"),
        2,
        &sinus(880.0, 0.3, SAMPLE_RATE / 5),
    );
    ecrire_wav(
        &dossier.join("samples/02.wav"),
        2,
        &sinus(660.0, 0.3, SAMPLE_RATE * 3 / 10),
    );
}

/// Mix de 1 s : `expert` vise un sample absent, `hard` un sample mono.
fn samples_invalides(dossier: &Path) {
    let _ = fs::remove_dir_all(dossier);
    fs::create_dir_all(dossier.join("samples")).expect("création du dossier");
    let stem = |frequence| Flac::stereo_48k(sinus(frequence, 0.25, SAMPLE_RATE));
    stem(440.0).ecrire(&dossier.join("green.flac"));
    stem(660.0).ecrire(&dossier.join("blue.flac"));
    stem(880.0).ecrire(&dossier.join("red.flac"));
    fs::write(dossier.join("mix.json"), MIX_JSON_INVALIDE).expect("écriture de mix.json");
    let zone = |n: u8| {
        format!(
            "{{\n  \"format\": 1,\n  \"zones\": [\n    {{ \"type\": \"sample\", \"lane\": \"red\", \"sample\": {n}, \"start_us\": 0, \"end_us\": 500000 }}\n  ]\n}}\n"
        )
    };
    fs::write(dossier.join("chart_expert.json"), zone(5)).expect("écriture du Chart");
    fs::write(dossier.join("chart_hard.json"), zone(1)).expect("écriture du Chart");
    ecrire_wav(
        &dossier.join("samples/01.wav"),
        1,
        &sinus(880.0, 0.3, SAMPLE_RATE / 5),
    );
}

/// WAV PCM 16 bits à 48 kHz, signal mono dupliqué sur `channels` canaux.
fn ecrire_wav(chemin: &Path, channels: u16, mono: &[f64]) {
    let spec = hound::WavSpec {
        channels,
        sample_rate: SAMPLE_RATE as u32,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut wav = hound::WavWriter::create(chemin, spec).expect("création du WAV");
    for &s in mono {
        let v = (s * f64::from(i16::MAX)).round() as i16;
        for _ in 0..channels {
            wav.write_sample(v).expect("écriture du WAV");
        }
    }
    wav.finalize().expect("fin du WAV");
}

/// Mix de 1 s dont chaque Difficulté porte un Chart invalide différent.
fn charts_invalides(dossier: &Path) {
    let _ = fs::remove_dir_all(dossier);
    fs::create_dir_all(dossier).expect("création du dossier");
    let stem = |frequence| Flac::stereo_48k(sinus(frequence, 0.25, SAMPLE_RATE));
    stem(440.0).ecrire(&dossier.join("green.flac"));
    stem(660.0).ecrire(&dossier.join("blue.flac"));
    stem(880.0).ecrire(&dossier.join("red.flac"));
    fs::write(dossier.join("mix.json"), MIX_JSON_INVALIDE).expect("écriture de mix.json");
    let zone = |kind: &str, lane: &str, start_us: i64, end_us: i64| {
        format!(
            "    {{ \"type\": \"{kind}\", \"lane\": \"{lane}\", \"start_us\": {start_us}, \"end_us\": {end_us} }}"
        )
    };
    let charts = [
        ("beginner", vec![zone("scratch", "green", 500_000, 200_000)]),
        (
            "easy",
            vec![
                zone("scratch", "green", 0, 500_000),
                zone("scratch", "blue", 500_000, 1_500_000),
            ],
        ),
        ("medium", vec![zone("spike", "green", 0, 500_000)]),
        ("hard", vec![zone("scratch", "red", 0, 500_000)]),
        (
            "expert",
            vec![
                zone("scratch", "green", 0, 500_000),
                zone("scratch", "blue", 0, 300_000),
                zone("scratch", "green", 400_000, 800_000),
            ],
        ),
    ];
    for (difficulte, zones) in charts {
        fs::write(
            dossier.join(format!("chart_{difficulte}.json")),
            format!(
                "{{\n  \"format\": 1,\n  \"zones\": [\n{}\n  ]\n}}\n",
                zones.join(",\n")
            ),
        )
        .expect("écriture du Chart");
    }
}

/// Mixes des traces golden du Judge (PRD M13) : une famille de gestes par Mix, chacune en Easy
/// et en Expert. Les temps sont en secondes de Song Position.
fn judge(racine: &Path) {
    let _ = fs::remove_dir_all(racine);
    let lanes = ["green", "blue", "red"];

    // Taps justes et ratés : l'Easy n'a qu'une Note sur deux, ses appuis en trop sont des Strays.
    let taps_expert: Vec<String> = [
        (1.0, "green"),
        (1.5, "blue"),
        (2.0, "red"),
        (2.5, "green"),
        (3.0, "blue"),
        (3.5, "red"),
        (4.0, "green"),
        (4.5, "blue"),
        (5.0, "red"),
        (5.5, "green"),
        (6.0, "blue"),
        (6.5, "red"),
        (7.0, "green"),
        (7.0, "blue"),
        (8.0, "red"),
        (9.0, "green"),
        (10.0, "blue"),
        (10.5, "green"),
        (11.0, "red"),
        (11.5, "blue"),
        (12.0, "green"),
        (12.5, "red"),
        (13.0, "blue"),
        (13.5, "green"),
        (14.0, "red"),
    ]
    .iter()
    .map(|&(t, lane)| tap(lane, t))
    .collect();
    let taps_easy = [
        (1.0, "green"),
        (2.0, "red"),
        (3.0, "blue"),
        (4.0, "green"),
        (5.0, "red"),
        (6.0, "blue"),
        (7.0, "green"),
        (8.0, "red"),
        (9.0, "green"),
        (10.0, "blue"),
        (11.0, "red"),
        (12.0, "green"),
        (13.0, "blue"),
        (14.0, "red"),
    ]
    .iter()
    .map(|&(t, lane)| tap(lane, t))
    .collect();
    mix_judge(&racine.join("taps"), "Taps", taps_easy, taps_expert, vec![]);

    // Notes tenues : tenue jusqu'au bout, lâchée trop tôt, prise en retard.
    let tenue_expert = vec![
        tenu("green", 1.0, 3.0),
        tenu("blue", 4.0, 6.0),
        tenu("red", 7.0, 9.0),
        tap("green", 10.0),
        tenu("green", 11.0, 13.0),
    ];
    let tenue_easy = vec![
        tenu("green", 1.0, 3.0),
        tenu("blue", 4.0, 6.0),
        tenu("red", 7.0, 9.0),
        tenu("green", 11.0, 13.0),
    ];
    mix_judge(
        &racine.join("tenue"),
        "Tenue",
        tenue_easy,
        tenue_expert,
        vec![],
    );

    // Scratch : dans une Scratch Zone par Lane de Deck ; l'Easy n'attend aucun sens.
    let zones_scratch = vec![
        zone("scratch", "green", 1.0, 7.0),
        zone("scratch", "blue", 8.0, 14.0),
    ];
    let scratch_expert = vec![
        scratch_note("green", "up", 1.5),
        scratch_note("green", "down", 2.0),
        scratch_note("green", "up", 2.5),
        scratch_note("green", "up", 3.0),
        scratch_tenu("green", "any", 4.0, 6.0),
        scratch_note("blue", "up", 8.5),
        scratch_note("blue", "down", 9.0),
        scratch_tenu("blue", "any", 10.0, 12.0),
    ];
    let scratch_easy = vec![
        scratch_note("green", "any", 1.5),
        scratch_note("green", "any", 2.5),
        scratch_tenu("green", "any", 4.0, 6.0),
        scratch_note("blue", "any", 8.5),
        scratch_tenu("blue", "any", 10.0, 12.0),
    ];
    mix_judge_zones(
        &racine.join("scratch"),
        "Scratch",
        (scratch_easy, scratch_expert),
        zones_scratch,
    );

    // Crossfade : le crossfade Blue de 9,5 s, en centre forcé, n'est ni affiché ni jugé.
    let crossfade_easy = vec![
        crossfade("green", 1.0),
        crossfade("blue", 2.0),
        crossfade("centre", 3.0),
        crossfade("green", 4.0),
        crossfade("blue", 5.0),
        crossfade("blue", 9.5),
        crossfade("centre", 11.0),
        crossfade("blue", 12.0),
        crossfade("green", 13.0),
    ];
    let mut crossfade_expert = crossfade_easy.clone();
    crossfade_expert.splice(5..5, [spike("blue", 6.0), spike("green", 7.0)]);
    mix_judge_zones(
        &racine.join("crossfade"),
        "Crossfade",
        (crossfade_easy, crossfade_expert),
        vec![zone("forced-centre", "red", 9.0, 10.0)],
    );

    // Euphoria : une Phrase propre (un segment), une Phrase avec un raté, puis l'Euphoria.
    let zones_euphoria = vec![
        zone("euphoria", "red", 1.0, 3.0),
        zone("euphoria", "red", 3.5, 5.0),
    ];
    let euphoria_expert = vec![
        tap("green", 1.0),
        tap("blue", 1.5),
        tap("red", 2.0),
        tap("green", 2.5),
        tap("green", 3.5),
        tap("blue", 4.0),
        tap("red", 4.5),
        tap("green", 6.0),
        tap("blue", 6.5),
        tap("red", 7.0),
        crossfade("blue", 8.0),
        crossfade("green", 9.0),
        tap("green", 10.0),
        crossfade("blue", 14.5),
    ];
    let euphoria_easy = vec![
        tap("green", 1.0),
        tap("red", 2.0),
        tap("green", 3.5),
        tap("red", 4.5),
        tap("green", 6.0),
        tap("red", 7.0),
        crossfade("blue", 8.0),
        crossfade("green", 9.0),
        tap("green", 10.0),
        crossfade("blue", 14.5),
    ];
    mix_judge_zones(
        &racine.join("euphoria"),
        "Euphoria",
        (euphoria_easy, euphoria_expert),
        zones_euphoria,
    );

    // Rewind : 64 taps en doubles croches (la charge vient à 40 en Easy, à 60 en Expert), puis
    // la Section B, rejouée après le Rewind. L'Easy n'a que les 48 premiers taps.
    let doubles: Vec<String> = (0..64)
        .map(|i| tap(lanes[i % 3], 0.5 + 0.125 * i as f64))
        .collect();
    let section_b: Vec<String> = (0..9)
        .map(|i| tap(lanes[i % 3], 8.5 + 0.25 * i as f64))
        .chain([tap("green", 12.0), tap("blue", 12.5)])
        .collect();
    let rewind_expert = doubles.iter().chain(&section_b).cloned().collect();
    let rewind_easy = doubles[..48].iter().chain(&section_b).cloned().collect();
    mix_judge(
        &racine.join("rewind"),
        "Rewind",
        rewind_easy,
        rewind_expert,
        vec![],
    );
}

/// Mix d'une famille de gestes, sans Zone.
fn mix_judge(
    dossier: &Path,
    titre: &str,
    easy: Vec<String>,
    expert: Vec<String>,
    zones: Vec<String>,
) {
    mix_judge_zones(dossier, titre, (easy, expert), zones);
}

/// Mix d'une famille de gestes : les Stems du Mix `chart`, Sections A (0 s) et B (8 s), tempo à
/// 120 BPM, et les Notes et Zones des Charts Easy et Expert.
fn mix_judge_zones(
    dossier: &Path,
    titre: &str,
    (easy, expert): (Vec<String>, Vec<String>),
    zones: Vec<String>,
) {
    let frames = 16 * SAMPLE_RATE;
    fs::create_dir_all(dossier).expect("création du dossier");
    Flac::stereo_48k(sinus(440.0, 0.25, frames)).ecrire(&dossier.join("green.flac"));
    Flac::stereo_48k(sinus(660.0, 0.25, frames)).ecrire(&dossier.join("blue.flac"));
    Flac::stereo_48k(clics(120.0, 0.5, frames)).ecrire(&dossier.join("red.flac"));
    fs::write(
        dossier.join("mix.json"),
        format!(
            "{{\n  \"format\": 1,\n  \"title\": \"Judge {titre}\",\n  \"artist\": \"rro-adapters gen-test-mix\"\n}}\n"
        ),
    )
    .expect("écriture de mix.json");
    for (difficulte, notes) in [("easy", easy), ("expert", expert)] {
        let liste = |elements: &[String]| {
            if elements.is_empty() {
                "[]".to_string()
            } else {
                format!("[\n    {}\n  ]", elements.join(",\n    "))
            }
        };
        fs::write(
            dossier.join(format!("chart_{difficulte}.json")),
            format!(
                "{{\n  \"format\": 1,\n  \"markers\": [\n    \
                 {{ \"type\": \"tempo\", \"start_us\": 0, \"beat_us\": 500000 }},\n    \
                 {{ \"type\": \"section\", \"start_us\": 0, \"name\": \"A\" }},\n    \
                 {{ \"type\": \"section\", \"start_us\": 8000000, \"name\": \"B\" }}\n  ],\n  \
                 \"notes\": {},\n  \"zones\": {}\n}}\n",
                liste(&notes),
                liste(&zones)
            ),
        )
        .expect("écriture du Chart");
    }
}

/// Secondes → µs.
/// Durée du Mix de la mesure de performance, en secondes : 60 s de mesure et une marge.
const PERF_SECONDES: usize = 64;
/// Pré-roll du moteur (`DEFAULT_PREROLL_FRAMES`) : la Song Position 0 tombe à l'Output Clock 2 s.
/// Mix de la mesure de performance du jeu web (PRD M14, CA-5) : voir l'en-tête.
fn perf(dossier: &Path) {
    let frames = PERF_SECONDES * SAMPLE_RATE;
    let _ = fs::remove_dir_all(dossier);
    fs::create_dir_all(dossier).expect("création du dossier");
    Flac::stereo_48k(sinus(440.0, 0.25, frames)).ecrire(&dossier.join("green.flac"));
    Flac::stereo_48k(sinus(660.0, 0.25, frames)).ecrire(&dossier.join("blue.flac"));
    Flac::stereo_48k(clics(120.0, 0.5, frames)).ecrire(&dossier.join("red.flac"));
    fs::write(
        dossier.join("mix.json"),
        "{\n  \"format\": 1,\n  \"title\": \"Perf\",\n  \"artist\": \"rro-adapters gen-test-mix\"\n}\n",
    )
    .expect("écriture de mix.json");

    let lanes = ["green", "blue", "red"];
    let mut notes = Vec::new();
    let mut zones = Vec::new();
    // (lanes, début, fin) de chaque appui du script ; l'accord est un seul Turntable State.
    let mut appuis: Vec<(Vec<&str>, f64, f64)> = Vec::new();
    for bloc in 0..PERF_SECONDES / 8 {
        let b = (bloc * 8) as f64;
        for i in 0..12 {
            let t = b + 0.5 + 0.25 * i as f64;
            notes.push(tap(lanes[i % 3], t));
            appuis.push((vec![lanes[i % 3]], t, t + 0.04));
        }
        notes.push(tap("green", b + 3.5));
        notes.push(tap("blue", b + 3.5));
        appuis.push((vec!["green", "blue"], b + 3.5, b + 3.54));
        notes.push(tenu("red", b + 4.0, b + 5.5));
        appuis.push((vec!["red"], b + 4.0, b + 5.5));
        notes.push(crossfade("blue", b + 6.0));
        notes.push(crossfade("green", b + 7.0));
        zones.push(zone("euphoria", "red", b + 0.5, b + 3.0));
        // La Phrase jouée sans raté, le bouton active l'Euphoria : la mesure la comprend.
        appuis.push((vec!["euphoria"], b + 3.1, b + 3.15));
    }
    appuis.sort_by(|a, b| a.1.total_cmp(&b.1));
    fs::write(
        dossier.join("chart_expert.json"),
        format!(
            "{{\n  \"format\": 1,\n  \"markers\": [\n    \
             {{ \"type\": \"tempo\", \"start_us\": 0, \"beat_us\": 500000 }},\n    \
             {{ \"type\": \"section\", \"start_us\": 0, \"name\": \"A\" }}\n  ],\n  \
             \"notes\": [\n    {}\n  ],\n  \"zones\": [\n    {}\n  ]\n}}\n",
            notes.join(",\n    "),
            zones.join(",\n    ")
        ),
    )
    .expect("écriture du Chart");

    // Le jeu rejoue les commandes depuis la Song Position 0 (`scripter`) : le Pré-roll est déjà compté.
    let at = |s: f64| (s * SAMPLE_RATE as f64).round() as i64;
    let mut commandes = vec!["{\"at\": 0, \"cmd\": \"play\"}".to_string()];
    for (boutons, debut, fin) in appuis {
        commandes.push(format!(
            "{{\"at\": {}, \"cmd\": \"input\", \"buttons\": [\"{}\"]}}",
            at(debut),
            boutons.join("\", \"")
        ));
        commandes.push(format!(
            "{{\"at\": {}, \"cmd\": \"input\", \"buttons\": []}}",
            at(fin)
        ));
    }
    fs::write(
        dossier.join("script.json"),
        format!("[\n  {}\n]\n", commandes.join(",\n  ")),
    )
    .expect("écriture du script");
}

fn us(s: f64) -> i64 {
    (s * 1e6).round() as i64
}

fn tap(lane: &str, s: f64) -> String {
    format!(
        "{{ \"type\": \"tap\", \"lane\": \"{lane}\", \"start_us\": {} }}",
        us(s)
    )
}

fn tenu(lane: &str, s: f64, fin: f64) -> String {
    format!(
        "{{ \"type\": \"tap\", \"lane\": \"{lane}\", \"start_us\": {}, \"end_us\": {} }}",
        us(s),
        us(fin)
    )
}

fn scratch_note(lane: &str, direction: &str, s: f64) -> String {
    format!(
        "{{ \"type\": \"scratch\", \"lane\": \"{lane}\", \"direction\": \"{direction}\", \"start_us\": {} }}",
        us(s)
    )
}

fn scratch_tenu(lane: &str, direction: &str, s: f64, fin: f64) -> String {
    format!(
        "{{ \"type\": \"scratch\", \"lane\": \"{lane}\", \"direction\": \"{direction}\", \"start_us\": {}, \"end_us\": {} }}",
        us(s),
        us(fin)
    )
}

fn crossfade(target: &str, s: f64) -> String {
    format!(
        "{{ \"type\": \"crossfade\", \"target\": \"{target}\", \"start_us\": {} }}",
        us(s)
    )
}

fn spike(target: &str, s: f64) -> String {
    format!(
        "{{ \"type\": \"spike\", \"target\": \"{target}\", \"start_us\": {} }}",
        us(s)
    )
}

fn zone(kind: &str, lane: &str, s: f64, fin: f64) -> String {
    format!(
        "{{ \"type\": \"{kind}\", \"lane\": \"{lane}\", \"start_us\": {}, \"end_us\": {} }}",
        us(s),
        us(fin)
    )
}

/// Balayage linéaire de `debut` à `fin` Hz sur 1 s, répété.
fn balayages(debut: f64, fin: f64, amplitude: f64, frames: usize) -> Vec<f64> {
    (0..frames)
        .map(|n| {
            let t = (n % SAMPLE_RATE) as f64 / SAMPLE_RATE as f64;
            amplitude * (TAU * (debut * t + (fin - debut) * t * t / 2.0)).sin()
        })
        .collect()
}

fn sinus(frequence: f64, amplitude: f64, frames: usize) -> Vec<f64> {
    sinus_a(SAMPLE_RATE, frequence, amplitude, frames)
}

fn sinus_a(sample_rate: usize, frequence: f64, amplitude: f64, frames: usize) -> Vec<f64> {
    (0..frames)
        .map(|n| amplitude * (TAU * frequence * n as f64 / sample_rate as f64).sin())
        .collect()
}

/// Un clic d'1 ms à chaque temps.
fn clics(bpm: f64, amplitude: f64, frames: usize) -> Vec<f64> {
    let periode = (60.0 / bpm * SAMPLE_RATE as f64) as usize;
    let duree = SAMPLE_RATE / 1000;
    (0..frames)
        .map(|n| if n % periode < duree { amplitude } else { 0.0 })
        .collect()
}

/// Stem à encoder : un signal mono, dupliqué sur `channels` canaux.
struct Flac {
    sample_rate: usize,
    channels: usize,
    /// Taille des blocs FLAC ; doit diviser la durée (voir `ecrire`).
    block_frames: usize,
    mono: Vec<f64>,
}

impl Flac {
    fn stereo_48k(mono: Vec<f64>) -> Self {
        Self {
            sample_rate: SAMPLE_RATE,
            channels: 2,
            block_frames: BLOCK_FRAMES,
            mono,
        }
    }

    fn ecrire(&self, chemin: &Path) {
        let entrelace: Vec<i32> = self
            .mono
            .iter()
            .flat_map(|&s| std::iter::repeat_n((s * FULL_SCALE).round() as i32, self.channels))
            .collect();
        // Tous les blocs doivent avoir la même taille : sinon flacenc déclare un `min_blocksize`
        // (dernier bloc partiel) inférieur au `max_blocksize` tout en numérotant les trames en
        // taille fixe, et symphonia rejette le flux.
        assert_eq!(
            self.mono.len() % self.block_frames,
            0,
            "durée non multiple de {} frames",
            self.block_frames
        );
        let mut config = flacenc::config::Encoder::default();
        config.block_size = self.block_frames;
        let config = config.into_verified().expect("configuration flacenc");
        let source = flacenc::source::MemSource::from_samples(
            &entrelace,
            self.channels,
            BITS,
            self.sample_rate,
        );
        let flux = flacenc::encode_with_fixed_block_size(&config, source, config.block_size)
            .expect("encodage FLAC");
        let mut sink = flacenc::bitsink::ByteSink::new();
        flux.write(&mut sink).expect("sérialisation FLAC");
        fs::write(chemin, sink.as_slice()).expect("écriture du FLAC");
    }
}
