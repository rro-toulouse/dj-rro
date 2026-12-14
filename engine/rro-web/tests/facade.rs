//! Seam : l'API C de `rro-web`, en natif (PRD M12, ticket 2) : Engine Events et snapshot tels que
//! le worklet les lira, tampon d'attente des commandes, erreurs de chargement, latence de sortie.

mod common;

use common::{golden_dir, Moteur};
use rro_web::*;

const EXPERT: u32 = 5;

/// Rend des blocs de 128 frames jusqu'à l'Output Clock `frames` ; renvoie les Engine Events.
fn rendre_jusqu_a(moteur: &mut Moteur, frames: f64) -> Vec<EventMessage> {
    let mut events = Vec::new();
    while moteur.snapshot().output_clock < frames {
        events.extend(moteur.rendre(128).1);
    }
    events
}

#[test]
fn la_fin_du_mix_est_publiee_en_engine_event_a_sa_duree() {
    let mut moteur = Moteur::new();
    moteur
        .charger_dossier(&golden_dir().join("mixes/sinus-3-lanes"), 0)
        .expect("chargement");
    moteur.soumettre(&[CommandMessage::play(0.0)]);

    // Pré-roll de 2 s, puis le Mix de 4 s.
    let events = rendre_jusqu_a(&mut moteur, 6.5 * 48_000.0);

    assert_eq!(events.iter().filter(|e| e.kind == EVT_MIX_ENDED).count(), 1);
    let fin = events.iter().find(|e| e.kind == EVT_MIX_ENDED).unwrap();
    assert_eq!(fin.position, 4.0 * 48_000.0);
    assert_eq!(moteur.snapshot().state, STATE_ENDED);
}

#[test]
fn l_entree_dans_une_zone_de_sample_porte_son_type_sa_lane_et_son_numero() {
    // Mix `fx`, Chart Expert : Zone du sample 1 sur la Lane Red, de 2 s à 3 s.
    let mut moteur = Moteur::new();
    moteur
        .charger_dossier(&golden_dir().join("mixes/fx"), EXPERT)
        .expect("chargement");
    moteur.soumettre(&[CommandMessage::play(0.0)]);

    let events = rendre_jusqu_a(&mut moteur, 4.5 * 48_000.0);

    let zone = events
        .iter()
        .find(|e| e.kind == EVT_ZONE_ENTER && e.arg & 0xFF == 4)
        .expect("entrée dans la Zone de sample");
    // Type 4 (sample), Lane 2 (Red), sample 1.
    assert_eq!(zone.arg, 4 | 2 << 8 | 1 << 16);
    assert_eq!(zone.position, 2.0 * 48_000.0);
}

#[test]
fn le_snapshot_suit_le_transport_et_le_dernier_etat_d_input() {
    let mut moteur = Moteur::new();
    moteur
        .charger_dossier(&golden_dir().join("mixes/sinus-3-lanes"), 0)
        .expect("chargement");
    assert_eq!(moteur.snapshot().state, STATE_STOPPED);

    let entree = rro_core::TurntableState {
        buttons: rro_core::buttons::GREEN | rro_core::buttons::BLUE,
        crossfader: -1.0,
        ..Default::default()
    };
    moteur.soumettre(&[
        CommandMessage::play(0.0),
        CommandMessage::input(0.0, &entree),
    ]);
    rendre_jusqu_a(&mut moteur, 3.0 * 48_000.0);

    let snap = moteur.snapshot();
    assert_eq!(snap.state, STATE_PLAYING);
    assert_eq!(snap.output_clock, 3.0 * 48_000.0);
    // Pré-roll de 2 s : la Song Position démarre à −2 s.
    assert_eq!(snap.song_position, 1.0 * 48_000.0);
    assert_eq!(snap.buttons, 0b101);
    assert_eq!(snap.crossfader_position, -1.0);
    assert_eq!(snap.crossfader_zone, 0);
}

#[test]
fn une_commande_n_est_appliquee_qu_au_bloc_ou_elle_est_due() {
    let mut moteur = Moteur::new();
    moteur
        .charger_dossier(&golden_dir().join("mixes/sinus-3-lanes"), 0)
        .expect("chargement");
    moteur.soumettre(&[CommandMessage::play(256.0)]);

    moteur.rendre(128);
    moteur.rendre(128);
    assert_eq!(moteur.snapshot().state, STATE_STOPPED);
    assert_eq!(moteur.snapshot().commands_pending, 1);

    moteur.rendre(128);
    assert_eq!(moteur.snapshot().state, STATE_PLAYING);
    assert_eq!(moteur.snapshot().commands_pending, 0);
}

