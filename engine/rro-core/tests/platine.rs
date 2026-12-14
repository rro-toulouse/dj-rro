//! Seam : Platter Speed et boutons logiques du `TurntableState`, publiés dans le snapshot
//! (PRD M3, CA-7). Sans effet sur l'audio : le Scratch arrive en M4.

use rro_core::{buttons, Renderer, RendererConfig, TurntableState};

#[test]
fn les_bits_logiques_des_boutons_sont_distincts_et_fixes() {
    assert_eq!(
        [
            buttons::GREEN,
            buttons::RED,
            buttons::BLUE,
            buttons::EUPHORIA,
            buttons::PLUS,
            buttons::MINUS
        ],
        [1, 2, 4, 8, 16, 32]
    );
}

#[test]
fn au_depart_la_platine_est_immobile_et_aucun_bouton_n_est_appuye() {
    let snap = Renderer::new(RendererConfig::default()).snapshot();
    assert_eq!(snap.platter_speed, 0.0);
    assert_eq!(snap.buttons, 0);
}

#[test]
fn le_snapshot_publie_la_platter_speed_et_les_boutons_du_dernier_etat() {
    let mut renderer = Renderer::new(RendererConfig::default());
    renderer.apply(TurntableState {
        platter_speed: 0.5,
        buttons: buttons::GREEN | buttons::EUPHORIA,
        ..TurntableState::default()
    });
    renderer.apply(TurntableState {
        platter_speed: -1.25,
        buttons: buttons::RED,
        crossfader: 0.5,
        ..TurntableState::default()
    });
    let snap = renderer.snapshot();
    assert_eq!(snap.platter_speed, -1.25);
    assert_eq!(snap.buttons, buttons::RED);
    assert_eq!(snap.crossfader_position, 0.5);
}

#[test]
fn une_platter_speed_non_finie_est_ignoree() {
    let mut renderer = Renderer::new(RendererConfig::default());
    renderer.apply(TurntableState {
        platter_speed: 2.0,
        ..TurntableState::default()
    });
    renderer.apply(TurntableState {
        platter_speed: f32::NAN,
        ..TurntableState::default()
    });
    assert_eq!(renderer.snapshot().platter_speed, 2.0);
}
