//! Seam : `NativeMixSource::load` avec une Difficulté, sur des Mixes commités (PRD M4, CA-1, CA-2).
//!
//! `invalides/charts` est un Mix de 1 s dont chaque Difficulté porte un Chart invalide différent.

use std::path::PathBuf;

use rro_adapters::{NativeMixSource, SymphoniaDecoder};
use rro_core::ports::{LoadError, MixSource};
use rro_core::{Difficulty, Lane, Timeline, Zone, ZoneKind};

fn mixes() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../tests/golden/mixes")
}

fn charger(nom: &str, difficulte: Option<Difficulty>) -> Result<rro_core::Mix, LoadError> {
    NativeMixSource::new(SymphoniaDecoder).load(&mixes().join(nom), difficulte)
}

fn message_de_refus(nom: &str, difficulte: Difficulty) -> String {
    match charger(nom, Some(difficulte)) {
        Err(LoadError::InvalidMix(erreur)) => erreur.to_string(),
        Err(autre) => panic!("{difficulte:?} : attendu InvalidMix, obtenu {autre:?}"),
        Ok(_) => panic!("{difficulte:?} : chargé alors que le Chart est invalide"),
    }
}

fn assert_contient(message: &str, attendus: &[&str]) {
    for attendu in attendus {
        assert!(
            message.contains(attendu),
            "« {attendu} » absent du message : {message}"
        );
    }
}

fn scratch(lane: Lane, start: i64, end: i64) -> Zone {
    Zone {
        kind: ZoneKind::Scratch,
        lane,
        start,
        end,
    }
}

#[test]
fn le_chart_expert_du_mix_scratch_donne_ses_zones_en_frames() {
    let mix = charger("scratch", Some(Difficulty::Expert)).expect("Mix scratch");
    // Green de 2 s à 6 s, Blue de 8 s à 10 s, à 48 kHz.
    assert_eq!(
        mix.timeline(),
        &Timeline::new(vec![
            scratch(Lane::Green, 96_000, 288_000),
            scratch(Lane::Blue, 384_000, 480_000),
        ])
    );
}

#[test]
fn sans_difficulte_la_timeline_est_vide() {
    let mix = charger("scratch", None).expect("Mix scratch");
    assert_eq!(mix.timeline(), &Timeline::default());
}

#[test]
fn une_difficulte_sans_chart_est_refusee_en_nommant_le_fichier() {
    match charger("sinus-3-lanes", Some(Difficulty::Hard)) {
        Err(LoadError::InvalidMix(message)) => {
            assert_contient(&message.to_string(), &["chart_hard.json", "manquant"])
        }
        autre => panic!("attendu InvalidMix, obtenu {autre:?}"),
    }
}

#[test]
fn une_zone_inversee_est_refusee() {
    assert_contient(
        &message_de_refus("invalides/charts", Difficulty::Beginner),
        &["chart_beginner.json", "zone 0", "start_us", "end_us"],
    );
}

#[test]
fn une_zone_qui_depasse_la_duree_du_mix_est_refusee() {
    assert_contient(
        &message_de_refus("invalides/charts", Difficulty::Easy),
        &["chart_easy.json", "zone 1", "durée du Mix"],
    );
}

#[test]
fn un_type_de_zone_inconnu_est_refuse() {
    assert_contient(
        &message_de_refus("invalides/charts", Difficulty::Medium),
        &["chart_medium.json", "zone 0", "spike"],
    );
}

#[test]
fn une_scratch_zone_red_est_refusee() {
    assert_contient(
        &message_de_refus("invalides/charts", Difficulty::Hard),
        &["chart_hard.json", "zone 0", "red"],
    );
}

#[test]
fn deux_scratch_zones_qui_se_chevauchent_sur_une_lane_sont_refusees() {
    assert_contient(
        &message_de_refus("invalides/charts", Difficulty::Expert),
        &["chart_expert.json", "zone 2", "chevauche", "zone 0"],
    );
}

