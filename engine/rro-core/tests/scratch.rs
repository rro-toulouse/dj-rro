//! Seam : Scratch en varispeed dans le `Renderer` (PRD M4, #70 : CA-4, CA-5, CA-6, CA-8).
//!
//! Mix synthétique sans Pré-roll : Green = rampe (`n × 1e-4`) ou sinus, Blue et Red silencieux.
//! Une rampe est reproduite exactement par l'interpolation Hermite cubique : à une position
//! fractionnaire `p`, la valeur attendue est `p × 1e-4`. La référence de gain est un rendu du même
//! Mix sans Scratch (Deck en `Play`), qui donne `stem × gain` frame à frame.

use std::f64::consts::TAU;

use rro_core::{
    buttons, DeckMode, Lane, Mix, Renderer, RendererConfig, ScratchConfig, Stem, Timeline,
    TransportCommand, TurntableState, Zone, ZoneKind,
};

const FRAMES: usize = 4_800;
const PENTE: f32 = 1e-4;
/// Platter Speed de référence : celle de la configuration par défaut.
fn reference_speed() -> f32 {
    ScratchConfig::default().reference_speed
}

fn rampe() -> Vec<f32> {
    (0..FRAMES).map(|n| n as f32 * PENTE).collect()
}

fn sinus() -> Vec<f32> {
    (0..FRAMES)
        .map(|n| (0.25 * (TAU * 440.0 * n as f64 / 48_000.0).sin()) as f32)
        .collect()
}

fn stereo(mono: &[f32]) -> Stem {
    Stem::from_interleaved(mono.iter().flat_map(|&s| [s, s]).collect())
}

fn zone(lane: Lane, start: i64, end: i64) -> Zone {
    Zone {
        kind: ZoneKind::Scratch,
        lane,
        start,
        end,
    }
}

fn renderer(green: &[f32], zones: Vec<Zone>, smoothing_s: f32) -> Renderer {
    let silence = || stereo(&vec![0.0; FRAMES]);
    let mut renderer = Renderer::new(RendererConfig {
        preroll_frames: 0,
        scratch: ScratchConfig {
            smoothing_s,
            ..ScratchConfig::default()
        },
        ..RendererConfig::default()
    });
    renderer
        .load(Mix::new(stereo(green), silence(), silence()).with_timeline(Timeline::new(zones)));
    renderer
}

fn input(platter_speed: f32, boutons: u32) -> TurntableState {
    TurntableState {
        platter_speed,
        buttons: boutons,
        ..TurntableState::default()
    }
}

/// Rend `frames` frames par buffers de 128 et renvoie le canal gauche.
fn rendre(renderer: &mut Renderer, frames: usize) -> Vec<f32> {
    let mut gauche = Vec::with_capacity(frames);
    let mut out = vec![0.0; 256];
    for _ in 0..frames / 128 {
        renderer.render(&mut out);
        gauche.extend(out.iter().step_by(2));
    }
    gauche
}

/// Rendu de référence : lecture en `Play` depuis `seek`, sans aucun input.
fn reference(green: &[f32], seek: i64, frames: usize) -> Vec<f32> {
    let mut r = renderer(green, vec![], 0.0);
    r.apply(TransportCommand::Seek(seek));
    r.apply(TransportCommand::Play);
    rendre(&mut r, frames)
}

/// Gain total Green → sortie, mesuré sur la référence (Crossfader au centre, master bus).
fn gain() -> f32 {
    let sortie = reference(&rampe(), 0, 128);
    sortie[100] / (100.0 * PENTE)
}

// --- CA-4 : lecture ---------------------------------------------------------------------------

#[test]
fn a_vitesse_1_le_scratch_rend_exactement_le_stem() {
    let mut r = renderer(&rampe(), vec![zone(Lane::Green, 0, FRAMES as i64)], 0.0);
    r.apply(TransportCommand::Play);
    r.apply(input(reference_speed(), buttons::GREEN));
    let sortie = rendre(&mut r, 2_048);
    assert_eq!(r.snapshot().green_deck.mode, DeckMode::Scratch);
    assert_eq!(sortie, reference(&rampe(), 0, 2_048));
}

