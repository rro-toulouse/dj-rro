//! Seam : `CpalBackend` sur la sortie audio par défaut (PRD M1, CA-18).
//!
//! Ouvre un vrai périphérique : ignoré en CI, à lancer à la main :
//! `cargo nextest run -p rro-adapters --features cpal --run-ignored only -E 'binary(cpal_sortie)'`
#![cfg(feature = "cpal")]

use std::path::PathBuf;
use std::time::Duration;

use rro_adapters::{CpalBackend, NativeMixSource, SymphoniaDecoder};
use rro_core::ports::{AudioBackend, MixSource};
use rro_core::{channel, RendererConfig, TransportCommand, TransportState};

#[test]
#[ignore = "ouvre la sortie audio par défaut"]
fn cpal_rend_le_mix_de_reference_sur_la_sortie_par_defaut() {
    let mix = NativeMixSource::new(SymphoniaDecoder)
        .load(
            &PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../tests/golden/mixes/sinus-3-lanes"),
            None,
        )
        .expect("chargement");
    let (mut controller, renderer) = channel(RendererConfig::default());
    controller.submit(mix).unwrap();
    controller.send(TransportCommand::Play).unwrap();

    let mut backend = CpalBackend::new();
    backend
        .start(renderer)
        .expect("ouverture de la sortie audio");
    std::thread::sleep(Duration::from_millis(500));

    let snap = controller.snapshot();
    assert_eq!(snap.state, TransportState::Playing);
    assert!(
        snap.output_clock_frames >= 12_000,
        "Output Clock trop lente : {} frames en 0,5 s",
        snap.output_clock_frames
    );
    let buffer = backend.buffer_frames().expect("au moins un callback");
    println!(
        "Fixed(128) accepté : {:?}, buffer obtenu : {buffer} frames, latence annoncée : {} frames",
        backend.fixed_buffer_accepted(),
        backend.output_latency_frames()
    );
}
