//! Seam : sampler freestyle du Renderer (PRD M5b, #105, CA-7), par `channel`.
//!
//! Mix de test : Stems silencieux, Pré-roll nul, buffers de 128 frames. Beat Grid : un temps de
//! 24 000 frames à partir de 0, soit une double-croche (1/4 de temps) toutes les 6 000 frames.
//! Zone de sample Red (sample 1) de 12 000 à 36 000. Un appui envoyé avant le buffer `b` est
//! traité au début de ce buffer, à la Song Position `b × 128`.

use rro_core::{
    buttons, channel, channel_with_effects, Command, Controller, Effect, EffectBank, EffectContext,
    EffectKind, EffectSlot, EngineEventKind, Lane, Mix, Renderer, RendererConfig, SamplerConfig,
    Stem, TempoMarker, Timeline, TransportCommand, TurntableState, Zone, ZoneKind,
};

const FRAMES: usize = 60_000;

fn stereo(mono: &[f32]) -> Stem {
    Stem::from_interleaved(mono.iter().flat_map(|&s| [s, s]).collect())
}

/// Sample dont chaque frame a une valeur distincte : (k + 1) / 10 000.
fn rampe(frames: usize) -> Vec<f32> {
    (0..frames).map(|k| (k + 1) as f32 / 10_000.0).collect()
}

fn zone_sample(lane: Lane, start: i64, end: i64) -> Zone {
    Zone {
        kind: ZoneKind::Sample(1),
        lane,
        start,
        end,
    }
}

fn grille(timeline: Timeline) -> Timeline {
    timeline.with_tempo_markers(vec![TempoMarker {
        start: 0,
        beat_frames: 24_000.0,
    }])
}

fn timeline_red() -> Timeline {
    grille(Timeline::new(vec![zone_sample(Lane::Red, 12_000, 36_000)]))
}

fn config(quantize: bool) -> RendererConfig {
    RendererConfig {
        preroll_frames: 0,
        sampler: SamplerConfig {
            quantize,
            ..SamplerConfig::default()
        },
        ..RendererConfig::default()
    }
}

/// Moteur en lecture depuis 0, Stems silencieux, sample 1 = `sample`.
fn moteur(
    timeline: Timeline,
    sample: &[f32],
    config: RendererConfig,
    bank: Option<EffectBank>,
) -> (Controller, Renderer) {
    let (mut controller, renderer) = match bank {
        Some(bank) => channel_with_effects(config, bank),
        None => channel(config),
    };
    let silence = vec![0.0; FRAMES];
    let mix = Mix::new(stereo(&silence), stereo(&silence), stereo(&silence))
        .with_timeline(timeline)
        .with_samples(vec![(1, stereo(sample))]);
    controller.submit(mix).unwrap();
    controller.send(TransportCommand::Play).unwrap();
    (controller, renderer)
}

fn boutons(bits: u32) -> Command {
    Command::Input(TurntableState {
        buttons: bits,
        ..TurntableState::default()
    })
}

/// Rend `buffers` buffers ; avant le buffer `b`, envoie les commandes `actions(b)`. Renvoie le
/// canal gauche (indice = Song Position) et les `SampleTriggered` publiés.
fn jouer(
    controller: &mut Controller,
    renderer: &mut Renderer,
    buffers: usize,
    actions: impl Fn(usize) -> Vec<Command>,
) -> (Vec<f32>, Vec<(u8, i64)>) {
    let mut gauche = Vec::with_capacity(buffers * 128);
    let mut declenches = Vec::new();
    let mut out = [0.0; 256];
    for b in 0..buffers {
        for commande in actions(b) {
            controller.send(commande).unwrap();
        }
        renderer.render(&mut out);
        gauche.extend(out.iter().step_by(2));
        for e in controller.events() {
            if let EngineEventKind::SampleTriggered(n) = e.kind {
                declenches.push((n, e.position));
            }
        }
    }
    (gauche, declenches)
}

/// Gain du master bus : la sortie d'un Stem Red constant à 1.
fn headroom() -> f32 {
    let (mut controller, mut renderer) = channel(config(true));
    let (zero, un) = (vec![0.0; 1_024], vec![1.0; 1_024]);
    controller
        .submit(Mix::new(stereo(&zero), stereo(&zero), stereo(&un)))
        .unwrap();
    controller.send(TransportCommand::Play).unwrap();
    let mut out = [0.0; 256];
    renderer.render(&mut out);
    out[0]
}

