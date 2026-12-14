//! Seam : Euphoria et Zone de centre forcé dans le `Renderer`, vus par le snapshot (PRD M5a, #86,
//! CA-5, CA-6).
//!
//! Lissage des Overrides à 0 : la position effective rejoint sa cible en une frame. L'Euphoria et
//! le centre forcé sont réévalués au début de chaque buffer, à la Song Position courante.

use rro_core::{
    Command, CrossfadeNote, CrossfadeTarget, CrossfaderConfig, Lane, Mix, OverrideSource, Renderer,
    RendererConfig, Stem, Timeline, TransportCommand, TurntableState, Zone, ZoneKind,
};

/// Notes : Green à 1 000, Blue à 2 000, centre à 3 000, Blue à 4 200.
/// Centre forcé sur [4 000 ; 5 000[.
fn renderer() -> Renderer {
    let note = |start, target| CrossfadeNote { start, target };
    let timeline = Timeline::new(vec![Zone {
        kind: ZoneKind::ForcedCentre,
        lane: Lane::Red,
        start: 4_000,
        end: 5_000,
    }])
    .with_crossfade_notes(vec![
        note(1_000, CrossfadeTarget::Green),
        note(2_000, CrossfadeTarget::Blue),
        note(3_000, CrossfadeTarget::Centre),
        note(4_200, CrossfadeTarget::Blue),
    ]);
    let stem = || Stem::from_interleaved(vec![0.0; 8_000 * 2]);
    let mut r = Renderer::new(RendererConfig {
        preroll_frames: 0,
        crossfader: CrossfaderConfig {
            override_smoothing_s: 0.0,
            ..CrossfaderConfig::default()
        },
        ..RendererConfig::default()
    });
    r.load(Mix::new(stem(), stem(), stem()).with_timeline(timeline));
    // Le joueur tient le Crossfader à fond côté Green.
    r.apply(TurntableState {
        crossfader: -1.0,
        ..TurntableState::default()
    });
    r.apply(TransportCommand::Play);
    r
}

/// Va à `position`, rend un buffer, et renvoie (Override gagnant, position effective).
fn a(r: &mut Renderer, position: i64) -> (Option<OverrideSource>, f32) {
    r.apply(TransportCommand::Seek(position));
    let mut out = [0.0; 256];
    r.render(&mut out);
    let snap = r.snapshot();
    (snap.crossfader_override, snap.crossfader_position)
}

#[test]
fn l_euphoria_fait_suivre_au_crossfader_la_cible_du_chart_puis_le_rend_au_joueur() {
    let mut r = renderer();
    assert_eq!(a(&mut r, 500), (None, -1.0));
    r.apply(Command::SetEuphoria(true));
    // Avant la première Note : le centre.
    assert_eq!(a(&mut r, 500), (Some(OverrideSource::Euphoria), 0.0));
    assert_eq!(a(&mut r, 1_500), (Some(OverrideSource::Euphoria), -1.0));
    assert_eq!(a(&mut r, 2_500), (Some(OverrideSource::Euphoria), 1.0));
    assert_eq!(a(&mut r, 3_500), (Some(OverrideSource::Euphoria), 0.0));
    r.apply(Command::SetEuphoria(false));
    assert_eq!(a(&mut r, 3_500), (None, -1.0));
}

#[test]
fn dans_une_zone_de_centre_force_le_crossfader_est_au_centre() {
    let mut r = renderer();
    assert_eq!(a(&mut r, 3_800), (None, -1.0));
    assert_eq!(a(&mut r, 4_500), (Some(OverrideSource::Centre), 0.0));
    assert_eq!(a(&mut r, 5_500), (None, -1.0));
}

#[test]
fn l_euphoria_l_emporte_sur_le_centre_force() {
    let mut r = renderer();
    r.apply(Command::SetEuphoria(true));
    // Dans la Zone, la cible du Chart vaut Blue (Note à 4 200) : l'Euphoria gagne.
    assert_eq!(a(&mut r, 4_500), (Some(OverrideSource::Euphoria), 1.0));
    r.apply(Command::SetEuphoria(false));
    assert_eq!(a(&mut r, 4_500), (Some(OverrideSource::Centre), 0.0));
}
