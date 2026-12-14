//! Seam : port `InputDevice` lu par `InputPump`, qui pilote le Crossfader par le `Controller`
//! (PRD M2, CA-8). Aucun code propre au périphérique côté moteur.

use std::collections::VecDeque;

use rro_core::{
    channel, CrossfaderConfig, CrossfaderResolution, InputCapabilities, InputDevice, InputPump,
    RendererConfig, TurntableState,
};

/// Périphérique factice : rend, dans l'ordre, les positions du Crossfader qu'on lui a données.
struct Factice {
    id: String,
    attente: VecDeque<f32>,
}

impl Factice {
    fn new(id: &str, positions: &[f32]) -> Self {
        Self {
            id: id.to_string(),
            attente: positions.iter().copied().collect(),
        }
    }
}

impl InputDevice for Factice {
    fn id(&self) -> &str {
        &self.id
    }

    fn capabilities(&self) -> InputCapabilities {
        InputCapabilities {
            crossfader: CrossfaderResolution::Steps(9),
            platter: false,
            effects_dial: false,
        }
    }

    fn try_read(&mut self) -> Option<TurntableState> {
        self.attente.pop_front().map(|crossfader| TurntableState {
            crossfader,
            ..TurntableState::default()
        })
    }
}

/// Sans lissage de position : la position effective suit directement les états reçus.
fn config() -> RendererConfig {
    RendererConfig {
        crossfader: CrossfaderConfig {
            override_smoothing_s: 0.0,
            ..CrossfaderConfig::default()
        },
        ..RendererConfig::default()
    }
}

#[test]
fn un_input_device_lu_par_la_pompe_deplace_le_crossfader() {
    let (mut controller, mut renderer) = channel(config());
    let mut pompe = InputPump::new(vec![Box::new(Factice::new("factice", &[-1.0]))]);

    let rapport = pompe.poll(&mut controller);
    assert_eq!(rapport.sent, 1);
    assert_eq!(rapport.dropped, 0);

    renderer.render(&mut [0.0; 2]);
    assert_eq!(controller.snapshot().crossfader_position, -1.0);
}

#[test]
fn la_pompe_vide_chaque_peripherique_et_le_dernier_etat_l_emporte() {
    let (mut controller, mut renderer) = channel(config());
    let mut pompe = InputPump::new(vec![Box::new(Factice::new("f", &[-1.0, 0.25, 0.5]))]);
    assert_eq!(pompe.poll(&mut controller).sent, 3);
    renderer.render(&mut [0.0; 2]);
    assert_eq!(controller.snapshot().crossfader_position, 0.5);
    // Plus rien à lire : rien n'est envoyé.
    assert_eq!(pompe.poll(&mut controller).sent, 0);
}

#[test]
fn plusieurs_peripheriques_sont_lus_dans_l_ordre_et_le_dernier_l_emporte() {
    let (mut controller, mut renderer) = channel(config());
    let mut pompe = InputPump::new(vec![
        Box::new(Factice::new("clavier", &[-1.0])),
        Box::new(Factice::new("midi", &[0.75])),
    ]);
    assert_eq!(pompe.poll(&mut controller).sent, 2);
    renderer.render(&mut [0.0; 2]);
    assert_eq!(controller.snapshot().crossfader_position, 0.75);
}

#[test]
fn la_pompe_expose_les_peripheriques_branches() {
    let pompe = InputPump::new(vec![
        Box::new(Factice::new("clavier", &[])),
        Box::new(Factice::new("midi", &[])),
    ]);
    let ids: Vec<&str> = pompe.devices().iter().map(|d| d.id()).collect();
    assert_eq!(ids, ["clavier", "midi"]);
    assert_eq!(
        pompe.devices()[0].capabilities().crossfader,
        CrossfaderResolution::Steps(9)
    );
}

#[test]
fn un_appel_lit_au_plus_64_etats_par_peripherique_le_reste_attend() {
    let (mut controller, _renderer) = channel(config());
    let positions: Vec<f32> = (0..100).map(|i| i as f32 / 100.0).collect();
    let mut pompe = InputPump::new(vec![Box::new(Factice::new("bavard", &positions))]);
    assert_eq!(pompe.poll(&mut controller).sent, 64);
    assert_eq!(pompe.poll(&mut controller).sent, 36);
}

#[test]
fn un_etat_qui_ne_trouve_pas_de_place_dans_la_file_est_compte_comme_perdu() {
    let (mut controller, _renderer) = channel(config());
    // La file de commandes contient 256 places ; sans rendu, elle n'est jamais vidée.
    let positions: Vec<f32> = vec![0.0; 64];
    let mut pompe: InputPump = InputPump::new(
        (0..5)
            .map(|i| Box::new(Factice::new(&format!("f{i}"), &positions)) as Box<dyn InputDevice>)
            .collect(),
    );
    let rapport = pompe.poll(&mut controller);
    assert_eq!(rapport.sent, 256);
    assert_eq!(rapport.dropped, 5 * 64 - 256);
}
