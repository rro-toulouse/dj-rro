//! Seam : `Renderer` piloté par la commande `Input` (PRD M2, CA-2, CA-3, CA-7).

use rro_core::{channel, Mix, Renderer, RendererConfig, Stem, TransportCommand, TurntableState};

/// −6 dB de headroom du master bus.
const HEADROOM: f32 = 0.501_187_2;
const GREEN: f32 = 0.1;
const BLUE: f32 = 0.2;
const RED: f32 = 0.4;

fn mix(frames: usize) -> Mix {
    let stem = |v: f32| Stem::from_interleaved(vec![v; frames * 2]);
    Mix::new(stem(GREEN), stem(BLUE), stem(RED))
}

fn config() -> RendererConfig {
    RendererConfig {
        preroll_frames: 0,
        ..RendererConfig::default()
    }
}

fn fader(x: f32) -> TurntableState {
    TurntableState {
        crossfader: x,
        ..TurntableState::default()
    }
}

/// Rend `frames` frames et renvoie le canal gauche.
fn rendre(renderer: &mut Renderer, frames: usize) -> Vec<f32> {
    let mut out = vec![0.0; frames * 2];
    renderer.render(&mut out);
    out.iter().step_by(2).copied().collect()
}

fn proche(a: f32, b: f32) -> bool {
    (a - b).abs() < 1e-5
}

#[test]
fn a_fond_vers_green_le_blue_est_coupe_et_le_red_reste_a_gain_unite() {
    let mut renderer = Renderer::new(config());
    renderer.load(mix(48_000));
    renderer.apply(TransportCommand::Play);
    renderer.apply(fader(-1.0));
    // Après 100 ms, le lissage de 3 ms est établi.
    let gauche = rendre(&mut renderer, 4_800);
    let fin = *gauche.last().unwrap();
    assert!(proche(fin, (GREEN + RED) * HEADROOM), "sortie {fin}");
}

#[test]
fn a_fond_vers_blue_le_green_est_coupe_et_le_red_reste_a_gain_unite() {
    let mut renderer = Renderer::new(config());
    renderer.load(mix(48_000));
    renderer.apply(TransportCommand::Play);
    renderer.apply(fader(1.0));
    let fin = *rendre(&mut renderer, 4_800).last().unwrap();
    assert!(proche(fin, (BLUE + RED) * HEADROOM), "sortie {fin}");
}

#[test]
fn au_centre_le_son_est_celui_de_m1() {
    let mut renderer = Renderer::new(config());
    renderer.load(mix(48_000));
    renderer.apply(TransportCommand::Play);
    let gauche = rendre(&mut renderer, 10);
    assert!(gauche
        .iter()
        .all(|&s| proche(s, (GREEN + BLUE + RED) * HEADROOM)));
}

/// Stems Green et Blue à ±1, Red nul : la sortie ne dépend que des gains.
fn mix_gains(frames: usize) -> Mix {
    let stem = |v: f32| Stem::from_interleaved(vec![v; frames * 2]);
    Mix::new(stem(1.0), stem(-1.0), stem(0.0))
}

#[test]
fn un_saut_du_fader_de_moins_un_a_plus_un_ne_fait_pas_de_clic() {
    let mut renderer = Renderer::new(config());
    renderer.load(mix_gains(48_000));
    renderer.apply(TransportCommand::Play);
    renderer.apply(fader(-1.0));
    let avant = rendre(&mut renderer, 4_800);
    renderer.apply(fader(1.0));
    let gauche = rendre(&mut renderer, 4_800);

    // Sans lissage, la sortie sauterait de 2 × HEADROOM ≈ 1,0 en une frame, à la jonction des
    // deux buffers : la comparaison inclut le dernier échantillon d'avant le saut.
    let continu: Vec<f32> = std::iter::once(*avant.last().unwrap())
        .chain(gauche.iter().copied())
        .collect();
    let pire = continu
        .windows(2)
        .map(|w| (w[1] - w[0]).abs())
        .fold(0.0f32, f32::max);
    assert!(
        pire < 0.01,
        "écart maximal entre deux échantillons : {pire}"
    );

    // Constante de 3 ms = 144 frames : 99 % de la cible avant 5 constantes (720 frames).
    let cible = -HEADROOM;
    assert!(
        (gauche[720] - cible).abs() <= 0.01 * 2.0 * HEADROOM,
        "à 5 τ : {} pour une cible de {cible}",
        gauche[720]
    );
}

#[test]
fn un_input_envoye_par_le_controller_s_applique_au_debut_du_buffer_suivant() {
    let (mut controller, mut renderer) = channel(RendererConfig {
        crossfader: rro_core::CrossfaderConfig {
            gain_smoothing_s: 0.0,
            ..Default::default()
        },
        ..config()
    });
    renderer.load(mix(48_000));
    renderer.apply(TransportCommand::Play);
    controller.send(fader(-1.0)).unwrap();
    // Le dernier état l'emporte, et les champs réservés sont ignorés sans erreur.
    controller
        .send(TurntableState {
            crossfader: 1.0,
            platter_speed: 12.0,
            buttons: 0xFF,
            effects_dial: 0.7,
            timestamp_us: 123,
        })
        .unwrap();
    let gauche = rendre(&mut renderer, 4);
    assert!(
        gauche.iter().all(|&s| proche(s, (BLUE + RED) * HEADROOM)),
        "{gauche:?}"
    );
}

#[test]
fn une_position_hors_bornes_est_bornee_et_une_valeur_non_finie_ignoree() {
    let config_net = RendererConfig {
        crossfader: rro_core::CrossfaderConfig {
            gain_smoothing_s: 0.0,
            ..Default::default()
        },
        ..config()
    };
    let mut renderer = Renderer::new(config_net);
    renderer.load(mix(48_000));
    renderer.apply(TransportCommand::Play);
    renderer.apply(fader(-7.0));
    let borne = rendre(&mut renderer, 2);
    assert!(proche(borne[1], (GREEN + RED) * HEADROOM));
    renderer.apply(fader(f32::NAN));
    let apres_nan = rendre(&mut renderer, 2);
    assert!(
        proche(apres_nan[1], (GREEN + RED) * HEADROOM),
        "NaN doit être ignoré"
    );
}
