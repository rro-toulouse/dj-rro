//! Seam : `MidiInput` sur un faux transport qui rejoue des messages MIDI synthétiques horodatés
//! (PRD M7b, CA-8, #159).
#![cfg(feature = "midi")]

use std::collections::VecDeque;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use rro_adapters::midi::{
    list_ports, JogEncoding, MidiError, MidiInput, MidiMapping, MidiMessage, MidiTransport,
};
use rro_adapters::JsonSettingsStore;
use rro_core::{buttons, CrossfaderResolution, InputDevice, TurntableState};

/// Faux transport partagé avec le test, qui y dépose des messages et avance l'horloge.
#[derive(Clone, Default)]
struct Faux {
    messages: Arc<Mutex<VecDeque<MidiMessage>>>,
    maintenant_us: Arc<AtomicU64>,
}

impl Faux {
    /// Dépose un message reçu à `t_us` et avance l'horloge jusque-là.
    fn recevoir(&self, t_us: u64, octets: &[u8]) {
        self.maintenant_us.store(t_us, Ordering::SeqCst);
        self.messages.lock().unwrap().push_back(MidiMessage {
            timestamp_us: t_us,
            bytes: octets.to_vec(),
        });
    }

    fn avancer(&self, t_us: u64) {
        self.maintenant_us.store(t_us, Ordering::SeqCst);
    }
}

impl MidiTransport for Faux {
    fn try_recv(&mut self) -> Option<MidiMessage> {
        self.messages.lock().unwrap().pop_front()
    }

    fn now_us(&self) -> u64 {
        self.maintenant_us.load(Ordering::SeqCst)
    }
}

const NOTE_ON: u8 = 0x90;
const NOTE_OFF: u8 = 0x80;

const MAPPING: &str = r#"{
    "buttons": {
        "green": { "note": 36 },
        "red": { "note": 37 },
        "blue": { "note": 38 },
        "euphoria": { "note": 39 },
        "plus": { "note": 40 },
        "minus": { "note": 41 }
    }
}"#;

fn ouvrir(json: &str) -> (MidiInput, Faux) {
    let faux = Faux::default();
    let mapping = MidiMapping::from_json(json).expect("mapping valide");
    let entree = MidiInput::new("contrôleur de test", faux.clone(), mapping).expect("entrée");
    (entree, faux)
}

fn lire(entree: &mut MidiInput) -> TurntableState {
    entree.try_read().expect("un état")
}

#[test]
fn note_on_appuie_et_note_off_relache_un_bouton() {
    let (mut entree, faux) = ouvrir(MAPPING);
    faux.recevoir(1_000, &[NOTE_ON, 36, 100]);
    assert_eq!(lire(&mut entree).buttons, buttons::GREEN);
    faux.recevoir(2_000, &[NOTE_OFF, 36, 0]);
    assert_eq!(lire(&mut entree).buttons, 0);
    assert_eq!(entree.try_read(), None);
}

#[test]
fn chaque_note_du_mapping_donne_son_bouton() {
    let (mut entree, faux) = ouvrir(MAPPING);
    let attendus = [
        (36, buttons::GREEN),
        (37, buttons::RED),
        (38, buttons::BLUE),
        (39, buttons::EUPHORIA),
        (40, buttons::PLUS),
        (41, buttons::MINUS),
    ];
    let mut tous = 0;
    for (i, (note, bit)) in attendus.into_iter().enumerate() {
        faux.recevoir(i as u64 * 1_000, &[NOTE_ON, note, 127]);
        tous |= bit;
        assert_eq!(lire(&mut entree).buttons, tous, "note {note}");
    }
}

#[test]
fn note_on_de_velocite_nulle_relache_le_bouton() {
    let (mut entree, faux) = ouvrir(MAPPING);
    faux.recevoir(1_000, &[NOTE_ON, 38, 90]);
    faux.recevoir(2_000, &[NOTE_ON, 38, 0]);
    assert_eq!(lire(&mut entree).buttons, buttons::BLUE);
    assert_eq!(lire(&mut entree).buttons, 0);
}

