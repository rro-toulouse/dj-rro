//! Jugement des Notes (PRD M7a, #137, CA-5), traduit de `JudgeTests` (C#) et de la partie
//! jugement de `GameSessionTests` (PRD M13, ticket 2). Timelines et Engine Events écrits à la
//! main. Fenêtres par défaut : Perfect jusqu'à ±2 400 frames (50 ms), Good jusqu'à ±4 800 (100 ms).

use rro_core::{
    CrossfadeTarget, CrossfaderZone, EngineEvent, EngineEventKind, Lane, PlatterMotion,
    ScratchDirection, ZoneKind,
};
use rro_judge::{Judge, JudgeConfig, JudgeResult, JudgeResultKind, Note, NoteKind};

const T: i64 = 48_000; // une Note à 1 s

fn tap(lane: Lane, start: i64) -> Note {
    tenu(NoteKind::Tap(lane), start, start)
}

fn tenu(kind: NoteKind, start: i64, end: i64) -> Note {
    Note { kind, start, end }
}

fn scratch(lane: Lane, direction: ScratchDirection, start: i64) -> Note {
    tenu(NoteKind::Scratch { lane, direction }, start, start)
}

fn crossfade(target: CrossfadeTarget, start: i64) -> Note {
    tenu(NoteKind::Crossfade(target), start, start)
}

fn spike(target: CrossfadeTarget, start: i64) -> Note {
    tenu(NoteKind::Spike(target), start, start)
}

fn ev(kind: EngineEventKind, position: i64) -> EngineEvent {
    EngineEvent { kind, position }
}

fn down(lane: Lane, position: i64) -> EngineEvent {
    ev(EngineEventKind::ButtonDown(lane), position)
}

fn up(lane: Lane, position: i64) -> EngineEvent {
    ev(EngineEventKind::ButtonUp(lane), position)
}

fn motion(motion: PlatterMotion, position: i64) -> EngineEvent {
    ev(EngineEventKind::ScratchMotion(motion), position)
}

fn zone(zone: CrossfaderZone, position: i64) -> EngineEvent {
    ev(EngineEventKind::CrossfaderZone(zone), position)
}

fn scratch_zone(enter: bool, lane: Lane, position: i64) -> EngineEvent {
    let kind = ZoneKind::Scratch;
    ev(
        if enter {
            EngineEventKind::ZoneEnter { kind, lane }
        } else {
            EngineEventKind::ZoneExit { kind, lane }
        },
        position,
    )
}

/// Joue toute la partie d'un coup, jusqu'à `fin`, et rend les résultats.
fn jouer_jusqua(notes: Vec<Note>, events: &[EngineEvent], fin: i64) -> Vec<JudgeResult> {
    Judge::new(notes, JudgeConfig::default()).update(events, fin)
}

fn jouer(notes: Vec<Note>, events: &[EngineEvent]) -> Vec<JudgeResult> {
    jouer_jusqua(notes, events, 10 * T)
}

fn r(kind: JudgeResultKind, note: i64, position: i64, offset: i64) -> JudgeResult {
    JudgeResult {
        kind,
        note: usize::try_from(note).ok(),
        position,
        offset,
    }
}

use JudgeResultKind::{Good, HoldBroken, HoldComplete, Miss, Perfect, Stray};

#[test]
fn un_tap_est_perfect_good_ou_miss_selon_son_ecart() {
    let notes = vec![
        tap(Lane::Green, T),
        tap(Lane::Green, 2 * T),
        tap(Lane::Green, 3 * T),
    ];

    let resultats = jouer(
        notes,
        &[
            down(Lane::Green, T + 2_400),     // en limite de Perfect
            down(Lane::Green, 2 * T - 4_800), // en limite de Good, en avance
        ],
    );

    assert_eq!(
        resultats,
        vec![
            r(Perfect, 0, T + 2_400, 2_400),
            r(Good, 1, 2 * T - 4_800, -4_800),
            // La fenêtre de la troisième se ferme sans appui.
            r(Miss, 2, 3 * T + 4_800, 0),
        ]
    );
}