#[test]
fn a_demi_vitesse_le_stem_est_lu_aux_positions_fractionnaires() {
    let mut r = renderer(&rampe(), vec![zone(Lane::Green, 0, FRAMES as i64)], 0.0);
    r.apply(TransportCommand::Seek(1_000));
    r.apply(TransportCommand::Play);
    r.apply(input(reference_speed() / 2.0, buttons::GREEN));
    let sortie = rendre(&mut r, 1_024);
    let g = gain();
    for (k, &s) in sortie.iter().enumerate() {
        let attendu = (1_000.0 + k as f32 * 0.5) * PENTE * g;
        assert!(
            (s - attendu).abs() < 1e-6,
            "frame {k} : {s} au lieu de {attendu}"
        );
    }
}

#[test]
fn a_vitesse_moins_1_le_stem_est_lu_a_l_envers_puis_silence_avant_son_debut() {
    let mut r = renderer(&rampe(), vec![zone(Lane::Green, 0, FRAMES as i64)], 0.0);
    r.apply(TransportCommand::Seek(1_000));
    r.apply(TransportCommand::Play);
    r.apply(input(-reference_speed(), buttons::GREEN));
    let sortie = rendre(&mut r, 1_536);
    let g = gain();
    // Intérieur du Stem : rampe descendante (les deux premières frames ont un voisin hors Stem).
    for (k, &s) in sortie.iter().enumerate().take(998) {
        let attendu = (1_000 - k as i64) as f32 * PENTE * g;
        assert!(
            (s - attendu).abs() < 1e-6,
            "frame {k} : {s} au lieu de {attendu}"
        );
    }
    // Avant le début du Stem : silence.
    assert!(sortie[1_003..].iter().all(|&s| s == 0.0));
}

// --- CA-5 : condition -------------------------------------------------------------------------

#[test]
fn hors_scratch_la_platter_speed_ne_change_pas_l_audio() {
    let zones = || vec![zone(Lane::Green, 1_024, 3_072), zone(Lane::Blue, 0, 4_096)];
    let attendu = reference(&sinus(), 0, 4_096);
    for (contexte, debut_input, boutons) in [
        ("bouton Green hors de la Zone Green", 3_072, buttons::GREEN),
        ("Zone Green sans bouton", 0, 0),
        ("bouton Red dans la Zone Green", 0, buttons::RED),
        (
            "bouton Blue dans une Zone Blue : Green non concerné",
            0,
            buttons::BLUE,
        ),
    ] {
        let mut r = renderer(&sinus(), zones(), 0.0);
        r.apply(TransportCommand::Play);
        let mut sortie = rendre(&mut r, debut_input);
        r.apply(input(0.0, boutons));
        sortie.extend(rendre(&mut r, 4_096 - debut_input));
        assert_eq!(r.snapshot().green_deck.mode, DeckMode::Play, "{contexte}");
        assert_eq!(sortie, attendu, "{contexte}");
    }
}

#[test]
fn le_scratch_s_engage_dans_la_zone_bouton_maintenu_et_se_termine_avec_elle() {
    let mut r = renderer(&sinus(), vec![zone(Lane::Green, 1_024, 2_048)], 0.0);
    r.apply(TransportCommand::Play);
    r.apply(input(0.0, buttons::GREEN));
    rendre(&mut r, 1_024);
    // Bouton déjà maintenu à l'entrée de la Zone : pas encore de Scratch avant elle.
    assert_eq!(r.snapshot().green_deck.mode, DeckMode::Play);
    rendre(&mut r, 512);
    let snap = r.snapshot();
    assert_eq!(snap.green_deck.mode, DeckMode::Scratch);
    assert_eq!(snap.blue_deck.mode, DeckMode::Play);
    // Platine immobile, sans lissage : le Deck reste à l'entrée de la Zone.
    assert_eq!(snap.green_deck.position_frames, 1_024.0);
    // La condition est évaluée au début de chaque buffer : la sortie se voit au premier buffer
    // qui commence à la fin de la Zone (2 048), donc après 2 176 frames.
    rendre(&mut r, 640);
    let snap = r.snapshot();
    assert_eq!(snap.green_deck.mode, DeckMode::Play);
    assert_eq!(
        snap.green_deck.position_frames,
        snap.song_position_frames as f64
    );
}