#[test]
fn dans_la_zone_blue_du_mix_scratch_le_bouton_blue_fait_scratcher_le_deck_blue() {
    use rro_core::{buttons, DeckMode, Renderer, RendererConfig, TransportCommand, TurntableState};
    let mix = charger("scratch", Some(Difficulty::Expert)).expect("Mix scratch");
    let mut renderer = Renderer::new(RendererConfig::default());
    renderer.load(mix);
    // 9 s : dans la Scratch Zone Blue (8 s à 10 s).
    renderer.apply(TransportCommand::Seek(9 * 48_000));
    renderer.apply(TransportCommand::Play);
    renderer.apply(TurntableState {
        buttons: buttons::BLUE,
        platter_speed: 0.3,
        ..TurntableState::default()
    });
    let mut out = vec![0.0; 256];
    renderer.render(&mut out);
    let snap = renderer.snapshot();
    assert_eq!(snap.blue_deck.mode, DeckMode::Scratch);
    assert_eq!(snap.green_deck.mode, DeckMode::Play);
}

#[test]
fn le_chart_expert_du_mix_chart_donne_markers_notes_et_zones_en_frames() {
    use rro_core::{CrossfadeNote, CrossfadeTarget, Section, TempoMarker};
    let mix = charger("chart", Some(Difficulty::Expert)).expect("Mix chart");
    assert_eq!(mix.frames(), 16 * 48_000);
    let t = mix.timeline();
    // 120 BPM : un temps toutes les 24 000 frames.
    assert_eq!(
        t.tempo_markers(),
        [TempoMarker {
            start: 0,
            beat_frames: 24_000.0
        }]
    );
    assert_eq!(
        t.sections(),
        [
            Section {
                start: 0,
                name: "Intro".into()
            },
            Section {
                start: 384_000,
                name: "Drop".into()
            },
        ]
    );
    let note = |start, target| CrossfadeNote { start, target };
    assert_eq!(
        t.crossfade_notes(),
        [
            note(96_000, CrossfadeTarget::Green),
            note(192_000, CrossfadeTarget::Blue),
            note(288_000, CrossfadeTarget::Centre),
            note(480_000, CrossfadeTarget::Blue),
        ]
    );
    let zone = |kind, start, end| Zone {
        kind,
        lane: Lane::Red,
        start,
        end,
    };
    assert_eq!(
        t.zones(),
        [
            zone(ZoneKind::ForcedCentre, 528_000, 576_000),
            zone(ZoneKind::Euphoria, 576_000, 672_000),
        ]
    );
}

#[test]
fn le_chart_expert_du_mix_fx_donne_ses_zones_et_ses_samples() {
    use rro_core::{EffectKind, TempoMarker};
    let mix = charger("fx", Some(Difficulty::Expert)).expect("Mix fx");
    assert_eq!(mix.frames(), 12 * 48_000);
    let t = mix.timeline();
    assert_eq!(
        t.tempo_markers(),
        [TempoMarker {
            start: 0,
            beat_frames: 24_000.0
        }]
    );
    let fx = |effect, all, lane, start, end| Zone {
        kind: ZoneKind::Effect { effect, all },
        lane,
        start,
        end,
    };
    assert_eq!(
        t.zones(),
        [
            fx(EffectKind::Filter, false, Lane::Green, 48_000, 192_000),
            fx(EffectKind::BeatRoll, false, Lane::Blue, 240_000, 336_000),
            fx(EffectKind::Delay, false, Lane::Red, 384_000, 480_000),
            fx(EffectKind::Filter, true, Lane::Red, 504_000, 552_000),
            Zone {
                kind: ZoneKind::Sample(1),
                lane: Lane::Red,
                start: 96_000,
                end: 144_000,
            },
        ]
    );
    // Seul le sample visé par une Zone est chargé : 01, une salve de 200 ms.
    assert_eq!(mix.sample(1).map(|s| s.frames()), Some(9_600));
    assert!(mix.sample(2).is_none());
}

#[test]
fn un_sample_vise_mais_absent_est_refuse_en_nommant_le_fichier() {
    assert_contient(
        &message_de_refus("invalides/samples", Difficulty::Expert),
        &["samples/05.wav", "manquant"],
    );
}

#[test]
fn un_sample_mono_est_refuse() {
    assert_contient(
        &message_de_refus("invalides/samples", Difficulty::Hard),
        &["samples/01.wav", "stéréo"],
    );
}

#[test]
fn sans_difficulte_aucun_sample_n_est_charge() {
    let mix = charger("fx", None).expect("Mix fx");
    assert!(mix.sample(1).is_none());
}