#[test]
fn un_appui_pile_a_la_fin_de_la_fenetre_est_encore_good() {
    let resultats = jouer(vec![tap(Lane::Blue, T)], &[down(Lane::Blue, T + 4_800)]);

    assert_eq!(resultats, vec![r(Good, 0, T + 4_800, 4_800)]);
}

#[test]
fn un_appui_juge_la_note_la_plus_proche_de_sa_lane() {
    // Deux taps Green à 60 ms d'écart, et un tap Blue au même instant que le second.
    let notes = vec![
        tap(Lane::Green, T),
        tap(Lane::Green, T + 2_880),
        tap(Lane::Blue, T + 2_880),
    ];

    let resultats = jouer(
        notes,
        &[
            down(Lane::Green, T + 2_000),
            up(Lane::Green, T + 2_100),
            down(Lane::Green, T + 2_200),
        ],
    );

    assert_eq!(
        resultats,
        vec![
            // 2 000 est plus près de la seconde (880) que de la première (2 000).
            r(Perfect, 1, T + 2_000, -880),
            r(Perfect, 0, T + 2_200, 2_200),
            r(Miss, 2, T + 2_880 + 4_800, 0),
        ]
    );
}

#[test]
fn un_appui_sans_note_est_un_appui_en_trop() {
    let resultats = jouer(
        vec![tap(Lane::Green, T)],
        &[
            down(Lane::Green, T - 4_801), // juste avant la fenêtre
            down(Lane::Red, T),           // pas de Note Red
        ],
    );

    assert_eq!(
        resultats,
        vec![
            r(Stray, -1, T - 4_801, 0),
            r(Stray, -1, T, 0),
            r(Miss, 0, T + 4_800, 0),
        ]
    );
}

#[test]
fn un_scratch_demande_le_bouton_de_sa_lane_tenu_et_le_bon_sens() {
    let notes = vec![
        scratch(Lane::Green, ScratchDirection::Up, T),
        scratch(Lane::Blue, ScratchDirection::Down, 2 * T),
        scratch(Lane::Blue, ScratchDirection::Any, 3 * T),
        scratch(Lane::Green, ScratchDirection::Down, 4 * T),
    ];

    let resultats = jouer(
        notes,
        &[
            // Le bouton Green, tenu avant la Note : pas d'appui en trop, la platine juge.
            down(Lane::Green, T - 3_000),
            motion(PlatterMotion::Up, T + 1_000),
            motion(PlatterMotion::Still, T + 2_000),
            up(Lane::Green, T + 3_000),
            // Mauvais sens, puis bon sens, bouton Blue tenu.
            down(Lane::Blue, 2 * T - 1_000),
            motion(PlatterMotion::Up, 2 * T - 500),
            motion(PlatterMotion::Down, 2 * T + 3_000),
            // `any` : n'importe quel sens.
            motion(PlatterMotion::Up, 3 * T),
            up(Lane::Blue, 3 * T + 100),
            // Sans le bouton Green : la platine ne juge pas la Note Green.
            motion(PlatterMotion::Down, 4 * T),
        ],
    );

    assert_eq!(
        resultats,
        vec![
            r(Perfect, 0, T + 1_000, 1_000),
            r(Good, 1, 2 * T + 3_000, 3_000),
            r(Perfect, 2, 3 * T, 0),
            r(Miss, 3, 4 * T + 4_800, 0),
        ]
    );
}

#[test]
fn un_crossfade_ou_un_spike_est_reussi_quand_la_zone_du_joueur_atteint_la_cible() {
    let notes = vec![
        crossfade(CrossfadeTarget::Blue, T),
        spike(CrossfadeTarget::Green, 2 * T),
        crossfade(CrossfadeTarget::Centre, 3 * T),
    ];

    let resultats = jouer(
        notes,
        &[
            zone(CrossfaderZone::Blue, T - 2_000),
            // La mauvaise cible ne juge rien ; la bonne arrive en retard, dans la fenêtre.
            zone(CrossfaderZone::Centre, 2 * T - 1_000),
            zone(CrossfaderZone::Green, 2 * T + 4_000),
            // Trop tard pour le crossfade au centre.
            zone(CrossfaderZone::Centre, 3 * T + 4_801),
        ],
    );

    assert_eq!(
        resultats,
        vec![
            r(Perfect, 0, T - 2_000, -2_000),
            r(Good, 1, 2 * T + 4_000, 4_000),
            r(Miss, 2, 3 * T + 4_800, 0),
        ]
    );
}