#[test]
fn sans_canal_toutes_les_notes_comptent_avec_canal_seul_le_sien() {
    let (mut entree, faux) = ouvrir(
        r#"{ "buttons": { "green": { "note": 36 }, "red": { "note": 37, "channel": 2 } } }"#,
    );
    // Canal 5 (octet 0x94) : Green, sans canal, le reçoit ; Red, sur le canal 2, non.
    faux.recevoir(1_000, &[NOTE_ON | 4, 36, 100]);
    faux.recevoir(2_000, &[NOTE_ON | 4, 37, 100]);
    assert_eq!(lire(&mut entree).buttons, buttons::GREEN);
    assert_eq!(entree.try_read(), None);
    // Canal 2 (octet 0x91) : Red.
    faux.recevoir(3_000, &[NOTE_ON | 1, 37, 100]);
    assert_eq!(lire(&mut entree).buttons, buttons::GREEN | buttons::RED);
}

#[test]
fn l_etat_porte_l_horodatage_du_message() {
    let (mut entree, faux) = ouvrir(MAPPING);
    faux.recevoir(123_456, &[NOTE_ON, 36, 100]);
    assert_eq!(lire(&mut entree).timestamp_us, 123_456);
}

#[test]
fn les_messages_hors_mapping_ou_mal_formes_sont_ignores() {
    let (mut entree, faux) = ouvrir(MAPPING);
    for octets in [
        &[NOTE_ON, 60, 100][..],       // note non liée
        &[NOTE_ON, 36][..],            // tronqué
        &[NOTE_ON, 200, 100][..],      // octet de données > 127
        &[NOTE_ON, 36, 200][..],       // vélocité > 127
        &[NOTE_OFF, 36, 200][..],      // idem pour un relâchement
        &[0xF0, 0x7E, 0x7F, 0xF7][..], // SysEx
        &[0xF8][..],                   // horloge
        &[][..],
        &[0xE0, 0x00, 0x40][..], // pitch bend
    ] {
        faux.recevoir(1_000, octets);
    }
    assert_eq!(entree.try_read(), None);
}

const CC: u8 = 0xB0;

fn crossfader_pour(mapping: &str, valeurs: &[u8]) -> Vec<f32> {
    let (mut entree, faux) = ouvrir(mapping);
    valeurs
        .iter()
        .enumerate()
        .map(|(i, &v)| {
            faux.recevoir(i as u64 * 1_000, &[CC, 8, v]);
            lire(&mut entree).crossfader
        })
        .collect()
}

