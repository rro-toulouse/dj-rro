//! Seam : l'API C de `rro-web`, en natif, sur les scénarios golden (PRD M12, CA-2 côté Rust).
//! La façade doit rendre exactement ce que rend `OfflineBackend` : mêmes golden WAV, même
//! tolérance.

mod common;

use common::{golden_dir, Moteur};
use rro_adapters::{golden, wav, Script};
use rro_web::CommandMessage;

/// Compare `rendu` au golden `scenario`.
fn assert_golden(scenario: &str, rendu: &[f32]) {
    let attendu = wav::read(&golden_dir().join(scenario).join("expected.wav")).expect("golden");
    if let Err(ecart) = golden::compare(rendu, &attendu) {
        panic!("golden {scenario} : {ecart}");
    }
}

#[test]
fn play_to_end() {
    let mut moteur = Moteur::new();
    moteur
        .charger_dossier(&golden_dir().join("mixes/sinus-3-lanes"), 0)
        .expect("chargement");
    assert_eq!(moteur.soumettre(&[CommandMessage::play(0.0)]), 0);

    let rendu = moteur.rendre_jusqu_a_la_fin(60 * 48_000);

    assert_golden("play-to-end", &rendu);
}

/// Rejoue le script du golden `scenario` sur le Mix `mix`, avec le Chart de `difficulty`
/// (0 : sans Chart) : tout le script est versé dans le tampon d'attente avant le rendu.
fn rejouer(scenario: &str, mix: &str, difficulty: u32) {
    let script = Script::parse(
        &std::fs::read_to_string(golden_dir().join(scenario).join("script.json")).expect("script"),
    )
    .expect("script valide");
    let commandes: Vec<CommandMessage> = script
        .commands()
        .iter()
        .map(|s| CommandMessage::from_command(s.at, s.command))
        .collect();
    let mut moteur = Moteur::new();
    moteur
        .charger_dossier(&golden_dir().join("mixes").join(mix), difficulty)
        .expect("chargement");
    assert_eq!(moteur.soumettre(&commandes), 0, "commandes refusées");

    let rendu = moteur.rendre_jusqu_a_la_fin(60 * 48_000);

    assert_golden(scenario, &rendu);
}

const EXPERT: u32 = 5;

#[test]
fn crossfade() {
    rejouer("crossfade", "sinus-3-lanes", 0);
}

#[test]
fn crossfade_override() {
    rejouer("crossfade-override", "sinus-3-lanes", 0);
}

#[test]
fn transport() {
    rejouer("transport", "sinus-3-lanes", 0);
}

#[test]
fn euphoria() {
    rejouer("euphoria", "chart", EXPERT);
}

#[test]
fn rewind() {
    rejouer("rewind", "chart", EXPERT);
}

#[test]
fn scratch() {
    rejouer("scratch", "scratch", EXPERT);
}

#[test]
fn fx_filter() {
    rejouer("fx-filter", "fx", EXPERT);
}

#[test]
fn fx_beatroll() {
    rejouer("fx-beatroll", "fx", EXPERT);
}

#[test]
fn fx_delay() {
    rejouer("fx-delay", "fx", EXPERT);
}

#[test]
fn sampler() {
    rejouer("sampler", "fx", EXPERT);
}