#[test]
fn un_crossfade_vers_la_zone_ou_est_deja_le_joueur_est_perfect() {
    // Au départ, le Crossfader du joueur est au centre.
    let notes = vec![
        crossfade(CrossfadeTarget::Centre, T),
        crossfade(CrossfadeTarget::Blue, 2 * T),
    ];

    let resultats = jouer_jusqua(notes, &[zone(CrossfaderZone::Blue, T + 10_000)], 2 * T + 1);

    assert_eq!(
        resultats,
        vec![r(Perfect, 0, T, 0), r(Perfect, 1, 2 * T, 0)]
    );
}

#[test]
fn un_tap_tenu_jusqu_a_sa_fin_est_complet_lache_avant_il_est_casse() {
    let notes = vec![
        tenu(NoteKind::Tap(Lane::Red), T, 2 * T),
        tenu(NoteKind::Tap(Lane::Red), 3 * T, 4 * T),
    ];

    let resultats = jouer(
        notes,
        &[
            down(Lane::Red, T + 100),
            up(Lane::Red, 2 * T), // lâché pile à la fin : complet
            down(Lane::Red, 3 * T),
            up(Lane::Red, 4 * T - 1), // une frame trop tôt
        ],
    );

    assert_eq!(
        resultats,
        vec![
            r(Perfect, 0, T + 100, 100),
            r(HoldComplete, 0, 2 * T, 0),
            r(Perfect, 1, 3 * T, 0),
            r(HoldBroken, 1, 4 * T - 1, 0),
        ]
    );
}

fn scratch_tenu(start: i64, end: i64) -> Note {
    tenu(
        NoteKind::Scratch {
            lane: Lane::Green,
            direction: ScratchDirection::Any,
        },
        start,
        end,
    )
}

#[test]
fn un_scratch_tenu_est_casse_quand_la_platine_s_arrete_ou_que_le_bouton_est_lache() {
    let notes = vec![
        scratch_tenu(T, 2 * T),
        scratch_tenu(3 * T, 4 * T),
        scratch_tenu(5 * T, 6 * T),
    ];

    let resultats = jouer_jusqua(
        notes,
        &[
            down(Lane::Green, T - 1_000),
            motion(PlatterMotion::Up, T),
            motion(PlatterMotion::Down, T + 10_000), // changer de sens n'arrête pas
            motion(PlatterMotion::Still, T + 20_000),
            motion(PlatterMotion::Up, 3 * T),
            up(Lane::Green, 3 * T + 20_000),
            down(Lane::Green, 5 * T - 1_000),
            motion(PlatterMotion::Down, 5 * T),
        ],
        7 * T,
    );

    assert_eq!(
        resultats,
        vec![
            r(Perfect, 0, T, 0),
            r(HoldBroken, 0, T + 20_000, 0),
            r(Perfect, 1, 3 * T, 0),
            r(HoldBroken, 1, 3 * T + 20_000, 0),
            r(Perfect, 2, 5 * T, 0),
            r(HoldComplete, 2, 6 * T, 0),
        ]
    );
}

#[test]
fn un_demi_tour_de_platine_ne_casse_pas_un_scratch_tenu() {
    // Au demi-tour, la platine passe par l'arrêt : le moteur publie Still pendant une dizaine
    // de ms (trace de la vraie platine Wii), puis le nouveau sens.
    let resultats = jouer_jusqua(
        vec![scratch_tenu(T, 2 * T)],
        &[
            down(Lane::Green, T - 1_000),
            motion(PlatterMotion::Up, T),
            motion(PlatterMotion::Still, T + 10_000),
            motion(PlatterMotion::Down, T + 10_500),
            motion(PlatterMotion::Still, T + 20_000),
            motion(PlatterMotion::Up, T + 21_000),
        ],
        3 * T,
    );

    assert_eq!(
        resultats,
        vec![r(Perfect, 0, T, 0), r(HoldComplete, 0, 2 * T, 0)]
    );
}

