//! Score, multiplicateur, série, Euphoria et Rewind (PRD M7a, #138, CA-6), traduit de
//! `ScoreTests` (C#, PRD M13, ticket 2).

use rro_core::{CrossfadeTarget, Difficulty, EngineEvent, EngineEventKind, Lane, ZoneKind};
use rro_judge::{
    EuphoriaPhrase, Judge, JudgeCommand, JudgeConfig, JudgeResult, JudgeResultKind, Note, NoteKind,
};

const T: i64 = 48_000;

fn tap(lane: Lane, start: i64) -> Note {
    tenu(lane, start, start)
}

fn tenu(lane: Lane, start: i64, end: i64) -> Note {
    Note {
        kind: NoteKind::Tap(lane),
        start,
        end,
    }
}

fn crossfade(target: CrossfadeTarget, start: i64) -> Note {
    Note {
        kind: NoteKind::Crossfade(target),
        start,
        end: start,
    }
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

fn beat(position: i64) -> EngineEvent {
    ev(EngineEventKind::Beat, position)
}

/// `n` taps Green, un par seconde à partir de 1 s.
fn taps(n: i64) -> Vec<Note> {
    (1..=n).map(|i| tap(Lane::Green, i * T)).collect()
}

/// Un appui Perfect sur chacune des `n` Notes de `taps` à partir de la `from`-ième.
fn frapper(from: i64, n: i64) -> Vec<EngineEvent> {
    (from..from + n).map(|i| down(Lane::Green, i * T)).collect()
}

fn phrase(enter: bool, position: i64) -> EngineEvent {
    let (kind, lane) = (ZoneKind::Euphoria, Lane::Red);
    ev(
        if enter {
            EngineEventKind::ZoneEnter { kind, lane }
        } else {
            EngineEventKind::ZoneExit { kind, lane }
        },
        position,
    )
}

fn bouton_euphoria(pressed: bool, position: i64) -> EngineEvent {
    ev(EngineEventKind::EuphoriaButton(pressed), position)
}

fn geste(position: i64) -> EngineEvent {
    ev(EngineEventKind::RewindGesture, position)
}

fn rewind_fait(checkpoint: i64) -> EngineEvent {
    ev(EngineEventKind::RewindDone(Some(0)), checkpoint)
}

fn concat(a: &[EngineEvent], b: &[EngineEvent]) -> Vec<EngineEvent> {
    a.iter().chain(b).copied().collect()
}

fn judge(notes: Vec<Note>) -> Judge {
    Judge::new(notes, JudgeConfig::default())
}

fn judge_beginner(notes: i64) -> Judge {
    Judge::new(
        taps(notes),
        JudgeConfig::for_difficulty(Difficulty::Beginner),
    )
}

fn etat(judge: &Judge) -> (u32, u32, i64) {
    (judge.streak(), judge.multiplier(), judge.score())
}

#[test]
fn le_score_multiplie_les_points_de_base_par_un_multiplicateur_qui_monte_toutes_les_8_notes() {
    let mut judge = judge(taps(26));

    judge.update(&frapper(1, 7), 7 * T);
    assert_eq!(etat(&judge), (7, 1, 700));

    // La 8e Note atteint le palier : elle compte déjà double.
    judge.update(&frapper(8, 1), 8 * T);
    assert_eq!(etat(&judge), (8, 2, 900));

    judge.update(&frapper(9, 16), 24 * T);
    // Notes 9 à 15 ×2, 16 à 23 ×3, 24 ×4.
    assert_eq!(etat(&judge), (24, 4, 900 + 7 * 200 + 8 * 300 + 400));

    // ×4 au plus.
    judge.update(&frapper(25, 1), 25 * T);
    assert_eq!(judge.multiplier(), 4);
}

#[test]
fn un_good_rapporte_50_et_un_miss_remet_la_serie_et_le_multiplicateur_a_zero() {
    let mut judge = judge(taps(10));
    judge.update(&frapper(1, 8), 8 * T);
    assert_eq!(judge.multiplier(), 2);

    // Note 9 manquée, note 10 en Good.
    judge.update(&[down(Lane::Green, 10 * T + 4_000)], 11 * T);

    assert_eq!(etat(&judge), (1, 1, 900 + 50));
}

#[test]
fn une_note_tenue_rapporte_des_points_a_chaque_temps_tenu() {
    let mut judge = judge(vec![
        tenu(Lane::Red, T, 2 * T),
        tenu(Lane::Red, 3 * T, 4 * T),
    ]);

    judge.update(
        &[
            beat(T - 12_000), // avant la Note : rien
            down(Lane::Red, T),
            beat(T + 12_000),
            beat(T + 24_000),
            beat(T + 36_000),
            beat(2 * T), // la fin de la Note : elle est déjà complète
            up(Lane::Red, 2 * T + 100),
            down(Lane::Red, 3 * T),
            beat(3 * T + 12_000),
            up(Lane::Red, 3 * T + 20_000), // cassée : les temps suivants ne comptent pas
            beat(3 * T + 24_000),
        ],
        5 * T,
    );

    assert_eq!(judge.score(), 100 + 3 * 25 + 100 + 25);
    // Une Note tenue cassée a été réussie : la série continue.
    assert_eq!(judge.streak(), 2);
}

#[test]
fn les_points_tenus_suivent_le_multiplicateur() {
    let mut notes = taps(8);
    notes.push(tenu(Lane::Red, 9 * T, 10 * T));
    let mut judge = judge(notes);
    judge.update(&frapper(1, 7), 8 * T);

    judge.update(
        &[
            down(Lane::Green, 8 * T),
            down(Lane::Red, 9 * T),
            beat(9 * T + 1),
        ],
        9 * T + 2,
    );

    // Série de 9 : ×2 pour la 8e, la 9e et son temps tenu.
    assert_eq!(judge.score(), 700 + 200 + 200 + 50);
}

#[test]
fn une_phrase_d_euphoria_jouee_sans_miss_ajoute_un_segment_jusqu_a_3() {
    let mut judge = judge(taps(10));

    // Phrase 1 (Notes 1 et 2) jouée ; phrase 2 (Note 3) manquée ; phrases 3 à 5 sans Note.
    judge.update(
        &[
            phrase(true, T - 100),
            down(Lane::Green, T),
            down(Lane::Green, 2 * T),
            phrase(false, 2 * T + 100),
            phrase(true, 3 * T - 100),
            phrase(false, 3 * T + 10_000),
        ],
        3 * T + 10_000,
    );
    assert_eq!(judge.euphoria_segments(), 1);

    for i in 0..3 {
        judge.update(
            &[
                phrase(true, (5 + i) * T + 100),
                phrase(false, (5 + i) * T + 200),
            ],
            (5 + i) * T + 200,
        );
    }
    assert_eq!(judge.euphoria_segments(), 3);
}

#[test]
fn le_bouton_active_l_euphoria_pour_16_temps_par_segment_et_la_coupe_ensuite() {
    let mut judge = judge(vec![]);
    // Sans segment, le bouton ne fait rien.
    judge.update(&[bouton_euphoria(true, 10), bouton_euphoria(false, 20)], 20);
    assert!(judge.take_commands().is_empty());
    judge.update(
        &[
            phrase(true, 30),
            phrase(false, 100),
            phrase(true, 200),
            phrase(false, 300),
        ],
        300,
    );
    assert_eq!(judge.euphoria_segments(), 2);

    // Relâché, le bouton ne fait rien ; appuyé, il active l'Euphoria.
    judge.update(&[bouton_euphoria(false, 400)], 400);
    assert!(judge.take_commands().is_empty());
    assert!(!judge.euphoria_active());
    judge.update(&[bouton_euphoria(true, 600)], 600);
    assert_eq!(judge.take_commands(), vec![JudgeCommand::SetEuphoria(true)]);
    assert!(judge.euphoria_active());
    assert_eq!(judge.euphoria_segments(), 0);
    assert_eq!(judge.euphoria_beats_left(), 32);

    // Une Phrase jouée pendant l'Euphoria ajoute un segment, mais un nouvel appui ne relance ni
    // ne prolonge l'Euphoria en cours.
    judge.update(
        &[
            phrase(true, 700),
            phrase(false, 800),
            bouton_euphoria(true, 900),
        ],
        900,
    );
    assert!(judge.take_commands().is_empty());
    assert_eq!(judge.euphoria_segments(), 1);
    assert_eq!(judge.euphoria_beats_left(), 32);

    // 2 segments : 32 temps. Le 31e ne coupe pas encore.
    let temps: Vec<_> = (1..=31).map(|i| beat(600 + i * 12_000)).collect();
    judge.update(&temps, 600 + 31 * 12_000);
    assert!(judge.take_commands().is_empty());
    assert_eq!(judge.euphoria_beats_left(), 1);
    judge.update(&[beat(600 + 32 * 12_000)], 600 + 32 * 12_000);
    assert_eq!(
        judge.take_commands(),
        vec![JudgeCommand::SetEuphoria(false)]
    );
    assert!(!judge.euphoria_active());
    assert_eq!(judge.euphoria_beats_left(), 0);
    assert!(judge.take_commands().is_empty());
}

#[test]
fn pendant_l_euphoria_le_multiplicateur_est_double_et_les_crossfades_sont_perfect_d_office() {
    let mut notes = taps(24);
    notes.push(crossfade(CrossfadeTarget::Blue, 26 * T));
    let mut judge = judge(notes);
    judge.update(
        &concat(&[phrase(true, 0), phrase(false, 100)], &frapper(1, 24)),
        24 * T,
    );
    assert_eq!(judge.multiplier(), 4);
    let avant = judge.score();

    judge.update(&[bouton_euphoria(true, 25 * T)], 25 * T);
    assert_eq!(judge.multiplier(), 8);
    // Le joueur ne touche pas au Crossfader : l'Euphoria crossfade pour lui.
    let resultats = judge.update(&[], 26 * T + 4_801);

    assert_eq!(
        resultats,
        vec![JudgeResult {
            kind: JudgeResultKind::Perfect,
            note: Some(24),
            position: 26 * T,
            offset: 0,
        }]
    );
    assert_eq!(judge.score(), avant + 100 * 8);
}

#[test]
fn la_serie_qui_donne_un_rewind_depend_de_la_difficulte() {
    let attendu = [
        (Difficulty::Beginner, 20),
        (Difficulty::Easy, 40),
        (Difficulty::Medium, 40),
        (Difficulty::Hard, 50),
        (Difficulty::Expert, 60),
    ];
    for (difficulte, serie) in attendu {
        assert_eq!(
            JudgeConfig::for_difficulty(difficulte).rewind_streak,
            serie,
            "{difficulte:?}"
        );
    }
}

#[test]
fn une_serie_donne_une_charge_de_rewind_et_une_seule() {
    let mut judge = judge_beginner(50);
    judge.update(&frapper(1, 19), 19 * T);
    assert_eq!(judge.rewind_charges(), 0);

    judge.update(&frapper(20, 25), 44 * T);
    assert_eq!(judge.rewind_charges(), 1);
}

#[test]
fn la_serie_du_rewind_repart_de_zero_apres_un_miss() {
    let mut judge = judge_beginner(50);
    judge.update(&frapper(1, 15), 15 * T);
    // Note 16 manquée, puis 19 Notes : pas encore de charge.
    judge.update(&frapper(17, 19), 35 * T);
    assert_eq!(judge.rewind_charges(), 0);
    judge.update(&frapper(36, 1), 36 * T);
    assert_eq!(judge.rewind_charges(), 1);
}

#[test]
fn le_geste_avec_une_charge_demande_le_rewind_sans_charge_il_ne_fait_rien() {
    let mut judge = judge_beginner(30);
    judge.update(&[geste(T / 2)], T / 2);
    assert!(judge.take_commands().is_empty());

    judge.update(
        &concat(&frapper(1, 20), &[geste(20 * T + 100)]),
        20 * T + 100,
    );

    assert_eq!(judge.take_commands(), vec![JudgeCommand::TriggerRewind]);
    assert_eq!(judge.rewind_charges(), 0);
    // Plus de charge : un second geste ne fait rien.
    judge.update(&[geste(20 * T + 200)], 20 * T + 200);
    assert!(judge.take_commands().is_empty());
}

#[test]
fn le_passage_rejoue_compte_double_sans_toucher_a_la_serie() {
    let mut judge = judge_beginner(30);
    judge.update(
        &concat(&frapper(1, 20), &[geste(20 * T + 100)]),
        20 * T + 100,
    );
    judge.take_commands();
    let avant = judge.score();
    let serie = judge.streak();
    assert_eq!(judge.multiplier(), 3);

    // Retour au Checkpoint de 18 s : les Notes 18, 19 et 20 se rejouent, la 19 est manquée.
    let resultats = judge.update(
        &[
            rewind_fait(18 * T - 1_000),
            down(Lane::Green, 18 * T),
            down(Lane::Green, 20 * T),
        ],
        20 * T + 50,
    );

    assert!(judge.replaying());
    assert_eq!(judge.streak(), serie);
    assert_eq!(judge.multiplier(), 6);
    assert_eq!(judge.score(), avant + 2 * 100 * 6);
    let r = |kind, note, position| JudgeResult {
        kind,
        note: Some(note),
        position,
        offset: 0,
    };
    assert_eq!(
        resultats,
        vec![
            r(JudgeResultKind::Perfect, 17, 18 * T),
            r(JudgeResultKind::Miss, 18, 19 * T + 4_800),
            r(JudgeResultKind::Perfect, 19, 20 * T),
        ]
    );

    // Passé la position du geste, le passage rejoué est fini.
    judge.update(&frapper(21, 1), 21 * T);
    assert!(!judge.replaying());
    assert_eq!(judge.streak(), serie + 1);
}

#[test]
fn un_appui_en_trop_pendant_le_passage_rejoue_ne_touche_pas_a_la_serie() {
    let mut judge = judge_beginner(50);
    // 25 Notes : une charge, et 5 Notes déjà comptées vers la suivante.
    judge.update(
        &concat(&frapper(1, 25), &[geste(25 * T + 100)]),
        25 * T + 100,
    );
    judge.take_commands();
    let serie = judge.streak();

    let resultats = judge.update(
        &[
            rewind_fait(24 * T - 1_000),
            down(Lane::Red, 24 * T + 10_000),
        ],
        24 * T + 10_000,
    );

    assert!(judge.replaying());
    assert!(resultats.iter().any(|r| r.kind == JudgeResultKind::Stray));
    assert_eq!(judge.streak(), serie);

    // Le compte vers la prochaine charge non plus : 15 Notes de plus la donnent.
    judge.update(&frapper(25, 15), 39 * T);
    assert!(!judge.replaying());
    assert_eq!(judge.rewind_charges(), 0);
    judge.update(&frapper(40, 1), 40 * T);
    assert_eq!(judge.rewind_charges(), 1);

    // Le passage rejoué fini, un appui en trop casse de nouveau la série.
    judge.update(&[down(Lane::Red, 40 * T + 10_000)], 40 * T + 10_000);
    assert_eq!(judge.streak(), 0);
}

#[test]
fn euphoria_et_passage_rejoue_ne_se_cumulent_pas() {
    let mut judge = judge_beginner(30);
    let partie = concat(
        &concat(&[phrase(true, 0), phrase(false, 100)], &frapper(1, 20)),
        &[geste(20 * T + 100)],
    );
    judge.update(&partie, 20 * T + 100);
    judge.update(
        &[rewind_fait(19 * T), bouton_euphoria(true, 19 * T + 10)],
        19 * T + 10,
    );

    assert!(judge.replaying() && judge.euphoria_active());
    assert_eq!(judge.multiplier(), 6);
}

#[test]
fn un_appui_en_trop_casse_la_serie_sans_retirer_de_points() {
    let mut judge = judge(taps(3));
    judge.update(&frapper(1, 2), 2 * T);

    judge.update(&[down(Lane::Red, 2 * T + 10_000)], 2 * T + 10_000);

    assert_eq!(judge.streak(), 0);
    assert_eq!(judge.score(), 200);
}

#[test]
fn le_meilleur_streak_reste_quand_la_serie_retombe_dans_le_meme_update() {
    let mut judge = judge(taps(8));

    // Trois Perfect puis un appui en trop, jugés d'un coup (#310).
    let mut events = frapper(1, 3);
    events.push(down(Lane::Red, 3 * T + 10_000));
    judge.update(&events, 3 * T + 10_000);
    assert_eq!((judge.streak(), judge.best_streak()), (0, 3));

    judge.update(&frapper(4, 2), 5 * T);
    assert_eq!((judge.streak(), judge.best_streak()), (2, 3));

    judge.update(&frapper(6, 2), 7 * T);
    assert_eq!((judge.streak(), judge.best_streak()), (4, 4));
}

#[test]
fn une_phrase_sans_miss_est_en_cours_puis_hors_a_sa_fin() {
    let mut judge = judge(taps(3));
    assert_eq!(judge.euphoria_phrase(), EuphoriaPhrase::Hors);

    judge.update(
        &[
            phrase(true, T - 100),
            down(Lane::Green, T),
            down(Lane::Green, 2 * T),
        ],
        2 * T + 10_000,
    );
    assert_eq!(judge.euphoria_phrase(), EuphoriaPhrase::EnCours);

    judge.update(&[phrase(false, 2 * T + 20_000)], 2 * T + 20_000);
    assert_eq!(judge.euphoria_phrase(), EuphoriaPhrase::Hors);
}

#[test]
fn un_miss_rate_la_phrase_tout_de_suite_avant_sa_fin() {
    let mut judge = judge(taps(3));

    // La Note de 1 s est manquée ; la phrase court jusqu'à 3 s.
    let resultats = judge.update(&[phrase(true, T - 100)], T + 10_000);

    assert_eq!(resultats[0].kind, JudgeResultKind::Miss);
    assert_eq!(judge.euphoria_phrase(), EuphoriaPhrase::Ratee);

    // Les Notes suivantes réussies ne la rendent pas propre.
    judge.update(&[down(Lane::Green, 2 * T)], 2 * T + 10);
    assert_eq!(judge.euphoria_phrase(), EuphoriaPhrase::Ratee);
}

#[test]
fn un_miss_pendant_le_passage_rejoue_rate_la_phrase() {
    let mut judge = judge_beginner(30);
    judge.update(
        &concat(&frapper(1, 20), &[geste(20 * T + 100)]),
        20 * T + 100,
    );
    judge.take_commands();

    // Retour au Checkpoint de 18 s, dans une phrase : la Note 19 est manquée.
    judge.update(
        &[
            rewind_fait(18 * T - 1_000),
            phrase(true, 18 * T - 500),
            down(Lane::Green, 18 * T),
        ],
        18 * T + 10,
    );
    assert!(judge.replaying());
    assert_eq!(judge.euphoria_phrase(), EuphoriaPhrase::EnCours);

    judge.update(&[], 19 * T + 10_000);
    assert!(judge.replaying());
    assert_eq!(judge.euphoria_phrase(), EuphoriaPhrase::Ratee);
}

#[test]
fn un_miss_hors_phrase_ne_rate_pas_la_phrase_suivante() {
    let mut judge = judge(taps(3));

    judge.update(&[], T + 10_000);
    assert_eq!(judge.euphoria_phrase(), EuphoriaPhrase::Hors);

    judge.update(&[phrase(true, 2 * T - 100)], 2 * T - 100);
    assert_eq!(judge.euphoria_phrase(), EuphoriaPhrase::EnCours);
}

#[test]
fn une_phrase_ratee_revient_hors_a_sa_fin_et_la_suivante_repart_en_cours() {
    let mut judge = judge(taps(3));
    judge.update(&[phrase(true, T - 100)], T + 10_000);
    assert_eq!(judge.euphoria_phrase(), EuphoriaPhrase::Ratee);

    judge.update(&[phrase(false, T + 20_000)], T + 20_000);
    assert_eq!(judge.euphoria_phrase(), EuphoriaPhrase::Hors);
    assert_eq!(judge.euphoria_segments(), 0);

    judge.update(
        &[phrase(true, 2 * T - 100), down(Lane::Green, 2 * T)],
        2 * T + 10,
    );
    assert_eq!(judge.euphoria_phrase(), EuphoriaPhrase::EnCours);
}
