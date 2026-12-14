//! Seam : Overrides du Crossfader (PRD M2, CA-4, CA-5) : Rewind > Euphoria > Centre forcé > joueur.

use rro_core::{
    Command, CrossfaderConfig, Mix, OverrideSource, Renderer, RendererConfig, Stem,
    TransportCommand, TurntableState,
};

const HEADROOM: f32 = 0.501_187_2;

/// Green à +1, Blue à −1, Red nul : sortie = (gain Green − gain Blue) × HEADROOM.
/// Au centre 0, à fond vers Green +HEADROOM, à fond vers Blue −HEADROOM.
fn mix_gains() -> Mix {
    let stem = |v: f32| Stem::from_interleaved(vec![v; 96_000 * 2]);
    Mix::new(stem(1.0), stem(-1.0), stem(0.0))
}

/// Sans lissage, pour lire directement la position effective dans la sortie.
fn renderer_net() -> Renderer {
    let mut renderer = Renderer::new(RendererConfig {
        preroll_frames: 0,
        crossfader: CrossfaderConfig {
            gain_smoothing_s: 0.0,
            override_smoothing_s: 0.0,
            ..CrossfaderConfig::default()
        },
        ..RendererConfig::default()
    });
    renderer.load(mix_gains());
    renderer.apply(TransportCommand::Play);
    renderer
}

fn joueur(x: f32) -> TurntableState {
    TurntableState {
        crossfader: x,
        ..TurntableState::default()
    }
}

fn forcer(source: OverrideSource, target: Option<f32>) -> Command {
    Command::CrossfaderOverride { source, target }
}

/// Dernier échantillon gauche après `frames` frames.
fn sortie(renderer: &mut Renderer, frames: usize) -> f32 {
    let mut out = vec![0.0; frames * 2];
    renderer.render(&mut out);
    out[out.len() - 2]
}

fn proche(a: f32, b: f32) -> bool {
    (a - b).abs() < 1e-5
}

const GREEN: f32 = HEADROOM; // à fond vers Green : Blue coupé
const BLUE: f32 = -HEADROOM; // à fond vers Blue : Green coupé
const CENTRE: f32 = 0.0;

#[test]
fn la_source_active_la_plus_prioritaire_l_emporte_sur_le_joueur() {
    let mut r = renderer_net();
    r.apply(joueur(1.0));
    assert!(proche(sortie(&mut r, 4), BLUE));

    r.apply(forcer(OverrideSource::Centre, Some(0.0)));
    assert!(proche(sortie(&mut r, 4), CENTRE));
    assert_eq!(
        r.snapshot().crossfader_override,
        Some(OverrideSource::Centre)
    );

    r.apply(forcer(OverrideSource::Euphoria, Some(-1.0)));
    assert!(proche(sortie(&mut r, 4), GREEN));
    assert_eq!(
        r.snapshot().crossfader_override,
        Some(OverrideSource::Euphoria)
    );

    r.apply(forcer(OverrideSource::Rewind, Some(1.0)));
    assert!(proche(sortie(&mut r, 4), BLUE));
    assert_eq!(
        r.snapshot().crossfader_override,
        Some(OverrideSource::Rewind)
    );
}

#[test]
fn une_source_liberee_rend_la_main_a_la_suivante_puis_au_joueur() {
    let mut r = renderer_net();
    r.apply(joueur(1.0));
    r.apply(forcer(OverrideSource::Centre, Some(0.0)));
    r.apply(forcer(OverrideSource::Euphoria, Some(-1.0)));
    r.apply(forcer(OverrideSource::Rewind, Some(1.0)));

    r.apply(forcer(OverrideSource::Rewind, None));
    assert!(proche(sortie(&mut r, 4), GREEN), "Euphoria reprend la main");
    r.apply(forcer(OverrideSource::Euphoria, None));
    assert!(
        proche(sortie(&mut r, 4), CENTRE),
        "Centre forcé reprend la main"
    );
    r.apply(forcer(OverrideSource::Centre, None));
    assert!(proche(sortie(&mut r, 4), BLUE), "le joueur reprend la main");
    assert_eq!(r.snapshot().crossfader_override, None);
}

#[test]
fn le_joueur_peut_bouger_pendant_un_override_et_retrouve_sa_position_a_la_liberation() {
    let mut r = renderer_net();
    r.apply(forcer(OverrideSource::Centre, Some(0.0)));
    r.apply(joueur(-1.0));
    assert!(proche(sortie(&mut r, 4), CENTRE), "l'Override l'emporte");
    r.apply(forcer(OverrideSource::Centre, None));
    assert!(
        proche(sortie(&mut r, 4), GREEN),
        "position du joueur reprise"
    );
}

