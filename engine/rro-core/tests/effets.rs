//! Seam : port `Effect`, banque d'effets et logique du moteur (PRD M5b, #101, CA-2, CA-3), avec de
//! faux effets : un gain égal au paramètre (qui compte ses `reset`), et un effet qui coupe le son.
//!
//! L'activation est réévaluée au début de chaque buffer ; un fondu de 5 ms (240 frames) se fait
//! entre le son traité et le son d'origine.

use std::f64::consts::TAU;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

use rro_core::{
    channel, channel_with_effects, Effect, EffectBank, EffectContext, EffectKind, EffectSlot,
    EffectsConfig, Lane, Mix, Renderer, RendererConfig, Stem, TempoMarker, Timeline,
    TransportCommand, TurntableState, Zone, ZoneKind,
};

const FRAMES: usize = 48_000;

/// Faux effet : multiplie le son par le paramètre, et compte ses `reset`.
struct Gain(Arc<AtomicUsize>);

impl Effect for Gain {
    fn process(&mut self, frame: [f32; 2], ctx: &EffectContext) -> [f32; 2] {
        frame.map(|s| s * ctx.param)
    }
    fn reset(&mut self) {
        self.0.fetch_add(1, Ordering::SeqCst);
    }
}

/// Faux effet : coupe le son.
struct Muet;

impl Effect for Muet {
    fn process(&mut self, _frame: [f32; 2], _ctx: &EffectContext) -> [f32; 2] {
        [0.0, 0.0]
    }
    fn reset(&mut self) {}
}

fn stereo(mono: &[f32]) -> Stem {
    Stem::from_interleaved(mono.iter().flat_map(|&s| [s, s]).collect())
}

fn constant(v: f32) -> Vec<f32> {
    vec![v; FRAMES]
}

fn sinus(f: f64) -> Vec<f32> {
    (0..FRAMES)
        .map(|n| (0.25 * (TAU * f * n as f64 / 48_000.0).sin()) as f32)
        .collect()
}

fn fx(effect: EffectKind, lane: Lane, all: bool, start: i64, end: i64) -> Zone {
    Zone {
        kind: ZoneKind::Effect { effect, all },
        lane,
        start,
        end,
    }
}

fn config(fade_s: f32) -> RendererConfig {
    RendererConfig {
        preroll_frames: 0,
        effects: EffectsConfig { fade_s },
        ..RendererConfig::default()
    }
}

/// Moteur en lecture sur un Mix (Green, Blue, Red), avec ou sans banque.
fn moteur(stems: [&[f32]; 3], zones: Vec<Zone>, bank: Option<EffectBank>, fade_s: f32) -> Renderer {
    let (mut controller, renderer) = match bank {
        Some(bank) => channel_with_effects(config(fade_s), bank),
        None => channel(config(fade_s)),
    };
    let mix = Mix::new(stereo(stems[0]), stereo(stems[1]), stereo(stems[2]))
        .with_timeline(Timeline::new(zones));
    controller.submit(mix).unwrap();
    controller.send(TransportCommand::Play).unwrap();
    renderer
}

/// Rend `frames` frames par buffers de 128 et renvoie le canal gauche.
fn rendre(renderer: &mut Renderer, frames: usize) -> Vec<f32> {
    let mut gauche = Vec::with_capacity(frames);
    let mut out = [0.0; 256];
    for _ in 0..frames / 128 {
        renderer.render(&mut out);
        gauche.extend(out.iter().step_by(2));
    }
    gauche
}

fn proche(a: f32, b: f32) -> bool {
    (a - b).abs() < 1e-6
}

// --- CA-3 : dial ------------------------------------------------------------------------------

fn dial(r: &mut Renderer, v: f32) -> f32 {
    r.apply(TurntableState {
        effects_dial: v,
        ..TurntableState::default()
    });
    r.snapshot().effects_param
}

#[test]
fn le_parametre_additionne_les_variations_du_dial_et_reste_borne() {
    let mut r = Renderer::new(RendererConfig::default());
    assert_eq!(r.snapshot().effects_param, 0.5);
    // Le premier état reçu ne sert que de référence.
    assert!(proche(dial(&mut r, 0.30), 0.5));
    assert!(proche(dial(&mut r, 0.40), 0.6));
    assert!(proche(dial(&mut r, 0.45), 0.65));
    // +0,4 : borné à 1.
    assert!(proche(dial(&mut r, 0.85), 1.0));
    assert!(proche(dial(&mut r, 0.95), 1.0));
}