fn proche(a: f32, b: f32) -> bool {
    (a - b).abs() < 1e-6
}

/// Première Song Position où la sortie n'est pas nulle.
fn depart(sortie: &[f32]) -> Option<usize> {
    sortie.iter().position(|&s| s != 0.0)
}

#[test]
fn le_sample_part_sur_la_double_croche_suivante() {
    let h = headroom();
    let sample = rampe(2_000);
    let (mut c, mut r) = moteur(timeline_red(), &sample, config(true), None);
    // Appui traité à 12 800 : la double-croche suivante est à 18 000.
    let (sortie, declenches) = jouer(&mut c, &mut r, 200, |b| match b {
        100 => vec![boutons(buttons::RED)],
        _ => vec![],
    });
    assert_eq!(depart(&sortie), Some(18_000));
    for (k, &s) in sample.iter().enumerate() {
        assert!(proche(sortie[18_000 + k], s * h), "frame {k}");
    }
    assert_eq!(sortie[20_000], 0.0, "le sample s'arrête à sa fin");
    assert_eq!(declenches, vec![(1, 18_000)]);
}

#[test]
fn un_appui_hors_de_la_zone_ne_declenche_rien() {
    let (mut c, mut r) = moteur(timeline_red(), &rampe(2_000), config(true), None);
    // Avant la Zone (6 400) et après (38 400) ; le bouton est relâché entre les deux.
    let (sortie, declenches) = jouer(&mut c, &mut r, 400, |b| match b {
        50 | 300 => vec![boutons(buttons::RED)],
        51 | 301 => vec![boutons(0)],
        _ => vec![],
    });
    assert_eq!(depart(&sortie), None);
    assert!(declenches.is_empty());
}

#[test]
fn un_autre_bouton_ne_declenche_rien() {
    let (mut c, mut r) = moteur(timeline_red(), &rampe(2_000), config(true), None);
    let (sortie, declenches) = jouer(&mut c, &mut r, 200, |b| match b {
        100 => vec![boutons(buttons::GREEN | buttons::BLUE | buttons::EUPHORIA)],
        _ => vec![],
    });
    assert_eq!(depart(&sortie), None);
    assert!(declenches.is_empty());
}

#[test]
fn sans_grille_ou_sans_quantification_le_sample_part_au_buffer_de_l_appui() {
    let sans_grille = Timeline::new(vec![zone_sample(Lane::Red, 12_000, 36_000)]);
    for (timeline, quantize) in [(sans_grille, true), (timeline_red(), false)] {
        let (mut c, mut r) = moteur(timeline, &rampe(2_000), config(quantize), None);
        let (sortie, declenches) = jouer(&mut c, &mut r, 200, |b| match b {
            100 => vec![boutons(buttons::RED)],
            _ => vec![],
        });
        assert_eq!(depart(&sortie), Some(12_800), "quantize {quantize}");
        assert_eq!(declenches, vec![(1, 12_800)]);
    }
}

#[test]
fn un_bouton_tenu_ne_relance_pas_et_le_relachement_ne_coupe_pas() {
    let h = headroom();
    let sample = rampe(12_000);
    let (mut c, mut r) = moteur(timeline_red(), &sample, config(true), None);
    // Bouton tenu de 12 800 à 25 600 (états répétés), relâché pendant que le sample joue.
    let (sortie, declenches) = jouer(&mut c, &mut r, 300, |b| match b {
        100..=199 => vec![boutons(buttons::RED)],
        200 => vec![boutons(0)],
        _ => vec![],
    });
    assert_eq!(declenches, vec![(1, 18_000)]);
    for (k, &s) in sample.iter().enumerate() {
        assert!(proche(sortie[18_000 + k], s * h), "frame {k}");
    }
    assert_eq!(sortie[30_000], 0.0);
}