#[test]
fn relacher_le_bouton_termine_le_scratch() {
    let mut r = renderer(&sinus(), vec![zone(Lane::Green, 0, FRAMES as i64)], 0.0);
    r.apply(TransportCommand::Play);
    r.apply(input(0.0, buttons::GREEN));
    rendre(&mut r, 512);
    assert_eq!(r.snapshot().green_deck.mode, DeckMode::Scratch);
    r.apply(input(0.0, 0));
    rendre(&mut r, 128);
    let snap = r.snapshot();
    assert_eq!(snap.green_deck.mode, DeckMode::Play);
    assert_eq!(
        snap.green_deck.position_frames,
        snap.song_position_frames as f64
    );
}

// --- CA-6 : lissage ---------------------------------------------------------------------------

#[test]
fn la_vitesse_atteint_63_pour_cent_de_la_cible_en_10_ms() {
    let mut r = renderer(&sinus(), vec![zone(Lane::Green, 0, FRAMES as i64)], 0.010);
    r.apply(TransportCommand::Play);
    r.apply(input(0.0, buttons::GREEN));
    let mut precedente = 1.0;
    // 480 frames = 10 ms : 3 buffers de 128 et 96 frames.
    for _ in 0..3 {
        rendre(&mut r, 128);
        let rate = r.snapshot().green_deck.rate;
        assert!(
            rate < precedente && rate > 0.0,
            "vitesse {rate} après {precedente}"
        );
        precedente = rate;
    }
    let mut out = vec![0.0; 96 * 2];
    r.render(&mut out);
    let rate = r.snapshot().green_deck.rate;
    // 1 → 0 : il reste e⁻¹ ≈ 0,368 de la vitesse de départ.
    assert!(
        (rate - (-1.0f64).exp()).abs() < 0.01,
        "vitesse {rate} après 10 ms"
    );
}

#[test]
fn entrer_dans_le_scratch_platine_immobile_ne_clique_pas() {
    let ecart_max = |s: &[f32]| {
        s.windows(2)
            .map(|w| (w[1] - w[0]).abs())
            .fold(0.0, f32::max)
    };
    let libre = ecart_max(&reference(&sinus(), 0, 2_048));
    let mut r = renderer(&sinus(), vec![zone(Lane::Green, 0, FRAMES as i64)], 0.010);
    r.apply(TransportCommand::Play);
    let mut sortie = rendre(&mut r, 512);
    r.apply(input(0.0, buttons::GREEN));
    sortie.extend(rendre(&mut r, 1_536));
    assert!(
        ecart_max(&sortie) <= libre * 1.001,
        "écart {} > {libre}",
        ecart_max(&sortie)
    );
}

// --- CA-8 : latence ---------------------------------------------------------------------------

#[test]
fn un_etat_recu_est_entendu_des_le_buffer_suivant() {
    let mut r = renderer(&sinus(), vec![zone(Lane::Green, 0, FRAMES as i64)], 0.0);
    r.apply(TransportCommand::Play);
    rendre(&mut r, 256);
    r.apply(input(0.0, buttons::GREEN));
    rendre(&mut r, 128);
    let snap = r.snapshot();
    assert_eq!(snap.green_deck.mode, DeckMode::Scratch);
    assert_eq!(snap.green_deck.position_frames, 256.0);
    assert_eq!(snap.song_position_frames, 384);
}

// --- CA-7 : sortie du Scratch par fondu (#71) ----------------------------------------------------

