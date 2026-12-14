//! Seam : le journal des commandes appliquées (PRD M16, ticket 2bis). Chaque commande appliquée
//! par un bloc y est recopiée, son `at` remplacé par l'Output Clock de départ de ce bloc : la
//! rejouer telle quelle l'applique au même bloc.

mod common;

use common::{golden_dir, Moteur};
use rro_web::*;

fn moteur_charge() -> Moteur {
    let mut moteur = Moteur::new();
    moteur
        .charger_dossier(&golden_dir().join("mixes/sinus-3-lanes"), 0)
        .expect("chargement");
    moteur
}

#[test]
fn une_commande_a_at_zero_est_journalisee_a_l_output_clock_du_bloc_qui_l_applique() {
    let mut moteur = moteur_charge();
    for _ in 0..10 {
        moteur.rendre(128);
    }
    let entree = rro_core::TurntableState {
        buttons: rro_core::buttons::GREEN,
        platter_speed: 0.5,
        crossfader: -1.0,
        effects_dial: 0.25,
        ..Default::default()
    };
    let commande = CommandMessage::input(0.0, &entree);
    moteur.soumettre(&[commande]);

    moteur.rendre(128);

    assert_eq!(
        moteur.journal(),
        vec![CommandMessage {
            at: 1280.0,
            ..commande
        }]
    );
}

#[test]
fn une_commande_due_plus_tard_est_journalisee_au_bloc_qui_l_applique_seulement() {
    let mut moteur = moteur_charge();
    moteur.soumettre(&[CommandMessage::play(0.0), CommandMessage::rewind(300.0)]);

    moteur.rendre(128);
    assert_eq!(moteur.journal(), vec![CommandMessage::play(0.0)]);
    moteur.rendre(128);
    assert_eq!(moteur.journal(), vec![]);
    moteur.rendre(128);
    assert_eq!(moteur.journal(), vec![]);
    moteur.rendre(128);
    assert_eq!(moteur.journal(), vec![CommandMessage::rewind(384.0)]);
}

#[test]
fn les_commandes_d_un_meme_bloc_sont_journalisees_dans_l_ordre_d_application() {
    let mut moteur = moteur_charge();
    moteur.rendre(128);
    moteur.soumettre(&[
        CommandMessage::play(0.0),
        CommandMessage::euphoria(0.0, true),
        CommandMessage::output_latency(0.0, 480.0),
    ]);

    moteur.rendre(128);

    assert_eq!(
        moteur.journal(),
        vec![
            CommandMessage::play(128.0),
            CommandMessage::euphoria(128.0, true),
            CommandMessage::output_latency(128.0, 480.0),
        ]
    );
}

#[test]
fn une_commande_de_kind_inconnu_n_est_pas_journalisee() {
    let mut moteur = moteur_charge();
    moteur.soumettre(&[CommandMessage {
        kind: 99,
        ..CommandMessage::play(0.0)
    }]);

    moteur.rendre(128);

    assert_eq!(moteur.journal(), vec![]);
}
