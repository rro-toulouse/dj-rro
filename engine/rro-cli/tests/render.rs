//! Seam : binaire `rro-cli render` (PRD M1, CA-21).

use std::path::PathBuf;
use std::process::Command;

use rro_adapters::{wav, NativeMixSource, OfflineBackend, Script, SymphoniaDecoder};
use rro_core::ports::{AudioBackend, MixSource};
use rro_core::{Renderer, RendererConfig, TransportCommand};

fn mix_de_reference() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../tests/golden/mixes/sinus-3-lanes")
}

fn sortie_temporaire(nom: &str) -> PathBuf {
    let dossier = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join("rro-cli-render");
    std::fs::create_dir_all(&dossier).unwrap();
    let chemin = dossier.join(nom);
    let _ = std::fs::remove_file(&chemin);
    chemin
}

fn rendu_offline() -> Vec<f32> {
    let mix = NativeMixSource::new(SymphoniaDecoder)
        .load(&mix_de_reference(), None)
        .unwrap();
    let mut renderer = Renderer::new(RendererConfig::default());
    renderer.load(mix);
    renderer.apply(TransportCommand::Play);
    let mut backend = OfflineBackend::new(128);
    backend.start(renderer).unwrap();
    backend.render_until_ended(60 * 48_000).unwrap()
}

#[test]
fn render_ecrit_le_meme_wav_que_le_backend_offline() {
    let sortie = sortie_temporaire("sinus-3-lanes.wav");
    let statut = Command::new(env!("CARGO_BIN_EXE_rro-cli"))
        .arg("render")
        .arg(mix_de_reference())
        .arg("-o")
        .arg(&sortie)
        .status()
        .expect("lancement de rro-cli");
    assert!(statut.success(), "rro-cli render a échoué : {statut}");

    let ecrit = wav::read(&sortie).expect("lecture du WAV écrit");
    assert!(ecrit == rendu_offline(), "le WAV diffère du rendu offline");
}

#[test]
fn render_d_un_mix_absent_echoue_avec_un_message() {
    let sortie = Command::new(env!("CARGO_BIN_EXE_rro-cli"))
        .args(["render", "mix-inexistant", "-o"])
        .arg(sortie_temporaire("absent.wav"))
        .output()
        .expect("lancement de rro-cli");
    assert!(!sortie.status.success());
    let erreur = String::from_utf8_lossy(&sortie.stderr);
    assert!(erreur.contains("mix-inexistant"), "stderr : {erreur}");
}

fn script_transport() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../tests/golden/transport/script.json")
}

#[test]
fn render_avec_script_ecrit_le_meme_wav_que_render_script() {
    let sortie = sortie_temporaire("transport.wav");
    let statut = Command::new(env!("CARGO_BIN_EXE_rro-cli"))
        .arg("render")
        .arg(mix_de_reference())
        .arg("-o")
        .arg(&sortie)
        .arg("--script")
        .arg(script_transport())
        .status()
        .expect("lancement de rro-cli");
    assert!(
        statut.success(),
        "rro-cli render --script a échoué : {statut}"
    );

    let mix = NativeMixSource::new(SymphoniaDecoder)
        .load(&mix_de_reference(), None)
        .unwrap();
    let script = Script::parse(&std::fs::read_to_string(script_transport()).unwrap()).unwrap();
    let mut renderer = Renderer::new(RendererConfig::default());
    renderer.load(mix);
    let mut backend = OfflineBackend::new(128);
    backend.start(renderer).unwrap();
    let attendu = backend.render_script(&script, 60 * 48_000).unwrap();

    let ecrit = wav::read(&sortie).expect("lecture du WAV écrit");
    assert!(ecrit == attendu, "le WAV diffère du rendu du script");
}