fn renderer_fondu(green: &[f32], zones: Vec<Zone>, exit_fade_s: f32) -> Renderer {
    let silence = || stereo(&vec![0.0; FRAMES]);
    let mut renderer = Renderer::new(RendererConfig {
        preroll_frames: 0,
        scratch: ScratchConfig {
            smoothing_s: 0.0,
            exit_fade_s,
            ..ScratchConfig::default()
        },
        ..RendererConfig::default()
    });
    renderer
        .load(Mix::new(stereo(green), silence(), silence()).with_timeline(Timeline::new(zones)));
    renderer
}

fn ecart_max(s: &[f32]) -> f32 {
    s.windows(2)
        .map(|w| (w[1] - w[0]).abs())
        .fold(0.0, f32::max)
}

/// Fige le Deck Green près d'une crête du sinus (frame 27), puis le libère 640 frames plus loin,
/// à une phase éloignée : sans fondu, la sortie saute.
fn sortie_par(relachement: bool, exit_fade_s: f32) -> Vec<f32> {
    let fin_zone = if relachement { FRAMES as i64 } else { 27 + 640 };
    let mut r = renderer_fondu(&sinus(), vec![zone(Lane::Green, 0, fin_zone)], exit_fade_s);
    r.apply(TransportCommand::Seek(27));
    r.apply(TransportCommand::Play);
    r.apply(input(0.0, buttons::GREEN));
    let mut sortie = rendre(&mut r, 640);
    assert_eq!(r.snapshot().green_deck.mode, DeckMode::Scratch);
    if relachement {
        r.apply(input(0.0, 0));
    }
    sortie.extend(rendre(&mut r, 1_024));
    assert_eq!(r.snapshot().green_deck.mode, DeckMode::Play);
    sortie
}

#[test]
fn la_sortie_par_relachement_ou_fin_de_zone_ne_clique_pas() {
    let libre = ecart_max(&reference(&sinus(), 0, 2_048));
    for relachement in [true, false] {
        let sortie = sortie_par(relachement, 0.005);
        // Le fondu ajoute au plus l'écart entre les deux têtes réparti sur 240 frames.
        assert!(
            ecart_max(&sortie) <= libre * 1.25,
            "relâchement {relachement} : écart {} > {libre} × 1,25",
            ecart_max(&sortie)
        );
    }
}

#[test]
fn sans_fondu_la_sortie_saute_a_la_song_position() {
    let libre = ecart_max(&reference(&sinus(), 0, 2_048));
    let sortie = sortie_par(true, 0.0);
    // Témoin de sensibilité du test précédent : le saut dépasse largement la pente du sinus.
    assert!(
        ecart_max(&sortie) > libre * 3.0,
        "écart {}",
        ecart_max(&sortie)
    );
    // Dès la première frame après la sortie, c'est la lecture normale.
    assert_eq!(sortie[640..], reference(&sinus(), 27, 1_664)[640..]);
}

#[test]
fn le_fondu_dure_5_ms_puis_la_lecture_normale_reprend_exactement() {
    let mut r = renderer_fondu(&rampe(), vec![zone(Lane::Green, 0, FRAMES as i64)], 0.005);
    r.apply(TransportCommand::Seek(1_000));
    r.apply(TransportCommand::Play);
    r.apply(input(0.0, buttons::GREEN));
    let mut sortie = rendre(&mut r, 256);
    r.apply(input(0.0, 0));
    sortie.extend(rendre(&mut r, 768));
    // Dès la sortie, le snapshot publie la tête à la Song Position.
    let snap = r.snapshot();
    assert_eq!(snap.green_deck.mode, DeckMode::Play);
    assert_eq!(
        snap.green_deck.position_frames,
        snap.song_position_frames as f64
    );

    let attendu = reference(&rampe(), 1_000, 1_024);
    // 240 frames de fondu (5 ms) : la sortie diffère de la lecture normale…
    for k in 256..256 + 240 {
        assert_ne!(sortie[k], attendu[k], "frame {k} : fondu terminé trop tôt");
    }
    // … puis lui est identique.
    assert_eq!(sortie[256 + 240..], attendu[256 + 240..]);
}