/// Réglages par défaut : lissage de gain 3 ms, lissage de position 20 ms.
fn renderer_lisse() -> Renderer {
    let mut renderer = Renderer::new(RendererConfig {
        preroll_frames: 0,
        ..RendererConfig::default()
    });
    renderer.load(mix_gains());
    renderer.apply(TransportCommand::Play);
    renderer
}

fn canal_gauche(renderer: &mut Renderer, frames: usize) -> Vec<f32> {
    let mut out = vec![0.0; frames * 2];
    renderer.render(&mut out);
    out.iter().step_by(2).copied().collect()
}

/// Plus grand écart entre deux échantillons consécutifs, jonction avec `avant` comprise.
fn pire_ecart(avant: f32, apres: &[f32]) -> f32 {
    std::iter::once(avant)
        .chain(apres.iter().copied())
        .collect::<Vec<_>>()
        .windows(2)
        .map(|w| (w[1] - w[0]).abs())
        .fold(0.0, f32::max)
}

#[test]
fn l_activation_et_la_liberation_d_un_override_sont_lissees() {
    let mut r = renderer_lisse();
    r.apply(joueur(1.0));
    let avant = *canal_gauche(&mut r, 9_600).last().unwrap();
    assert!(proche(avant, BLUE));

    // Le joueur à +1 (Green coupé), Override au centre : la position glisse sur ~20 ms.
    r.apply(forcer(OverrideSource::Centre, Some(0.0)));
    let transition = canal_gauche(&mut r, 9_600);
    // Une position qui sauterait d'un coup (+1 → 0) donnerait un écart de l'ordre de HEADROOM.
    assert!(
        pire_ecart(avant, &transition) < 0.01,
        "activation trop brusque"
    );
    // Le lissage de gain seul (3 ms) masquerait un saut de position sous le critère d'écart :
    // c'est la vitesse qui les distingue. À 40 frames, la position est encore dans la zone
    // morte avec 20 ms (sortie ≈ −1,0 × HEADROOM), contre ≈ −0,75 sans lissage de position.
    assert!(
        transition[40] <= -0.95 * HEADROOM,
        "position non lissée : {}",
        transition[40]
    );
    // 20 ms = 960 frames : après 5 constantes (4 800 frames), la position est établie.
    assert!(proche(transition[4_800], CENTRE) || transition[4_800].abs() < 0.01 * HEADROOM);
    assert!(proche(*transition.last().unwrap(), CENTRE));

    let avant = *transition.last().unwrap();
    r.apply(forcer(OverrideSource::Centre, None));
    let retour = canal_gauche(&mut r, 9_600);
    assert!(pire_ecart(avant, &retour) < 0.01, "libération trop brusque");
    // ≈ 0 avec 20 ms, ≈ −0,25 × HEADROOM sans lissage de position.
    assert!(
        retour[40] >= -0.05 * HEADROOM,
        "position non lissée : {}",
        retour[40]
    );
    assert!(proche(*retour.last().unwrap(), BLUE), "retour au joueur");
}

#[test]
fn un_changement_de_cible_de_l_override_gagnant_est_lisse() {
    let mut r = renderer_lisse();
    r.apply(forcer(OverrideSource::Euphoria, Some(-1.0)));
    let avant = *canal_gauche(&mut r, 9_600).last().unwrap();
    assert!(proche(avant, GREEN));
    // Cible du Chart qui saute d'une extrémité à l'autre.
    r.apply(forcer(OverrideSource::Euphoria, Some(1.0)));
    let suite = canal_gauche(&mut r, 9_600);
    assert!(
        pire_ecart(avant, &suite) < 0.01,
        "changement de cible trop brusque"
    );
    // ≈ 0,98 × HEADROOM avec 20 ms, ≈ 0,50 sans lissage de position.
    assert!(
        suite[40] >= 0.9 * HEADROOM,
        "position non lissée : {}",
        suite[40]
    );
    assert!(proche(*suite.last().unwrap(), BLUE));
}

#[test]
fn sans_override_le_joueur_n_est_pas_ralenti_par_le_lissage_de_position() {
    let mut r = renderer_lisse();
    r.apply(joueur(-1.0));
    // Seul le lissage de gain (3 ms = 144 frames) joue : établi bien avant 20 ms.
    let gauche = canal_gauche(&mut r, 960);
    assert!(
        (gauche[720] - GREEN).abs() <= 0.01 * HEADROOM,
        "{}",
        gauche[720]
    );
}

#[test]
fn une_cible_non_finie_est_ignoree_et_une_cible_hors_bornes_est_bornee() {
    let mut r = renderer_net();
    r.apply(forcer(OverrideSource::Centre, Some(f32::NAN)));
    assert_eq!(r.snapshot().crossfader_override, None, "NaN ignoré");
    r.apply(forcer(OverrideSource::Centre, Some(-5.0)));
    assert!(proche(sortie(&mut r, 4), GREEN), "cible bornée à −1");
}
