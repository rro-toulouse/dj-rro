//! Seam : position effective et zone discrète du Crossfader dans le snapshot (PRD M2, CA-6).
//!
//! Seuil 0,5 et hystérésis 0,05 par défaut : depuis Centre, Green sous −0,55 et Blue au-dessus
//! de +0,55 ; retour au Centre au-dessus de −0,45 (ou sous +0,45).

use rro_core::{
    Command, CrossfaderConfig, CrossfaderZone, OverrideSource, Renderer, RendererConfig,
    TurntableState,
};

/// Sans lissage de position, pour que la zone suive directement les commandes.
fn renderer() -> Renderer {
    Renderer::new(RendererConfig {
        crossfader: CrossfaderConfig {
            override_smoothing_s: 0.0,
            ..CrossfaderConfig::default()
        },
        ..RendererConfig::default()
    })
}

/// Place le joueur en `x`, rend une frame et renvoie la zone publiée.
fn zone_apres(renderer: &mut Renderer, x: f32) -> CrossfaderZone {
    renderer.apply(TurntableState {
        crossfader: x,
        ..TurntableState::default()
    });
    renderer.render(&mut [0.0; 2]);
    renderer.snapshot().crossfader_zone
}

#[test]
fn au_depart_le_crossfader_est_au_centre() {
    let snap = renderer().snapshot();
    assert_eq!(snap.crossfader_position, 0.0);
    assert_eq!(snap.crossfader_zone, CrossfaderZone::Centre);
}

#[test]
fn les_extremites_donnent_green_et_blue_et_le_milieu_centre() {
    let mut r = renderer();
    assert_eq!(zone_apres(&mut r, -1.0), CrossfaderZone::Green);
    assert_eq!(r.snapshot().crossfader_position, -1.0);
    assert_eq!(zone_apres(&mut r, 0.0), CrossfaderZone::Centre);
    assert_eq!(zone_apres(&mut r, 1.0), CrossfaderZone::Blue);
    assert_eq!(zone_apres(&mut r, 0.0), CrossfaderZone::Centre);
}

#[test]
fn une_oscillation_autour_du_seuil_dans_l_hysteresis_ne_change_pas_la_zone() {
    let mut r = renderer();
    // Depuis Centre : −0,52 ne suffit pas pour entrer en Green.
    for x in [-0.48, -0.52, -0.46, -0.54, -0.5] {
        assert_eq!(zone_apres(&mut r, x), CrossfaderZone::Centre, "x = {x}");
    }
    // Entrée franche en Green, puis oscillation : on y reste.
    assert_eq!(zone_apres(&mut r, -0.6), CrossfaderZone::Green);
    for x in [-0.52, -0.46, -0.54, -0.48, -0.5] {
        assert_eq!(zone_apres(&mut r, x), CrossfaderZone::Green, "x = {x}");
    }
    // Sortie franche.
    assert_eq!(zone_apres(&mut r, -0.4), CrossfaderZone::Centre);
}

#[test]
fn l_hysteresis_est_symetrique_cote_blue() {
    let mut r = renderer();
    assert_eq!(zone_apres(&mut r, 0.52), CrossfaderZone::Centre);
    assert_eq!(zone_apres(&mut r, 0.6), CrossfaderZone::Blue);
    assert_eq!(zone_apres(&mut r, 0.48), CrossfaderZone::Blue);
    assert_eq!(zone_apres(&mut r, 0.4), CrossfaderZone::Centre);
}

#[test]
fn la_zone_suit_la_position_effective_imposee_par_un_override() {
    let mut r = renderer();
    assert_eq!(zone_apres(&mut r, 1.0), CrossfaderZone::Blue);
    r.apply(Command::CrossfaderOverride {
        source: OverrideSource::Euphoria,
        target: Some(-1.0),
    });
    r.render(&mut [0.0; 2]);
    let snap = r.snapshot();
    assert_eq!(snap.crossfader_position, -1.0);
    assert_eq!(snap.crossfader_zone, CrossfaderZone::Green);
}

#[test]
fn les_seuils_et_l_hysteresis_sont_reglables() {
    let mut r = Renderer::new(RendererConfig {
        crossfader: CrossfaderConfig {
            zone_threshold: 0.2,
            zone_hysteresis: 0.0,
            ..CrossfaderConfig::default()
        },
        ..RendererConfig::default()
    });
    assert_eq!(zone_apres(&mut r, -0.25), CrossfaderZone::Green);
    assert_eq!(zone_apres(&mut r, -0.15), CrossfaderZone::Centre);
}

#[test]
fn un_saut_direct_d_une_extremite_a_l_autre_change_de_zone_en_une_frame() {
    let mut r = renderer();
    assert_eq!(zone_apres(&mut r, -1.0), CrossfaderZone::Green);
    assert_eq!(zone_apres(&mut r, 1.0), CrossfaderZone::Blue);
    assert_eq!(zone_apres(&mut r, -1.0), CrossfaderZone::Green);
}

#[test]
fn la_zone_suit_la_position_du_joueur_sans_attendre_une_frame() {
    // Sans sortie audio, la FFI lit le snapshot sans rendre de frame.
    let mut r = renderer();
    r.apply(TurntableState {
        crossfader: -1.0,
        ..TurntableState::default()
    });
    let snap = r.snapshot();
    assert_eq!(snap.crossfader_position, -1.0);
    assert_eq!(snap.crossfader_zone, CrossfaderZone::Green);
}
