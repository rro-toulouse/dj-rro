//! Seam : `Timeline` et requête « la Lane L est-elle dans une Scratch Zone à la position p ? »
//! (PRD M4, #68). Une Zone couvre `[start, end)` en frames.

use rro_core::{Lane, Mix, Stem, Timeline, Zone, ZoneKind};

fn scratch(lane: Lane, start: i64, end: i64) -> Zone {
    Zone {
        kind: ZoneKind::Scratch,
        lane,
        start,
        end,
    }
}

#[test]
fn une_timeline_vide_n_a_aucune_scratch_zone() {
    let timeline = Timeline::default();
    assert!(timeline.zones().is_empty());
    for lane in [Lane::Green, Lane::Blue, Lane::Red] {
        assert!(!timeline.in_scratch_zone(lane, 0));
    }
}

#[test]
fn une_scratch_zone_couvre_son_debut_mais_pas_sa_fin() {
    let timeline = Timeline::new(vec![scratch(Lane::Green, 96_000, 288_000)]);
    assert!(!timeline.in_scratch_zone(Lane::Green, 95_999));
    assert!(timeline.in_scratch_zone(Lane::Green, 96_000));
    assert!(timeline.in_scratch_zone(Lane::Green, 287_999));
    assert!(!timeline.in_scratch_zone(Lane::Green, 288_000));
}

#[test]
fn une_scratch_zone_ne_concerne_que_sa_lane() {
    let timeline = Timeline::new(vec![
        scratch(Lane::Green, 96_000, 288_000),
        scratch(Lane::Blue, 384_000, 480_000),
    ]);
    assert!(!timeline.in_scratch_zone(Lane::Blue, 100_000));
    assert!(!timeline.in_scratch_zone(Lane::Green, 400_000));
    assert!(timeline.in_scratch_zone(Lane::Blue, 400_000));
    assert!(!timeline.in_scratch_zone(Lane::Red, 100_000));
}

#[test]
fn un_mix_porte_sa_timeline_vide_par_defaut() {
    let stem = || Stem::from_interleaved(vec![0.0; 8]);
    let mix = Mix::new(stem(), stem(), stem());
    assert_eq!(mix.timeline(), &Timeline::default());

    let timeline = Timeline::new(vec![scratch(Lane::Green, 1, 3)]);
    let mix = mix.with_timeline(timeline.clone());
    assert_eq!(mix.timeline(), &timeline);
}

// --- Markers, Notes et nouvelles Zones (PRD M5a, #84) --------------------------------------------

#[test]
fn les_markers_et_les_notes_sont_tries_par_position() {
    use rro_core::{CrossfadeNote, CrossfadeTarget, Section, TempoMarker};
    let timeline = Timeline::new(vec![])
        .with_tempo_markers(vec![
            TempoMarker {
                start: 96_000,
                beat_frames: 20_571.4,
            },
            TempoMarker {
                start: 0,
                beat_frames: 24_000.0,
            },
        ])
        .with_sections(vec![
            Section {
                start: 384_000,
                name: "Drop".into(),
            },
            Section {
                start: 0,
                name: "Intro".into(),
            },
        ])
        .with_crossfade_notes(vec![
            CrossfadeNote {
                start: 192_000,
                target: CrossfadeTarget::Blue,
            },
            CrossfadeNote {
                start: 96_000,
                target: CrossfadeTarget::Green,
            },
        ]);
    let starts = |v: Vec<i64>| v;
    assert_eq!(
        starts(timeline.tempo_markers().iter().map(|m| m.start).collect()),
        [0, 96_000]
    );
    assert_eq!(timeline.tempo_markers()[1].beat_frames, 20_571.4);
    assert_eq!(
        timeline
            .sections()
            .iter()
            .map(|s| s.name.as_str())
            .collect::<Vec<_>>(),
        ["Intro", "Drop"]
    );
    assert_eq!(
        timeline
            .crossfade_notes()
            .iter()
            .map(|n| n.target)
            .collect::<Vec<_>>(),
        [CrossfadeTarget::Green, CrossfadeTarget::Blue]
    );
}

#[test]
fn chaque_cible_de_crossfade_donne_sa_position() {
    use rro_core::CrossfadeTarget;
    assert_eq!(CrossfadeTarget::Green.position(), -1.0);
    assert_eq!(CrossfadeTarget::Centre.position(), 0.0);
    assert_eq!(CrossfadeTarget::Blue.position(), 1.0);
}

#[test]
fn une_timeline_m4_n_a_ni_marker_ni_note_et_les_nouvelles_zones_existent() {
    let timeline = Timeline::new(vec![
        scratch(Lane::Green, 0, 10),
        Zone {
            kind: ZoneKind::ForcedCentre,
            lane: Lane::Red,
            start: 10,
            end: 20,
        },
        Zone {
            kind: ZoneKind::Euphoria,
            lane: Lane::Red,
            start: 20,
            end: 30,
        },
    ]);
    assert!(timeline.tempo_markers().is_empty());
    assert!(timeline.sections().is_empty());
    assert!(timeline.crossfade_notes().is_empty());
    assert_eq!(timeline.zones().len(), 3);
    // Une Zone d'un autre type n'est pas une Scratch Zone.
    assert!(!timeline.in_scratch_zone(Lane::Red, 15));
}