#[test]
fn au_dela_de_256_commandes_en_attente_elles_sont_refusees_et_comptees() {
    let mut moteur = Moteur::new();
    let lointaine = CommandMessage::play(1e9);

    assert_eq!(moteur.soumettre(&[lointaine; 200]), 0);
    assert_eq!(moteur.soumettre(&[lointaine; 60]), 4);

    let snap = moteur.snapshot();
    assert_eq!(snap.commands_pending, 256);
    assert_eq!(snap.commands_rejected, 4.0);
}

#[test]
fn une_commande_de_kind_inconnu_est_comptee_comme_refusee() {
    let mut moteur = Moteur::new();
    moteur.soumettre(&[CommandMessage {
        kind: 99,
        ..CommandMessage::play(0.0)
    }]);

    moteur.rendre(128);

    assert_eq!(moteur.snapshot().commands_rejected, 1.0);
    assert_eq!(moteur.snapshot().commands_pending, 0);
}

#[test]
fn la_latence_de_sortie_decale_la_song_position_entendue() {
    let position_apres = |latence: f64| {
        let mut moteur = Moteur::new();
        moteur
            .charger_dossier(&golden_dir().join("mixes/sinus-3-lanes"), 0)
            .expect("chargement");
        moteur.soumettre(&[
            CommandMessage::output_latency(0.0, latence),
            CommandMessage::play(0.0),
        ]);
        rendre_jusqu_a(&mut moteur, 3.0 * 48_000.0);
        moteur.snapshot().song_position
    };

    assert_eq!(position_apres(0.0) - position_apres(480.0), 480.0);
}

#[test]
fn la_latence_de_sortie_appliquee_parait_dans_le_snapshot() {
    let mut moteur = Moteur::new();
    assert_eq!(moteur.snapshot().output_latency, 0.0);

    moteur.soumettre(&[CommandMessage::output_latency(0.0, 1_200.0)]);
    moteur.rendre(128);

    assert_eq!(moteur.snapshot().output_latency, 1_200.0);
}

/// Analyse le script `json` par la façade : ses messages, ou l'erreur.
fn script(json: &str) -> Result<Vec<CommandMessage>, String> {
    let mut moteur = Moteur::new();
    moteur.fichier(SLOT_SCRIPT, json.as_bytes());
    let n = unsafe { rro_script_parse(moteur.0) };
    if n < 0 {
        let message = unsafe {
            std::slice::from_raw_parts(
                rro_last_error(moteur.0),
                rro_last_error_len(moteur.0) as usize,
            )
        };
        return Err(String::from_utf8(message.to_vec()).unwrap());
    }
    Ok(unsafe { std::slice::from_raw_parts(rro_inbox(moteur.0), n as usize) }.to_vec())
}

#[test]
fn un_script_golden_devient_les_messages_de_ses_commandes() {
    let json = std::fs::read_to_string(golden_dir().join("rewind/script.json")).unwrap();
    let attendus: Vec<CommandMessage> = rro_adapters::Script::parse(&json)
        .unwrap()
        .commands()
        .iter()
        .map(|s| CommandMessage::from_command(s.at, s.command))
        .collect();

    let messages = script(&json).expect("script valide");

    assert_eq!(messages.len(), 4);
    assert_eq!(messages, attendus);
    assert_eq!(messages[2].kind, CMD_REWIND);
    assert_eq!(messages[2].at, 96_000.0);
}

#[test]
fn un_script_invalide_rend_l_erreur_du_parseur() {
    let erreur = script(r#"[{"at": 0, "cmd": "seek"}]"#).unwrap_err();

    assert!(erreur.contains("seek sans arg_us"), "{erreur}");
}

/// PCM stéréo de `frames` frames à zéro.
fn silence(frames: usize, channels: u32) -> Vec<f32> {
    vec![0.0; frames * channels as usize]
}

#[test]
fn un_stem_mono_est_refuse_avec_le_message_du_format_natif() {
    let mut moteur = Moteur::new();
    moteur.fichier(SLOT_MIX_JSON, br#"{"format": 1}"#);
    moteur.audio(SLOT_GREEN, &silence(100, 2), 2);
    moteur.audio(SLOT_BLUE, &silence(100, 2), 2);
    moteur.audio(SLOT_RED, &silence(100, 1), 1);

    assert_eq!(
        moteur.charger(0),
        Err("Mix invalide : Stem red a 1 canal, stéréo attendue".to_owned())
    );
}

#[test]
fn une_difficulte_inconnue_est_refusee() {
    let mut moteur = Moteur::new();
    moteur.fichier(SLOT_MIX_JSON, br#"{"format": 1}"#);

    assert_eq!(moteur.charger(6), Err("Difficulté inconnue : 6".to_owned()));
}
