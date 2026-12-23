//! Seam : l'API C de `rro-page`, en natif (PRD M13, ticket 3) : création depuis les octets d'un
//! Chart, Timeline en tableaux plats, décodage des Engine Events du moteur, tampons de taille fixe.

mod common;

use common::{Facade, EXPERT};
use rro_core::{
    CrossfaderZone, EffectKind, EngineEvent, EngineEventKind, Lane, PlatterMotion, ZoneKind,
};
use rro_page::*;

const MIX: f64 = 16.0 * 48_000.0;

fn chart(notes: &str, zones: &str, markers: &str) -> Vec<u8> {
    format!(r#"{{"format": 1, "markers": [{markers}], "notes": [{notes}], "zones": [{zones}]}}"#)
        .into_bytes()
}

fn tap(lane: &str, start_us: i64) -> String {
    format!(r#"{{"type": "tap", "lane": "{lane}", "start_us": {start_us}}}"#)
}

#[test]
fn un_chart_refuse_donne_une_erreur_lisible() {
    let mut facade = Facade::new();

    let erreur = facade
        .creer(br#"{"format": 2}"#, EXPERT, MIX)
        .expect_err("format inconnu");

    assert!(erreur.contains("format 2"), "{erreur}");
    let (code, params) = facade.code();
    assert_eq!(code, "ChartInvalide");
    assert_eq!(params["element"], serde_json::Value::Null);
    assert!(params["detail"]
        .as_str()
        .is_some_and(|d| d.contains("format 2")));
    assert!(facade.notes().is_empty());
}

#[test]
fn une_difficulte_inconnue_est_refusee() {
    let mut facade = Facade::new();

    let erreur = facade
        .creer(&chart("", "", ""), 6, MIX)
        .expect_err("Difficulté");

    assert_eq!(erreur, "unknown Difficulty: 6");
    assert_eq!(
        facade.code(),
        (
            "DifficulteInconnue".to_owned(),
            serde_json::json!({ "difficulte": 6 })
        )
    );
}

#[test]
fn un_chart_hors_utf8_ou_une_duree_invalide_sont_refuses_avec_leur_code() {
    let mut facade = Facade::new();
    facade.creer(&[0xFF], EXPERT, MIX).expect_err("UTF-8");
    assert_eq!(
        facade.code(),
        (
            "TexteNonUtf8".to_owned(),
            serde_json::json!({ "fichier": "chart" })
        )
    );
    facade
        .creer(&chart("", "", ""), EXPERT, -1.0)
        .expect_err("durée");
    assert_eq!(facade.code().0, "DureeInvalide");
}

#[test]
fn update_sans_judge_ne_juge_rien() {
    let mut facade = Facade::new();

    let sortie = facade.update(&[], 1e6);

    assert!(sortie.results.is_empty());
    assert_eq!(sortie.state.score, 0.0);
}

#[test]
fn les_notes_sont_celles_du_judge_dans_son_ordre() {
    let mut facade = Facade::new();
    let notes = [
        tap("red", 2_000_000),
        r#"{"type": "scratch", "lane": "blue", "direction": "down", "start_us": 3000000, "end_us": 3500000}"#.into(),
        r#"{"type": "spike", "target": "blue", "start_us": 4000000}"#.into(),
        r#"{"type": "freestyle", "target": "green", "start_us": 5000000}"#.into(),
        r#"{"type": "crossfade", "target": "centre", "start_us": 2000000}"#.into(),
    ]
    .join(", ");
    let zone = r#"{"type": "scratch", "lane": "blue", "start_us": 2500000, "end_us": 4000000}"#;
    facade
        .creer(&chart(&notes, zone, ""), EXPERT, MIX)
        .expect("création");

    let n = facade.notes();

    // À début égal, le crossfade passe devant (playable_notes).
    let attendu = [
        (NOTE_CROSSFADE, 0, 0, TARGET_CENTRE, 96_000.0, 96_000.0),
        (NOTE_TAP, LANE_RED, 0, 0, 96_000.0, 96_000.0),
        (
            NOTE_SCRATCH,
            LANE_BLUE,
            DIRECTION_DOWN,
            0,
            144_000.0,
            168_000.0,
        ),
        (NOTE_SPIKE, 0, 0, TARGET_BLUE, 192_000.0, 192_000.0),
        (NOTE_FREESTYLE, 0, 0, TARGET_GREEN, 240_000.0, 240_000.0),
    ];
    let vu: Vec<_> = n
        .iter()
        .map(|n| (n.kind, n.lane, n.direction, n.target, n.start, n.end))
        .collect();
    assert_eq!(vu, attendu);
}

#[test]
fn les_zones_portent_le_code_des_engine_events() {
    let mut facade = Facade::new();
    let zones = [
        r#"{"type": "scratch", "lane": "green", "start_us": 1000000, "end_us": 2000000}"#,
        r#"{"type": "fx", "effect": "delay", "lane": "blue", "start_us": 3000000, "end_us": 4000000}"#,
        r#"{"type": "sample", "sample": 7, "lane": "red", "start_us": 5000000, "end_us": 6000000}"#,
    ]
    .join(", ");
    facade
        .creer(&chart("", &zones, ""), EXPERT, MIX)
        .expect("création");

    let z = facade.zones();

    let attendu = [
        (ZoneKind::Scratch, Lane::Green, 48_000.0, 96_000.0),
        (
            ZoneKind::Effect {
                effect: EffectKind::Delay,
                all: false,
            },
            Lane::Blue,
            144_000.0,
            192_000.0,
        ),
        (ZoneKind::Sample(7), Lane::Red, 240_000.0, 288_000.0),
    ];
    assert_eq!(z.len(), attendu.len());
    for (zone, (kind, lane, start, end)) in z.iter().zip(attendu) {
        assert_eq!(zone.zone, rro_web::zone_arg(kind, lane));
        assert_eq!((zone.start, zone.end), (start, end));
    }
}

#[test]
fn les_markers_donnent_le_tempo_et_les_sections() {
    let mut facade = Facade::new();
    let markers = r#"{"type": "tempo", "start_us": 0, "beat_us": 500000},
        {"type": "section", "start_us": 0, "name": "A"},
        {"type": "section", "start_us": 8000000, "name": "B"}"#;
    facade
        .creer(&chart("", "", markers), EXPERT, MIX)
        .expect("création");

    let m: Vec<_> = facade
        .markers()
        .iter()
        .map(|m| (m.kind, m.index, m.start, m.beat_frames))
        .collect();

    assert_eq!(
        m,
        [
            (MARKER_TEMPO, 0, 0.0, 24_000.0),
            (MARKER_SECTION, 0, 0.0, 0.0),
            (MARKER_SECTION, 1, 384_000.0, 0.0),
        ]
    );
}

#[test]
fn un_appui_du_moteur_est_juge_et_compte() {
    let mut facade = Facade::new();
    facade
        .creer(&chart(&tap("green", 1_000_000), "", ""), EXPERT, MIX)
        .expect("création");
    let appui = EngineEvent {
        kind: EngineEventKind::ButtonDown(Lane::Green),
        position: 48_000,
    };

    let sortie = facade.update(&[appui.into()], 49_000.0);

    assert_eq!(sortie.results.len(), 1);
    let r = sortie.results[0];
    assert_eq!(
        (r.kind, r.note, r.position, r.offset),
        (RESULT_PERFECT, 0, 48_000.0, 0.0)
    );
    assert_eq!(sortie.state.score, 100.0);
    assert_eq!(sortie.state.streak, 1);
    assert_eq!(sortie.state.best_streak, 1);
    assert_eq!(sortie.state.multiplier, 1);
}

#[test]
fn les_resultats_au_dela_du_tampon_sont_comptes() {
    let mut facade = Facade::new();
    let taps: Vec<String> = (0..RESULT_CAPACITY as i64 + 10)
        .map(|i| tap("red", 1_000 + i * 10_000))
        .collect();
    facade
        .creer(&chart(&taps.join(", "), "", ""), EXPERT, MIX)
        .expect("création");

    let sortie = facade.update(&[], MIX);

    assert_eq!(sortie.results.len(), RESULT_CAPACITY);
    assert_eq!(sortie.state.results_dropped, 10);
    assert!(sortie.results.iter().all(|r| r.kind == RESULT_MISS));
}

#[test]
fn chaque_engine_event_du_moteur_est_decode() {
    let lanes = [Lane::Green, Lane::Blue, Lane::Red];
    let mut kinds = vec![
        EngineEventKind::Beat,
        EngineEventKind::SectionStart(3),
        EngineEventKind::MixEnded,
        EngineEventKind::RewindGesture,
        EngineEventKind::EuphoriaButton(true),
        EngineEventKind::EuphoriaButton(false),
        EngineEventKind::RewindDone(None),
        EngineEventKind::RewindDone(Some(2)),
        EngineEventKind::SampleTriggered(12),
        EngineEventKind::CrossfaderZone(CrossfaderZone::Green),
        EngineEventKind::CrossfaderZone(CrossfaderZone::Centre),
        EngineEventKind::CrossfaderZone(CrossfaderZone::Blue),
        EngineEventKind::ScratchMotion(PlatterMotion::Up),
        EngineEventKind::ScratchMotion(PlatterMotion::Down),
        EngineEventKind::ScratchMotion(PlatterMotion::Still),
    ];
    let zones = [
        ZoneKind::Scratch,
        ZoneKind::ForcedCentre,
        ZoneKind::Euphoria,
        ZoneKind::FreestyleCrossfade,
        ZoneKind::Sample(42),
        ZoneKind::Effect {
            effect: EffectKind::Filter,
            all: false,
        },
        ZoneKind::Effect {
            effect: EffectKind::BeatRoll,
            all: true,
        },
        ZoneKind::Effect {
            effect: EffectKind::Delay,
            all: false,
        },
    ];
    for lane in lanes {
        kinds.push(EngineEventKind::ButtonDown(lane));
        kinds.push(EngineEventKind::ButtonUp(lane));
        for kind in zones {
            kinds.push(EngineEventKind::ZoneEnter { kind, lane });
            kinds.push(EngineEventKind::ZoneExit { kind, lane });
        }
    }

    for kind in kinds {
        let event = EngineEvent {
            kind,
            position: -96_000,
        };
        let message: rro_web::EventMessage = event.into();
        let decode = decode_event(&EventMessage {
            kind: message.kind,
            arg: message.arg,
            position: message.position,
        });
        assert_eq!(decode, Some(event), "{kind:?}");
    }
}

#[test]
fn un_engine_event_inconnu_est_ignore() {
    let inconnu = EventMessage {
        kind: 99,
        arg: 0,
        position: 0.0,
    };

    assert_eq!(decode_event(&inconnu), None);
}

#[test]
fn l_etat_donne_les_temps_restants_de_l_euphoria() {
    let mut facade = Facade::new();
    facade
        .creer(&chart(&tap("green", 1_000_000), "", ""), EXPERT, MIX)
        .expect("création");
    let (kind, lane) = (ZoneKind::Euphoria, Lane::Red);
    let evenement = |kind, position| EngineEvent { kind, position }.into();
    let sortie = facade.update(
        &[
            evenement(EngineEventKind::ZoneEnter { kind, lane }, 100),
            evenement(EngineEventKind::ZoneExit { kind, lane }, 200),
            evenement(EngineEventKind::EuphoriaButton(true), 300),
        ],
        300.0,
    );
    assert_eq!(sortie.state.euphoria_active, 1);
    assert_eq!(sortie.state.euphoria_beats_left, 16);

    let sortie = facade.update(&[evenement(EngineEventKind::Beat, 400)], 400.0);
    assert_eq!(sortie.state.euphoria_beats_left, 15);
}

#[test]
fn l_etat_dit_si_l_euphoria_phrase_en_cours_est_ratee() {
    let mut facade = Facade::new();
    facade
        .creer(&chart(&tap("green", 1_000_000), "", ""), EXPERT, MIX)
        .expect("création");
    let phrase = |entree: bool, position| {
        let (kind, lane) = (ZoneKind::Euphoria, Lane::Red);
        EngineEvent {
            kind: if entree {
                EngineEventKind::ZoneEnter { kind, lane }
            } else {
                EngineEventKind::ZoneExit { kind, lane }
            },
            position,
        }
        .into()
    };
    assert_eq!(facade.update(&[], 0.0).state.euphoria_phrase, PHRASE_HORS);

    let sortie = facade.update(&[phrase(true, 40_000)], 40_000.0);
    assert_eq!(sortie.state.euphoria_phrase, PHRASE_EN_COURS);

    // La Note de 1 s est manquée : la phrase est ratée avant sa fin.
    let sortie = facade.update(&[], 60_000.0);
    assert_eq!(sortie.results[0].kind, RESULT_MISS);
    assert_eq!(sortie.state.euphoria_phrase, PHRASE_RATEE);

    let sortie = facade.update(&[phrase(false, 70_000)], 70_000.0);
    assert_eq!(sortie.state.euphoria_phrase, PHRASE_HORS);
}