#[test]
fn un_arret_juste_avant_la_fin_d_un_scratch_tenu_le_casse() {
    // L'arrêt n'est confirmé qu'après le délai de grâce, qui dépasse la fin de la Note.
    let mut judge = Judge::new(vec![scratch_tenu(T, 2 * T)], JudgeConfig::default());

    // Une frame tombe sur la fin de la Note, pendant le délai de grâce.
    let mut resultats = judge.update(
        &[
            down(Lane::Green, T - 1_000),
            motion(PlatterMotion::Up, T),
            motion(PlatterMotion::Still, 2 * T - 1_000),
        ],
        2 * T,
    );
    resultats.extend(judge.update(&[], 3 * T));

    assert_eq!(
        resultats,
        vec![r(Perfect, 0, T, 0), r(HoldBroken, 0, 2 * T - 1_000, 0)]
    );
}

#[test]
fn une_note_tenue_manquee_ne_donne_ni_complet_ni_casse() {
    let resultats = jouer(vec![tenu(NoteKind::Tap(Lane::Blue), T, 2 * T)], &[]);

    assert_eq!(resultats, vec![r(Miss, 0, T + 4_800, 0)]);
}

#[test]
fn les_evenements_peuvent_arriver_en_plusieurs_fois() {
    let mut judge = Judge::new(
        vec![tap(Lane::Green, T), tap(Lane::Green, 2 * T)],
        JudgeConfig::default(),
    );

    let premier = judge.update(&[down(Lane::Green, T)], T + 128);
    let second = judge.update(&[], 2 * T + 4_801);

    assert_eq!(premier, vec![r(Perfect, 0, T, 0)]);
    assert_eq!(second, vec![r(Miss, 1, 2 * T + 4_800, 0)]);
}

#[test]
fn les_fenetres_se_reglent_dans_judge_config() {
    let config = JudgeConfig {
        perfect_window: 100,
        good_window: 200,
        ..JudgeConfig::default()
    };
    let mut judge = Judge::new(vec![tap(Lane::Green, T), tap(Lane::Green, 2 * T)], config);

    let resultats = judge.update(
        &[down(Lane::Green, T + 150), down(Lane::Green, 2 * T + 201)],
        3 * T,
    );

    assert_eq!(
        resultats,
        vec![
            r(Good, 0, T + 150, 150),
            r(Miss, 1, 2 * T + 200, 0),
            r(Stray, -1, 2 * T + 201, 0),
        ]
    );
}

#[test]
fn tenir_le_bouton_dans_une_zone_de_scratch_n_est_pas_un_appui_en_trop() {
    let resultats = jouer(
        vec![],
        &[
            scratch_zone(true, Lane::Blue, T),
            down(Lane::Blue, T + 100),
            down(Lane::Green, T + 200), // pas de Zone Green active
            scratch_zone(false, Lane::Blue, 2 * T),
            down(Lane::Blue, 2 * T + 100),
        ],
    );

    assert_eq!(
        resultats,
        vec![r(Stray, -1, T + 200, 0), r(Stray, -1, 2 * T + 100, 0)]
    );
}

#[test]
fn un_repere_freestyle_n_est_juge_par_aucun_geste_et_finit_manque() {
    // Comme en C# : aucun geste ne juge un repère freestyle, sa fenêtre se ferme en Miss.
    let notes = vec![tenu(
        NoteKind::FreestyleCue(CrossfadeTarget::Green),
        T,
        2 * T,
    )];

    let resultats = jouer(notes, &[zone(CrossfaderZone::Green, T)]);

    assert_eq!(resultats, vec![r(Miss, 0, T + 4_800, 0)]);
}

// GameSessionTests, partie jugement : un tick lit une frame du moteur et en juge les Engine
// Events à sa Song Position (l'orchestration va en Vitest, ticket 3).
#[test]
fn les_engine_events_d_une_frame_sont_juges_a_sa_song_position() {
    let mut judge = Judge::new(vec![tap(Lane::Red, T)], JudgeConfig::default());

    let resultats = judge.update(&[down(Lane::Red, T)], T);

    assert_eq!(resultats, vec![r(Perfect, 0, T, 0)]);
}
