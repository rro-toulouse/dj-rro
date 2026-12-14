//! Notes jouables d'un Chart, traduit de `PlayableNotesTests` (C#, PRD M13, ticket 2) : dans une
//! Zone de centre forcé, le moteur tient le Crossfader au centre (engine.md §3.2), donc les crossfades
//! et spikes qui s'y trouvent ne sont ni affichés ni jugés.

use rro_core::{
    CrossfadeNote, CrossfadeTarget, EngineEvent, EngineEventKind, Lane, PlayNote, PlayNoteKind,
    ScratchDirection, Timeline, Zone, ZoneKind,
};
use rro_judge::{playable_notes, Judge, JudgeConfig, JudgeResult, JudgeResultKind, Note, NoteKind};

const T: i64 = 48_000;

fn crossfade(target: CrossfadeTarget, start: i64) -> CrossfadeNote {
    CrossfadeNote { start, target }
}

fn play(kind: PlayNoteKind, start: i64) -> PlayNote {
    PlayNote {
        kind,
        start,
        end: None,
    }
}

fn zone(kind: ZoneKind, start: i64, end: i64) -> Zone {
    Zone {
        kind,
        lane: Lane::Red,
        start,
        end,
    }
}

fn note(kind: NoteKind, start: i64) -> Note {
    Note {
        kind,
        start,
        end: start,
    }
}

#[test]
fn les_crossfades_d_une_zone_de_centre_force_ne_sont_pas_jouables() {
    let timeline = Timeline::new(vec![
        zone(ZoneKind::ForcedCentre, T, 3 * T),
        zone(ZoneKind::Euphoria, 4 * T, 5 * T),
    ])
    .with_crossfade_notes(vec![
        crossfade(CrossfadeTarget::Green, T - 1), // avant la Zone
        crossfade(CrossfadeTarget::Green, T),     // début de la Zone : inclus
        crossfade(CrossfadeTarget::Blue, 3 * T),  // fin de la Zone : exclue
        crossfade(CrossfadeTarget::Green, 4 * T), // Zone d'un autre type
    ])
    .with_play_notes(vec![
        play(PlayNoteKind::Tap(Lane::Red), T),
        play(PlayNoteKind::Spike(CrossfadeTarget::Blue), 2 * T),
    ]);

    assert_eq!(
        playable_notes(&timeline),
        vec![
            note(NoteKind::Crossfade(CrossfadeTarget::Green), T - 1),
            note(NoteKind::Tap(Lane::Red), T),
            note(NoteKind::Crossfade(CrossfadeTarget::Blue), 3 * T),
            note(NoteKind::Crossfade(CrossfadeTarget::Green), 4 * T),
        ]
    );
}

#[test]
fn les_notes_sont_triees_par_debut_les_crossfades_d_abord_a_debut_egal() {
    // L'ordre des index du highway et des golden.
    let scratch = PlayNoteKind::Scratch {
        lane: Lane::Green,
        direction: ScratchDirection::Up,
    };
    let timeline = Timeline::new(vec![])
        .with_crossfade_notes(vec![
            crossfade(CrossfadeTarget::Blue, 2 * T),
            crossfade(CrossfadeTarget::Green, T),
        ])
        .with_play_notes(vec![
            PlayNote {
                kind: PlayNoteKind::Tap(Lane::Red),
                start: T,
                end: Some(2 * T),
            },
            play(scratch, T / 2),
            play(PlayNoteKind::FreestyleCue(CrossfadeTarget::Blue), 2 * T),
        ]);

    assert_eq!(
        playable_notes(&timeline),
        vec![
            note(
                NoteKind::Scratch {
                    lane: Lane::Green,
                    direction: ScratchDirection::Up
                },
                T / 2
            ),
            note(NoteKind::Crossfade(CrossfadeTarget::Green), T),
            Note {
                kind: NoteKind::Tap(Lane::Red),
                start: T,
                end: 2 * T,
            },
            note(NoteKind::Crossfade(CrossfadeTarget::Blue), 2 * T),
            note(NoteKind::FreestyleCue(CrossfadeTarget::Blue), 2 * T),
        ]
    );
}

#[test]
fn le_judge_des_notes_jouables_juge_leurs_index() {
    // Le crossfade en centre forcé est retiré : le tap devient la Note 0.
    let timeline = Timeline::new(vec![zone(ZoneKind::ForcedCentre, T, 2 * T)])
        .with_crossfade_notes(vec![crossfade(CrossfadeTarget::Green, T)])
        .with_play_notes(vec![play(PlayNoteKind::Tap(Lane::Red), T)]);
    let mut judge = Judge::new(playable_notes(&timeline), JudgeConfig::default());

    let resultats = judge.update(
        &[EngineEvent {
            kind: EngineEventKind::ButtonDown(Lane::Red),
            position: T,
        }],
        3 * T,
    );

    assert_eq!(
        resultats,
        vec![JudgeResult {
            kind: JudgeResultKind::Perfect,
            note: Some(0),
            position: T,
            offset: 0,
        }]
    );
}

#[test]
fn seuls_les_crossfades_et_les_spikes_sont_des_notes_de_crossfader() {
    let kinds = [
        NoteKind::Crossfade(CrossfadeTarget::Green),
        NoteKind::Tap(Lane::Red),
        NoteKind::Scratch {
            lane: Lane::Blue,
            direction: ScratchDirection::Any,
        },
        NoteKind::Spike(CrossfadeTarget::Blue),
        NoteKind::FreestyleCue(CrossfadeTarget::Green),
    ];

    assert_eq!(
        kinds.map(NoteKind::is_crossfader),
        [true, false, false, true, false]
    );
}