#[test]
fn un_nouvel_appui_relance_le_sample_avec_un_fondu() {
    let h = headroom();
    let sample = vec![0.5; 20_000];
    let (mut c, mut r) = moteur(timeline_red(), &sample, config(true), None);
    // Premier départ à 18 000 ; second appui traité à 20 480, départ à 24 000.
    let (sortie, declenches) = jouer(&mut c, &mut r, 400, |b| match b {
        100 | 160 => vec![boutons(buttons::RED)],
        101 | 161 => vec![boutons(0)],
        _ => vec![],
    });
    assert_eq!(declenches, vec![(1, 18_000), (1, 24_000)]);
    // L'ancienne voix s'efface linéairement en 5 ms (240 frames), la nouvelle part du début.
    for j in 0..240 {
        let attendu = (0.5 + 0.5 * (240 - j) as f32 / 240.0) * h;
        assert!(
            proche(sortie[24_000 + j], attendu),
            "frame {j} : {} au lieu de {attendu}",
            sortie[24_000 + j]
        );
    }
    assert!(proche(sortie[24_240], 0.5 * h));
    // Une seule voix : la nouvelle s'arrête 20 000 frames après son départ.
    assert!(proche(sortie[43_999], 0.5 * h));
    assert_eq!(sortie[44_000], 0.0);
}

#[test]
fn un_seek_coupe_la_voix() {
    let (mut c, mut r) = moteur(timeline_red(), &vec![0.5; 20_000], config(true), None);
    let (sortie, _) = jouer(&mut c, &mut r, 300, |b| match b {
        100 => vec![boutons(buttons::RED)],
        // Pendant le sample, saut en arrière dans la Zone (Stems silencieux).
        180 => vec![Command::Transport(TransportCommand::Seek(14_000))],
        _ => vec![],
    });
    assert_eq!(depart(&sortie), Some(18_000));
    // Après le saut, à la Song Position 14 000, plus rien.
    let apres = &sortie[180 * 128..];
    assert!(apres.iter().all(|&s| s == 0.0));
}

/// Faux effet : coupe le son.
struct Muet;

impl Effect for Muet {
    fn process(&mut self, _frame: [f32; 2], _ctx: &EffectContext) -> [f32; 2] {
        [0.0, 0.0]
    }
    fn reset(&mut self) {}
}

#[test]
fn la_voix_passe_par_l_effet_et_le_crossfader_de_sa_lane() {
    let green = || {
        grille(Timeline::new(vec![zone_sample(
            Lane::Green,
            12_000,
            36_000,
        )]))
    };
    let appui = |crossfader: f32| {
        move |b: usize| match b {
            0 | 100 => vec![Command::Input(TurntableState {
                buttons: if b == 100 { buttons::GREEN } else { 0 },
                crossfader,
                ..TurntableState::default()
            })],
            _ => vec![],
        }
    };
    let sample = vec![0.5; 2_000];
    // Témoin : Crossfader à fond côté Green, sans effet, la voix s'entend.
    let (mut c, mut r) = moteur(green(), &sample, config(true), None);
    let (sortie, _) = jouer(&mut c, &mut r, 200, appui(-1.0));
    assert_eq!(depart(&sortie), Some(18_000));
    // Crossfader à fond côté Blue : le Green est coupé, la voix aussi.
    let (mut c, mut r) = moteur(green(), &sample, config(true), None);
    let (sortie, declenches) = jouer(&mut c, &mut r, 200, appui(1.0));
    // Le lissage du Crossfader est exponentiel : le gain tend vers 0 sans l'atteindre.
    assert!(sortie.iter().all(|s| s.abs() < 1e-6));
    assert_eq!(declenches, vec![(1, 18_000)]);
    // Effet de la Lane Green qui coupe le son : la voix aussi.
    let mut bank = EffectBank::new();
    bank.set(EffectSlot::Green, EffectKind::Filter, Box::new(Muet));
    let timeline = grille(Timeline::new(vec![
        zone_sample(Lane::Green, 12_000, 36_000),
        Zone {
            kind: ZoneKind::Effect {
                effect: EffectKind::Filter,
                all: false,
            },
            lane: Lane::Green,
            start: 0,
            end: 48_000,
        },
    ]));
    let (mut c, mut r) = moteur(timeline, &sample, config(true), Some(bank));
    let (sortie, _) = jouer(&mut c, &mut r, 200, appui(-1.0));
    assert_eq!(depart(&sortie), None);
}
