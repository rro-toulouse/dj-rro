//! Seam : Song Position corrigée de la latence de sortie annoncée par le backend (PRD M1, CA-12).

use rro_core::ports::{AudioBackend, BackendError};
use rro_core::{Mix, Renderer, RendererConfig, Stem, TransportCommand, TransportState};

const PREROLL: i64 = 100;
const LATENCE: i64 = 37;

/// Backend de test : annonce `LATENCE` frames de latence et rend à la demande.
struct BackendLatent {
    renderer: Option<Renderer>,
}

impl AudioBackend for BackendLatent {
    fn output_latency_frames(&self) -> i64 {
        LATENCE
    }

    fn start(&mut self, mut renderer: Renderer) -> Result<(), BackendError> {
        renderer.set_output_latency_frames(self.output_latency_frames());
        self.renderer = Some(renderer);
        Ok(())
    }
}

fn demarre() -> BackendLatent {
    let stem = || Stem::from_interleaved(vec![0.5; 1_000 * 2]);
    let mut renderer = Renderer::new(RendererConfig {
        preroll_frames: PREROLL,
        ..RendererConfig::default()
    });
    renderer.load(Mix::new(stem(), stem(), stem()));
    renderer.apply(TransportCommand::Play);
    let mut backend = BackendLatent { renderer: None };
    backend.start(renderer).expect("démarrage");
    backend
}

#[test]
fn en_lecture_la_song_position_est_en_retard_de_la_latence_sur_la_position_rendue() {
    let mut backend = demarre();
    let renderer = backend.renderer.as_mut().unwrap();
    renderer.render(&mut vec![0.0; 500 * 2]);

    let snap = renderer.snapshot();
    assert_eq!(snap.state, TransportState::Playing);
    // Position rendue : −100 + 500 = 400 ; entendue : 400 − 37.
    assert_eq!(snap.song_position_frames, 400 - LATENCE);
}

#[test]
fn la_latence_ne_change_ni_le_pcm_ni_l_instant_de_fin() {
    let rendre = |latence: i64| {
        let stem = |v: f32| Stem::from_interleaved((0..200).map(|i| v * i as f32).collect());
        let mut renderer = Renderer::new(RendererConfig {
            preroll_frames: PREROLL,
            ..RendererConfig::default()
        });
        renderer.load(Mix::new(stem(0.001), stem(0.002), stem(0.003)));
        renderer.set_output_latency_frames(latence);
        renderer.apply(TransportCommand::Play);
        let mut out = vec![0.0; 300 * 2];
        renderer.render(&mut out);
        (out, renderer.snapshot().state)
    };
    assert_eq!(rendre(LATENCE), rendre(0));
    assert_eq!(rendre(LATENCE).1, TransportState::Ended);
}

#[test]
fn figee_la_song_position_ne_retranche_pas_la_latence() {
    let mut backend = demarre();
    let renderer = backend.renderer.as_mut().unwrap();
    // Lecture lancée : la première frame du Pré-roll n'est pas encore entendue, pas de borne à −Pré-roll.
    assert_eq!(renderer.snapshot().song_position_frames, -PREROLL - LATENCE);

    renderer.render(&mut vec![0.0; 500 * 2]);
    renderer.apply(TransportCommand::Pause);
    // En pause, la sortie est silencieuse : la dernière frame rendue (400) finit par être entendue.
    assert_eq!(renderer.snapshot().song_position_frames, 400);

    renderer.apply(TransportCommand::Play);
    renderer.render(&mut vec![0.0; 100 * 2]);
    assert_eq!(renderer.snapshot().song_position_frames, 500 - LATENCE);
}