#[test]
fn le_passage_de_1_a_0_du_dial_est_pris_par_le_plus_court_chemin() {
    let mut r = Renderer::new(RendererConfig::default());
    dial(&mut r, 0.95);
    // 0,95 → 0,05 : +0,1, pas −0,9.
    assert!(proche(dial(&mut r, 0.05), 0.6));
    // 0,05 → 0,65 : −0,4 (plus court que +0,6), puis 0,65 → 0,25 : −0,4, borné à 0.
    assert!(proche(dial(&mut r, 0.65), 0.2));
    assert!(proche(dial(&mut r, 0.25), 0.0));
}

// --- CA-2 : Zones, faux effets ----------------------------------------------------------------

fn banque_gain(slot: EffectSlot) -> (EffectBank, Arc<AtomicUsize>) {
    let resets = Arc::new(AtomicUsize::new(0));
    let mut bank = EffectBank::new();
    bank.set(slot, EffectKind::Filter, Box::new(Gain(resets.clone())));
    (bank, resets)
}

#[test]
fn dans_une_zone_de_lane_l_effet_traite_seulement_le_stem_de_sa_lane() {
    let (green, blue, red) = (constant(0.1), constant(0.02), constant(0.0));
    let zone = fx(EffectKind::Filter, Lane::Green, false, 1_280, 2_560);
    // Un gain sur Green et sur Blue : seule la Zone Green doit agir, le Blue reste intact.
    let (mut bank, _) = banque_gain(EffectSlot::Green);
    bank.set(
        EffectSlot::Blue,
        EffectKind::Filter,
        Box::new(Gain(Arc::new(AtomicUsize::new(0)))),
    );
    let mut r = moteur([&green, &blue, &red], vec![zone], Some(bank), 0.005);
    let sortie = rendre(&mut r, 3_840);
    let reference = rendre(
        &mut moteur([&green, &blue, &red], vec![], None, 0.005),
        3_840,
    );
    // Paramètre 0,5 : Green à moitié, Blue intact, une fois le fondu d'entrée fini.
    let attendu = reference[1_536] * (0.05 + 0.02) / 0.12;
    for (k, &v) in sortie.iter().enumerate().take(2_560).skip(1_536) {
        assert!(proche(v, attendu), "frame {k} : {v} au lieu de {attendu}");
    }
    // Avant la Zone, et après le fondu de sortie : identique au son d'origine.
    assert_eq!(sortie[..1_280], reference[..1_280]);
    assert_eq!(sortie[2_816..], reference[2_816..]);
}

#[test]
fn une_zone_all_traite_les_trois_stems() {
    let (green, blue, red) = (constant(0.1), constant(0.02), constant(0.04));
    let zone = fx(EffectKind::Filter, Lane::Red, true, 1_280, 2_560);
    let (bank, _) = banque_gain(EffectSlot::All);
    let mut r = moteur([&green, &blue, &red], vec![zone], Some(bank), 0.005);
    let sortie = rendre(&mut r, 2_560);
    let reference = rendre(
        &mut moteur([&green, &blue, &red], vec![], None, 0.005),
        2_560,
    );
    for (k, (&v, &r)) in sortie
        .iter()
        .zip(&reference)
        .enumerate()
        .take(2_560)
        .skip(1_536)
    {
        assert!(proche(v, r * 0.5), "frame {k}");
    }
}

#[test]
fn reset_est_appele_a_chaque_entree_de_zone() {
    let (green, blue, red) = (constant(0.1), constant(0.0), constant(0.0));
    let zones = vec![
        fx(EffectKind::Filter, Lane::Green, false, 1_280, 2_560),
        fx(EffectKind::Filter, Lane::Green, false, 3_840, 5_120),
    ];
    let (bank, resets) = banque_gain(EffectSlot::Green);
    let mut r = moteur([&green, &blue, &red], zones, Some(bank), 0.005);
    rendre(&mut r, 6_400);
    assert_eq!(resets.load(Ordering::SeqCst), 2);
}

#[test]
fn sans_banque_le_son_passe_sans_modification_meme_dans_une_zone() {
    let (green, blue, red) = (constant(0.1), constant(0.02), constant(0.0));
    let zone = fx(EffectKind::Filter, Lane::Green, false, 1_280, 2_560);
    let sortie = rendre(
        &mut moteur([&green, &blue, &red], vec![zone], None, 0.005),
        3_840,
    );
    let reference = rendre(
        &mut moteur([&green, &blue, &red], vec![], None, 0.005),
        3_840,
    );
    assert_eq!(sortie, reference);
}

