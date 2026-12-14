//! Seam : `Script` d'inputs rejoué par `OfflineBackend::render_script` (PRD M1, CA-7).

use rro_adapters::{OfflineBackend, Script};
use rro_core::ports::AudioBackend;
use rro_core::{Mix, Renderer, RendererConfig, Stem, TransportState};

const BLOC: usize = 4;

/// Renderer sans Pré-roll, chargé d'un Mix constant non nul de `frames` frames.
fn backend_charge(frames: usize) -> OfflineBackend {
    let stem = || Stem::from_interleaved(vec![1.0; frames * 2]);
    let mut renderer = Renderer::new(RendererConfig {
        preroll_frames: 0,
        ..RendererConfig::default()
    });
    renderer.load(Mix::new(stem(), stem(), stem()));
    let mut backend = OfflineBackend::new(BLOC);
    backend.start(renderer).expect("démarrage");
    backend
}

fn frames_non_nulles(pcm: &[f32]) -> Vec<bool> {
    pcm.as_chunks::<2>().0.iter().map(|f| f[0] != 0.0).collect()
}

#[test]
fn une_commande_s_applique_au_debut_du_premier_buffer_dont_l_output_clock_atteint_son_at() {
    // Pause à 6 : le buffer [4 ; 8[ commence avant, la pause s'applique au buffer [8 ; 12[.
    let script = Script::parse(
        r#"[
            {"at": 0, "cmd": "play"},
            {"at": 6, "cmd": "pause"},
            {"at": 12, "cmd": "seek", "arg_us": 1000000}
        ]"#,
    )
    .expect("script valide");
    let mut backend = backend_charge(64);
    let pcm = backend.render_script(&script, 1_000).expect("rendu");

    let mut attendu = vec![true; 8];
    attendu.extend([false; 4]);
    assert_eq!(frames_non_nulles(&pcm), attendu);
    assert_eq!(
        backend.renderer().expect("renderer").snapshot().state,
        TransportState::Ended
    );
}

fn erreur(json: &str) -> String {
    Script::parse(json)
        .expect_err("script invalide accepté")
        .to_string()
}