#[test]
fn un_cc_absolu_donne_le_crossfader_de_moins_un_a_plus_un() {
    let positions = crossfader_pour(r#"{ "crossfader": { "cc": 8 } }"#, &[0, 32, 64, 96, 127]);
    assert_eq!(positions, [-1.0, -0.5, 0.0, 32.0 / 63.0, 1.0]);
}

#[test]
fn le_sens_du_crossfader_se_retourne() {
    let positions = crossfader_pour(
        r#"{ "crossfader": { "cc": 8, "inverted": true } }"#,
        &[0, 64, 127],
    );
    assert_eq!(positions, [1.0, 0.0, -1.0]);
}

#[test]
fn un_cc_absolu_donne_le_dial_d_effets_de_zero_a_un() {
    let (mut entree, faux) = ouvrir(r#"{ "effects_dial": { "cc": 9, "channel": 3 } }"#);
    faux.recevoir(1_000, &[CC | 2, 9, 0]);
    assert_eq!(lire(&mut entree).effects_dial, 0.0);
    faux.recevoir(2_000, &[CC | 2, 9, 127]);
    assert_eq!(lire(&mut entree).effects_dial, 1.0);
    // Même CC, autre canal : ignoré.
    faux.recevoir(3_000, &[CC, 9, 0]);
    assert_eq!(entree.try_read(), None);
}

#[test]
fn chaque_message_publie_l_etat_complet_du_controleur() {
    let (mut entree, faux) = ouvrir(
        r#"{ "buttons": { "euphoria": { "note": 39 } }, "crossfader": { "cc": 8 },
             "effects_dial": { "cc": 9 } }"#,
    );
    faux.recevoir(1_000, &[CC, 8, 127]);
    faux.recevoir(2_000, &[CC, 9, 127]);
    faux.recevoir(3_000, &[NOTE_ON, 39, 100]);
    lire(&mut entree);
    lire(&mut entree);
    let etat = lire(&mut entree);
    assert_eq!(etat.crossfader, 1.0);
    assert_eq!(etat.effects_dial, 1.0);
    assert_eq!(etat.buttons, buttons::EUPHORIA);
}

#[test]
fn avant_tout_message_le_crossfader_est_au_centre() {
    let (mut entree, faux) = ouvrir(r#"{ "buttons": { "plus": { "note": 40 } } }"#);
    faux.recevoir(1_000, &[NOTE_ON, 40, 100]);
    let etat = lire(&mut entree);
    assert_eq!((etat.crossfader, etat.effects_dial), (0.0, 0.0));
}

// --- Jog : CC relatif, Platter Speed sur fenêtre glissante ---

/// Jog sur le CC 16, 100 pas par tour, fenêtre de 80 ms (par défaut).
fn jog(encodage: &str, extra: &str) -> String {
    format!(
        r#"{{ "jog": {{ "cc": 16, "encoding": "{encodage}", "steps_per_turn": 100{extra} }} }}"#
    )
}

/// Vitesse publiée après un message de jog de valeur `valeur`.
fn vitesse_apres(mapping: &str, valeur: u8) -> f32 {
    let (mut entree, faux) = ouvrir(mapping);
    faux.recevoir(1_000, &[CC, 16, valeur]);
    lire(&mut entree).platter_speed
}

#[test]
fn jog_en_complement_a_deux() {
    let m = jog("twos_complement", "");
    // 4 pas en 80 ms, 100 pas par tour : 4 / 100 / 0,08 = 0,5 tour/s.
    assert_eq!(vitesse_apres(&m, 4), 0.5);
    assert_eq!(vitesse_apres(&m, 124), -0.5);
    assert_eq!(vitesse_apres(&m, 1), 0.125);
    assert_eq!(vitesse_apres(&m, 127), -0.125);
    assert_eq!(vitesse_apres(&m, 63), 63.0 / 8.0);
    assert_eq!(vitesse_apres(&m, 64), -8.0);
}

#[test]
fn jog_centre_sur_64() {
    let m = jog("offset_64", "");
    assert_eq!(vitesse_apres(&m, 68), 0.5);
    assert_eq!(vitesse_apres(&m, 60), -0.5);
    assert_eq!(vitesse_apres(&m, 65), 0.125);
    assert_eq!(vitesse_apres(&m, 0), -8.0);
}

#[test]
fn le_sens_du_jog_se_retourne() {
    assert_eq!(
        vitesse_apres(&jog("twos_complement", r#", "inverted": true"#), 4),
        -0.5
    );
    assert_eq!(
        vitesse_apres(&jog("offset_64", r#", "inverted": true"#), 68),
        -0.5
    );
}

#[test]
fn le_nombre_de_pas_par_tour_divise_la_vitesse() {
    let m = r#"{ "jog": { "cc": 16, "encoding": "offset_64", "steps_per_turn": 400 } }"#;
    // 4 pas en 80 ms, 400 pas par tour : 0,125 tour/s.
    assert_eq!(vitesse_apres(m, 68), 0.125);
}

#[test]
fn la_fenetre_somme_les_pas_recents_puis_les_oublie() {
    let (mut entree, faux) = ouvrir(&jog("offset_64", ""));
    faux.recevoir(0, &[CC, 16, 68]);
    assert_eq!(lire(&mut entree).platter_speed, 0.5);
    faux.recevoir(40_000, &[CC, 16, 68]);
    assert_eq!(lire(&mut entree).platter_speed, 1.0);
    // À 80 ms, le premier message sort de la fenêtre ]0 ; 80 ms].
    faux.recevoir(80_000, &[CC, 16, 64]);
    assert_eq!(lire(&mut entree).platter_speed, 0.5);
}

#[test]
fn sans_message_la_vitesse_retombe_a_zero_une_seule_fois() {
    let (mut entree, faux) = ouvrir(&jog("offset_64", ""));
    faux.recevoir(10_000, &[CC, 16, 68]);
    assert_eq!(lire(&mut entree).platter_speed, 0.5);
    // Toujours dans la fenêtre : rien de neuf.
    faux.avancer(89_999);
    assert_eq!(entree.try_read(), None);
    faux.avancer(90_000);
    let etat = lire(&mut entree);
    assert_eq!(etat.platter_speed, 0.0);
    assert_eq!(etat.timestamp_us, 90_000);
    faux.avancer(500_000);
    assert_eq!(entree.try_read(), None);
}

#[test]
fn la_fenetre_du_jog_se_regle() {
    let m = jog("offset_64", r#", "window_ms": 40"#);
    // 4 pas en 40 ms, 100 pas par tour : 1 tour/s.
    assert_eq!(vitesse_apres(&m, 68), 1.0);
}

#[test]
fn les_capacites_decrivent_le_mapping() {
    let (entree, _) = ouvrir(MAPPING);
    let c = entree.capabilities();
    assert_eq!(c.crossfader, CrossfaderResolution::Analog);
    assert!(!c.platter && !c.effects_dial);
    let (entree, _) = ouvrir(
        r#"{ "effects_dial": { "cc": 9 },
             "jog": { "cc": 16, "encoding": "offset_64", "steps_per_turn": 100 } }"#,
    );
    let c = entree.capabilities();
    assert!(c.platter && c.effects_dial);
    assert_eq!(entree.id(), "contrôleur de test");
}

// --- Mapping invalide : refusé en nommant le champ ---

fn champ_refuse(json: &str) -> String {
    MidiMapping::from_json(json)
        .expect_err("mapping refusé")
        .field
}

#[test]
fn un_mapping_invalide_est_refuse_en_nommant_le_champ() {
    let cas = [
        (
            r#"{ "buttons": { "green": { "note": 128 } } }"#,
            "buttons.green.note",
        ),
        (
            r#"{ "buttons": { "green": { "note": "36" } } }"#,
            "buttons.green.note",
        ),
        (r#"{ "buttons": { "green": { } } }"#, "buttons.green.note"),
        (
            r#"{ "buttons": { "yellow": { "note": 36 } } }"#,
            "buttons.yellow",
        ),
        (
            r#"{ "buttons": { "red": { "note": 36, "velocity": 1 } } }"#,
            "buttons.red.velocity",
        ),
        (
            r#"{ "buttons": { "red": { "note": 36, "channel": 0 } } }"#,
            "buttons.red.channel",
        ),
        (
            r#"{ "buttons": { "red": { "note": 36, "channel": 17 } } }"#,
            "buttons.red.channel",
        ),
        (r#"{ "buttons": [] }"#, "buttons"),
        (r#"{ "crossfader": { "cc": 300 } }"#, "crossfader.cc"),
        (
            r#"{ "crossfader": { "cc": 8, "inverted": "oui" } }"#,
            "crossfader.inverted",
        ),
        (r#"{ "crossfader": { } }"#, "crossfader.cc"),
        (r#"{ "effects_dial": { "cc": -1 } }"#, "effects_dial.cc"),
        (
            r#"{ "effects_dial": { "cc": 9, "inverted": true } }"#,
            "effects_dial.inverted",
        ),
        (
            r#"{ "jog": { "cc": 16, "steps_per_turn": 100 } }"#,
            "jog.encoding",
        ),
        (
            r#"{ "jog": { "cc": 16, "encoding": "gray", "steps_per_turn": 100 } }"#,
            "jog.encoding",
        ),
        (
            r#"{ "jog": { "cc": 16, "encoding": "offset_64" } }"#,
            "jog.steps_per_turn",
        ),
        (
            r#"{ "jog": { "cc": 16, "encoding": "offset_64", "steps_per_turn": 0 } }"#,
            "jog.steps_per_turn",
        ),
        (
            r#"{ "jog": { "cc": 16, "encoding": "offset_64", "steps_per_turn": 100, "window_ms": 0 } }"#,
            "jog.window_ms",
        ),
        (
            r#"{ "jog": { "cc": 16, "encoding": "offset_64", "steps_per_turn": 100, "window_ms": 60001 } }"#,
            "jog.window_ms",
        ),
        (
            r#"{ "jog": { "cc": 16, "encoding": "offset_64", "steps_per_turn": -4 } }"#,
            "jog.steps_per_turn",
        ),
        (r#"{ "pitch": { "cc": 1 } }"#, "pitch"),
        (r#"{ }"#, "mapping"),
        (r#"[1, 2]"#, "mapping"),
        (r#"{ "buttons": "#, "mapping"),
    ];
    for (json, champ) in cas {
        assert_eq!(champ_refuse(json), champ, "{json}");
    }
}

#[test]
fn un_meme_message_pour_deux_controles_est_refuse() {
    let cas = [
        (
            r#"{ "buttons": { "green": { "note": 36 }, "red": { "note": 36 } } }"#,
            "buttons.red.note",
        ),
        (
            r#"{ "buttons": { "green": { "note": 36, "channel": 1 }, "red": { "note": 36 } } }"#,
            "buttons.red.note",
        ),
        (
            r#"{ "crossfader": { "cc": 8 }, "effects_dial": { "cc": 8, "channel": 2 } }"#,
            "effects_dial.cc",
        ),
        (
            r#"{ "crossfader": { "cc": 8 },
                 "jog": { "cc": 8, "encoding": "offset_64", "steps_per_turn": 100 } }"#,
            "jog.cc",
        ),
    ];
    for (json, champ) in cas {
        assert_eq!(champ_refuse(json), champ, "{json}");
    }
    // Même numéro, canaux distincts : accepté ; une note et un CC de même numéro aussi.
    MidiMapping::from_json(
        r#"{ "buttons": { "green": { "note": 36, "channel": 1 }, "red": { "note": 36, "channel": 2 } },
             "crossfader": { "cc": 36 } }"#,
    )
    .expect("mapping valide");
}

#[test]
fn le_message_d_erreur_nomme_le_champ() {
    let erreur =
        MidiMapping::from_json(r#"{ "jog": { "cc": 16, "encoding": "x", "steps_per_turn": 1 } }"#)
            .unwrap_err();
    assert!(erreur.to_string().contains("« jog.encoding »"), "{erreur}");
}

#[test]
fn midi_input_refuse_un_mapping_construit_invalide() {
    let mut mapping = MidiMapping::from_json(&jog("offset_64", "")).unwrap();
    if let Some(jog) = mapping.jog.as_mut() {
        jog.steps_per_turn = 0;
    }
    let erreur = MidiInput::new("x", Faux::default(), mapping)
        .err()
        .expect("refus");
    assert_eq!(erreur.field, "jog.steps_per_turn");
}

#[test]
fn validate_borne_un_mapping_construit_en_code() {
    let base = MidiMapping::from_json(
        r#"{ "buttons": { "green": { "note": 36 } }, "crossfader": { "cc": 8 },
             "jog": { "cc": 16, "encoding": "offset_64", "steps_per_turn": 100 } }"#,
    )
    .unwrap();
    type Modification = fn(&mut MidiMapping);
    let cas: [(Modification, &str); 6] = [
        (
            |m| m.buttons.green.as_mut().unwrap().note = 128,
            "buttons.green.note",
        ),
        (
            |m| m.buttons.green.as_mut().unwrap().channel = Some(0),
            "buttons.green.channel",
        ),
        (|m| m.crossfader.as_mut().unwrap().cc = 200, "crossfader.cc"),
        (
            |m| m.crossfader.as_mut().unwrap().channel = Some(17),
            "crossfader.channel",
        ),
        (|m| m.jog.as_mut().unwrap().window_ms = 0, "jog.window_ms"),
        (
            |m| m.jog.as_mut().unwrap().window_ms = 60_001,
            "jog.window_ms",
        ),
    ];
    for (modifier, champ) in cas {
        let mut mapping = base;
        modifier(&mut mapping);
        assert_eq!(mapping.validate().unwrap_err().field, champ);
    }
    let mut mapping = base;
    mapping.jog.as_mut().unwrap().window_ms = 60_000;
    mapping.crossfader.as_mut().unwrap().channel = Some(16);
    mapping.buttons.green.as_mut().unwrap().note = 127;
    mapping.validate().expect("bornes incluses");
}

#[test]
fn un_mapping_se_relit_a_l_identique_depuis_son_json() {
    let json = r#"{
        "buttons": { "green": { "note": 36, "channel": 10 }, "minus": { "note": 41 } },
        "crossfader": { "cc": 8, "inverted": true },
        "effects_dial": { "cc": 9 },
        "jog": { "cc": 16, "channel": 2, "encoding": "twos_complement", "steps_per_turn": 128,
                 "inverted": true, "window_ms": 50 }
    }"#;
    let mapping = MidiMapping::from_json(json).unwrap();
    assert_eq!(MidiMapping::from_json(&mapping.to_json()).unwrap(), mapping);
    let jog = mapping.jog.unwrap();
    assert_eq!(jog.encoding, JogEncoding::TwosComplement);
    assert_eq!(
        (jog.steps_per_turn, jog.window_ms, jog.inverted, jog.channel),
        (128, 50, true, Some(2))
    );
}

#[test]
fn les_valeurs_par_defaut_du_jog_et_du_crossfader() {
    let mapping = MidiMapping::from_json(
        r#"{ "crossfader": { "cc": 8 },
             "jog": { "cc": 16, "encoding": "offset_64", "steps_per_turn": 100 } }"#,
    )
    .unwrap();
    assert!(!mapping.crossfader.unwrap().inverted);
    let jog = mapping.jog.unwrap();
    assert_eq!(
        (jog.window_ms, jog.inverted, jog.channel),
        (80, false, None)
    );
}

// --- Stockage dans les réglages, un mapping par contrôleur ---

fn reglages(nom: &str) -> std::path::PathBuf {
    let dossier = std::path::PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join("midi");
    std::fs::create_dir_all(&dossier).unwrap();
    let chemin = dossier.join(nom);
    let _ = std::fs::remove_file(&chemin);
    chemin
}

#[test]
fn les_mappings_s_enregistrent_par_controleur_dans_les_reglages() {
    let chemin = reglages("settings.json");
    let mut store = JsonSettingsStore::new(&chemin);
    assert_eq!(MidiMapping::load(&store, "nanoKONTROL2").unwrap(), None);
    let a = MidiMapping::from_json(MAPPING).unwrap();
    let b = MidiMapping::from_json(r#"{ "crossfader": { "cc": 8 } }"#).unwrap();
    a.save(&mut store, "nanoKONTROL2").unwrap();
    b.save(&mut store, "DJ Control").unwrap();

    let relu = JsonSettingsStore::new(&chemin);
    assert_eq!(MidiMapping::load(&relu, "nanoKONTROL2").unwrap(), Some(a));
    assert_eq!(MidiMapping::load(&relu, "DJ Control").unwrap(), Some(b));
}

#[test]
fn un_mapping_invalide_dans_les_reglages_nomme_son_champ() {
    let chemin = reglages("invalide.json");
    std::fs::write(
        &chemin,
        r#"{ "midi": { "pad": { "buttons": { "green": { "note": 999 } } } } }"#,
    )
    .unwrap();
    let erreur = MidiMapping::load(&JsonSettingsStore::new(&chemin), "pad").unwrap_err();
    assert!(erreur.0.contains("buttons.green.note"), "{}", erreur.0);
}

#[test]
fn une_section_midi_illisible_n_est_pas_ecrasee_par_un_enregistrement() {
    let chemin = reglages("section-illisible.json");
    let avant = r#"{ "midi": [ { "crossfader": { "cc": 8 } } ] }"#;
    std::fs::write(&chemin, avant).unwrap();
    let mut store = JsonSettingsStore::new(&chemin);
    assert!(MidiMapping::load(&store, "pad").is_err());

    let mapping = MidiMapping::from_json(MAPPING).unwrap();
    let erreur = mapping.save(&mut store, "pad").unwrap_err();

    assert!(erreur.0.contains("midi"), "{}", erreur.0);
    assert_eq!(std::fs::read_to_string(&chemin).unwrap(), avant);
}

// --- Transport réel (midir) : sans matériel, seulement l'énumération et le refus ---

#[test]
fn un_port_inconnu_est_refuse_en_listant_les_ports() {
    let ports = list_ports().expect("énumération des ports");
    let mapping = MidiMapping::from_json(MAPPING).unwrap();
    match MidiInput::open("port qui n'existe pas 0xDEADBEEF", mapping) {
        Err(MidiError::PortNotFound { port, available }) => {
            assert_eq!(port, "port qui n'existe pas 0xDEADBEEF");
            assert_eq!(available, ports);
        }
        Err(autre) => panic!("erreur inattendue : {autre}"),
        Ok(_) => panic!("port ouvert"),
    }
}