#[test]
fn l_entree_et_la_sortie_de_zone_ne_cliquent_pas() {
    let ecart_max = |s: &[f32]| {
        s.windows(2)
            .map(|w| (w[1] - w[0]).abs())
            .fold(0.0, f32::max)
    };
    let (green, silence) = (sinus(440.0), constant(0.0));
    // Entrée et sortie là où le sinus est à sa crête (−1 et +1).
    let zone = || fx(EffectKind::Filter, Lane::Green, false, 17_536, 30_464);
    let muet = || {
        let mut bank = EffectBank::new();
        bank.set(EffectSlot::Green, EffectKind::Filter, Box::new(Muet));
        bank
    };
    let libre = ecart_max(&rendre(
        &mut moteur([&green, &silence, &silence], vec![], None, 0.005),
        38_400,
    ));
    let avec_fondu = rendre(
        &mut moteur(
            [&green, &silence, &silence],
            vec![zone()],
            Some(muet()),
            0.005,
        ),
        38_400,
    );
    assert!(
        ecart_max(&avec_fondu) <= libre * 1.1,
        "écart {} > {libre} × 1,1",
        ecart_max(&avec_fondu)
    );
    // Témoin : sans fondu, couper le son à la crête saute de toute l'amplitude.
    let sans_fondu = rendre(
        &mut moteur(
            [&green, &silence, &silence],
            vec![zone()],
            Some(muet()),
            0.0,
        ),
        38_400,
    );
    assert!(
        ecart_max(&sans_fondu) > libre * 3.0,
        "écart {}",
        ecart_max(&sans_fondu)
    );
}

// --- Contexte : position dans la Beat Grid (#103) ---------------------------------------------

/// Contextes vus : Song Position et `beat_offset` de chaque frame traitée.
type Vus = Arc<std::sync::Mutex<Vec<(i64, Option<f64>)>>>;

/// Faux effet : note la Song Position et `beat_offset` de chaque frame qu'il traite.
struct Espion(Vus);

impl Effect for Espion {
    fn process(&mut self, frame: [f32; 2], ctx: &EffectContext) -> [f32; 2] {
        self.0
            .lock()
            .unwrap()
            .push((ctx.song_position, ctx.beat_offset));
        frame
    }
    fn reset(&mut self) {}
}

fn contextes(timeline: Timeline) -> Vec<(i64, Option<f64>)> {
    let vus = Arc::new(std::sync::Mutex::new(Vec::new()));
    let mut bank = EffectBank::new();
    bank.set(
        EffectSlot::Green,
        EffectKind::BeatRoll,
        Box::new(Espion(vus.clone())),
    );
    let (mut controller, mut renderer) = channel_with_effects(config(0.0), bank);
    let son = constant(0.1);
    let mix = Mix::new(stereo(&son), stereo(&son), stereo(&son)).with_timeline(timeline);
    controller.submit(mix).unwrap();
    controller.send(TransportCommand::Play).unwrap();
    rendre(&mut renderer, 7_680);
    let vus = vus.lock().unwrap().clone();
    vus
}

#[test]
fn l_effet_recoit_le_decalage_depuis_le_dernier_temps_de_la_grille() {
    let zone = fx(EffectKind::BeatRoll, Lane::Green, false, 0, 7_680);
    let timeline = Timeline::new(vec![zone]).with_tempo_markers(vec![
        TempoMarker {
            start: 100,
            beat_frames: 1_000.0,
        },
        TempoMarker {
            start: 5_000,
            beat_frames: 750.0,
        },
    ]);
    let vus = contextes(timeline);
    let a = |p: i64| vus.iter().find(|(q, _)| *q == p).expect("position vue").1;
    // Le premier Marker se prolonge avant son début.
    assert_eq!(a(0), Some(900.0));
    assert_eq!(a(99), Some(999.0));
    assert_eq!(a(100), Some(0.0));
    assert_eq!(a(2_345), Some(245.0));
    assert_eq!(a(4_999), Some(899.0));
    // Le second Marker règne à partir de 5 000.
    assert_eq!(a(5_000), Some(0.0));
    assert_eq!(a(5_800), Some(50.0));
}

#[test]
fn sans_marker_de_tempo_l_effet_ne_recoit_aucun_decalage() {
    let zone = fx(EffectKind::BeatRoll, Lane::Green, false, 0, 7_680);
    let vus = contextes(Timeline::new(vec![zone]));
    assert!(!vus.is_empty());
    assert!(vus.iter().all(|(_, o)| o.is_none()));
}