// --- Beat Grid (PRD M5a, #85, CA-3) ----------------------------------------------------------------

fn grille(markers: &[(i64, f64)]) -> Timeline {
    use rro_core::TempoMarker;
    Timeline::new(vec![]).with_tempo_markers(
        markers
            .iter()
            .map(|&(start, beat_frames)| TempoMarker { start, beat_frames })
            .collect(),
    )
}

fn temps(timeline: &Timeline, debut: i64, fin: i64) -> Vec<i64> {
    timeline.beats_in(debut..fin).collect()
}

#[test]
fn un_marker_de_tempo_donne_un_temps_toutes_les_beat_frames() {
    let t = grille(&[(0, 24_000.0)]);
    assert_eq!(temps(&t, 0, 96_000), [0, 24_000, 48_000, 72_000]);
    // Bornes : le début est inclus, la fin exclue.
    assert_eq!(temps(&t, 24_000, 48_000), [24_000]);
    assert_eq!(temps(&t, 24_001, 48_000), Vec::<i64>::new());
}

#[test]
fn un_second_marker_change_la_distance_a_partir_de_sa_position() {
    let t = grille(&[(0, 24_000.0), (60_000, 12_000.0)]);
    assert_eq!(
        temps(&t, 0, 96_000),
        [0, 24_000, 48_000, 60_000, 72_000, 84_000]
    );
}

#[test]
fn avant_le_premier_marker_la_grille_se_prolonge_avec_la_meme_distance() {
    let t = grille(&[(24_000, 24_000.0)]);
    assert_eq!(
        temps(&t, -96_000, 1),
        [-96_000, -72_000, -48_000, -24_000, 0]
    );
}

#[test]
fn une_distance_fractionnaire_ne_derive_pas() {
    let t = grille(&[(0, 20_571.4)]);
    assert_eq!(temps(&t, 0, 41_144), [0, 20_571, 41_143]);
    // 1 000 temps plus loin, l'arrondi est fait sur la position exacte, sans cumul.
    assert_eq!(temps(&t, 20_571_390, 20_571_410), [20_571_400]);
}

#[test]
fn sans_marker_de_tempo_il_n_y_a_aucun_temps() {
    assert_eq!(
        temps(&Timeline::default(), -100_000, 100_000),
        Vec::<i64>::new()
    );
}

// --- Cible de crossfade du Chart (PRD M5a, #86, CA-5) ------------------------------------------

#[test]
fn la_cible_du_chart_suit_la_derniere_note_de_crossfade() {
    use rro_core::{CrossfadeNote, CrossfadeTarget};
    let t = Timeline::new(vec![]).with_crossfade_notes(vec![
        CrossfadeNote {
            start: 1_000,
            target: CrossfadeTarget::Green,
        },
        CrossfadeNote {
            start: 2_000,
            target: CrossfadeTarget::Blue,
        },
        CrossfadeNote {
            start: 3_000,
            target: CrossfadeTarget::Centre,
        },
    ]);
    // Centre avant la première Note.
    assert_eq!(t.crossfade_target_at(-500), 0.0);
    assert_eq!(t.crossfade_target_at(999), 0.0);
    // Une Note compte dès sa position.
    assert_eq!(t.crossfade_target_at(1_000), -1.0);
    assert_eq!(t.crossfade_target_at(1_999), -1.0);
    assert_eq!(t.crossfade_target_at(2_000), 1.0);
    assert_eq!(t.crossfade_target_at(10_000), 0.0);
    // Sans Note : le centre partout.
    assert_eq!(Timeline::default().crossfade_target_at(5_000), 0.0);
}

// --- Checkpoint du Rewind (PRD M5a, #88, CA-9) -------------------------------------------------

#[test]
fn le_rewind_revient_au_checkpoint_de_la_section_ou_de_la_precedente() {
    use rro_core::Section;
    const DEUX_S: i64 = 96_000;
    let section = |start, name: &str| Section {
        start,
        name: name.into(),
    };
    let t = Timeline::new(vec![])
        .with_sections(vec![section(48_000, "Intro"), section(384_000, "Drop")]);
    // Plus de 2 s après le Drop : retour au Drop (index 1).
    assert_eq!(t.rewind_checkpoint(500_000, DEUX_S), (384_000, Some(1)));
    // Moins de 2 s après le Drop : retour à l'Intro.
    assert_eq!(t.rewind_checkpoint(432_000, DEUX_S), (48_000, Some(0)));
    // Moins de 2 s après l'Intro, sans Section précédente : l'Intro.
    assert_eq!(t.rewind_checkpoint(60_000, DEUX_S), (48_000, Some(0)));
    // Avant la première Section : début du Mix.
    assert_eq!(t.rewind_checkpoint(10_000, DEUX_S), (0, None));
    // Sans Section : début du Mix.
    assert_eq!(
        Timeline::default().rewind_checkpoint(500_000, DEUX_S),
        (0, None)
    );
}