#[test]
fn un_seek_sans_arg_us_est_refuse() {
    let message = erreur(r#"[{"at": 0, "cmd": "seek"}]"#);
    assert!(message.contains("arg_us"), "{message}");
}

#[test]
fn des_at_decroissants_sont_refuses() {
    let message = erreur(r#"[{"at": 100, "cmd": "play"}, {"at": 50, "cmd": "pause"}]"#);
    assert!(
        message.contains("50") && message.contains("100"),
        "{message}"
    );
}

#[test]
fn une_commande_inconnue_est_refusee() {
    let message = erreur(r#"[{"at": 0, "cmd": "stop"}]"#);
    assert!(message.contains("stop"), "{message}");
}

#[test]
fn une_commande_input_porte_la_position_du_crossfader() {
    let script =
        Script::parse(r#"[{"at": 0, "cmd": "input", "crossfader": -0.5}]"#).expect("script valide");
    assert_eq!(
        script.commands()[0].command,
        rro_core::Command::Input(rro_core::TurntableState {
            crossfader: -0.5,
            ..Default::default()
        })
    );
}

#[test]
fn une_commande_input_sans_aucun_champ_est_refusee() {
    let message = erreur(r#"[{"at": 0, "cmd": "input"}]"#);
    for champ in ["crossfader", "platter_speed", "buttons"] {
        assert!(message.contains(champ), "{message}");
    }
}

fn input(script: &Script, index: usize) -> rro_core::TurntableState {
    match script.commands()[index].command {
        rro_core::Command::Input(state) => state,
        autre => panic!("commande {index} : attendu Input, obtenu {autre:?}"),
    }
}

#[test]
fn une_commande_input_porte_la_platter_speed_et_les_boutons() {
    use rro_core::buttons;
    let script = Script::parse(
        r#"[{"at": 0, "cmd": "input", "platter_speed": -0.5556, "buttons": ["green", "red", "euphoria"]}]"#,
    )
    .expect("script valide");
    let state = input(&script, 0);
    assert_eq!(state.platter_speed, -0.5556);
    assert_eq!(
        state.buttons,
        buttons::GREEN | buttons::RED | buttons::EUPHORIA
    );
    assert_eq!(state.crossfader, 0.0);
}

#[test]
fn un_champ_absent_garde_sa_derniere_valeur() {
    use rro_core::buttons;
    let script = Script::parse(
        r#"[
        {"at": 0, "cmd": "input", "crossfader": -1.0},
        {"at": 10, "cmd": "input", "buttons": ["blue"], "platter_speed": 1.0},
        {"at": 20, "cmd": "input", "platter_speed": 0.0},
        {"at": 30, "cmd": "input", "buttons": []}
    ]"#,
    )
    .expect("script valide");
    let etats: Vec<_> = (0..4).map(|i| input(&script, i)).collect();
    assert_eq!(
        etats.iter().map(|e| e.crossfader).collect::<Vec<_>>(),
        [-1.0; 4]
    );
    assert_eq!(
        etats.iter().map(|e| e.platter_speed).collect::<Vec<_>>(),
        [0.0, 1.0, 0.0, 0.0]
    );
    assert_eq!(
        etats.iter().map(|e| e.buttons).collect::<Vec<_>>(),
        [0, buttons::BLUE, buttons::BLUE, 0]
    );
}

#[test]
fn un_bouton_inconnu_est_refuse_avec_les_noms_possibles() {
    let message = erreur(r#"[{"at": 0, "cmd": "input", "buttons": ["jaune"]}]"#);
    for attendu in ["jaune", "green", "minus"] {
        assert!(message.contains(attendu), "{message}");
    }
}

#[test]
fn une_commande_override_active_ou_libere_une_source() {
    use rro_core::{Command, OverrideSource};
    let script = Script::parse(
        r#"[
            {"at": 0, "cmd": "override", "source": "centre", "target": 0.0},
            {"at": 10, "cmd": "override", "source": "euphoria", "target": -1.0},
            {"at": 20, "cmd": "override", "source": "rewind", "target": null}
        ]"#,
    )
    .expect("script valide");
    let commandes: Vec<Command> = script.commands().iter().map(|c| c.command).collect();
    assert_eq!(
        commandes,
        vec![
            Command::CrossfaderOverride {
                source: OverrideSource::Centre,
                target: Some(0.0)
            },
            Command::CrossfaderOverride {
                source: OverrideSource::Euphoria,
                target: Some(-1.0)
            },
            Command::CrossfaderOverride {
                source: OverrideSource::Rewind,
                target: None
            },
        ]
    );
}

#[test]
fn une_commande_override_sans_source_ou_avec_une_source_inconnue_est_refusee() {
    let sans = erreur(r#"[{"at": 0, "cmd": "override", "target": 0.0}]"#);
    assert!(sans.contains("source"), "{sans}");
    let inconnue = erreur(r#"[{"at": 0, "cmd": "override", "source": "judge", "target": 0.0}]"#);
    assert!(inconnue.contains("judge"), "{inconnue}");
}

#[test]
fn une_commande_euphoria_active_ou_desactive_l_euphoria() {
    let script = Script::parse(
        r#"[{"at": 0, "cmd": "euphoria", "on": true}, {"at": 10, "cmd": "euphoria", "on": false}]"#,
    )
    .expect("script valide");
    assert_eq!(
        script.commands()[0].command,
        rro_core::Command::SetEuphoria(true)
    );
    assert_eq!(
        script.commands()[1].command,
        rro_core::Command::SetEuphoria(false)
    );
}

#[test]
fn une_commande_euphoria_sans_on_est_refusee() {
    let message = erreur(r#"[{"at": 0, "cmd": "euphoria"}]"#);
    assert!(message.contains("euphoria sans on"), "{message}");
}

#[test]
fn une_commande_rewind_lance_le_rewind() {
    let script = Script::parse(r#"[{"at": 0, "cmd": "rewind"}]"#).expect("script valide");
    assert_eq!(
        script.commands()[0].command,
        rro_core::Command::TriggerRewind
    );
}

#[test]
fn une_commande_input_porte_le_dial_d_effets_et_le_garde_si_absent() {
    let script = Script::parse(
        r#"[{"at": 0, "cmd": "input", "effects_dial": 0.25}, {"at": 10, "cmd": "input", "crossfader": 1.0}]"#,
    )
    .expect("script valide");
    assert_eq!(input(&script, 0).effects_dial, 0.25);
    assert_eq!(input(&script, 1).effects_dial, 0.25);
}
