//! Outils du contrôleur MIDI (PRD M7b, #160) : `midi-list` et `midi-learn`.

use std::io::Write;

use rro_adapters::midi::{
    CcBinding, CrossfaderBinding, JogBinding, JogEncoding, MidiError, MidiMapping, MidiTransport,
    NoteBinding, DEFAULT_JOG_WINDOW_MS,
};

/// Écrit les ports d'entrée MIDI que donne `ports`, un par ligne.
pub fn lister(
    ports: impl FnOnce() -> Result<Vec<String>, MidiError>,
    sortie: &mut dyn Write,
) -> Result<(), String> {
    let ports = ports().map_err(|e| e.to_string())?;
    let ecrire = |e: std::io::Error| e.to_string();
    if ports.is_empty() {
        writeln!(
            sortie,
            "aucun port d'entrée MIDI : contrôleur branché et reconnu ?"
        )
        .map_err(ecrire)?;
    }
    for port in ports {
        writeln!(sortie, "{port}").map_err(ecrire)?;
    }
    Ok(())
}

/// Délais de l'apprentissage, en µs sur l'horloge du transport.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Delais {
    /// Sans message pendant ce délai, le contrôle demandé est ignoré.
    pub attente_us: u64,
    /// Le tour de jog se termine après ce silence.
    pub silence_us: u64,
}

/// Apprend un mapping en demandant chaque contrôle tour à tour. `pause` laisse passer le temps
/// entre deux lectures du transport.
pub fn apprendre(
    transport: &mut dyn MidiTransport,
    delais: Delais,
    sortie: &mut dyn Write,
    pause: &mut dyn FnMut(),
) -> Result<MidiMapping, String> {
    let mut apprenti = Apprenti {
        transport,
        delais,
        sortie,
        pause,
        lies: Vec::new(),
    };
    let mut mapping = MidiMapping::default();
    for (nom, consigne) in BOUTONS {
        let lien = apprenti
            .attendre(consigne, Genre::Note)?
            .map(|(note, canal, _)| NoteBinding {
                note,
                channel: Some(canal),
            });
        *bouton(&mut mapping, nom) = lien;
    }
    mapping.crossfader =
        apprenti
            .attendre("Bougez le Crossfader.", Genre::Cc)?
            .map(|(cc, canal, _)| CrossfaderBinding {
                cc,
                channel: Some(canal),
                inverted: false,
            });
    mapping.jog = apprenti.jog()?;
    mapping.effects_dial = apprenti
        .attendre("Tournez le dial d'effets.", Genre::Cc)?
        .map(|(cc, canal, _)| CcBinding {
            cc,
            channel: Some(canal),
        });
    mapping.validate().map_err(|e| e.to_string())?;
    Ok(mapping)
}

/// Boutons demandés, dans l'ordre : nom du champ et consigne.
const BOUTONS: [(&str, &str); 6] = [
    ("green", "Appuyez sur le bouton Green."),
    ("red", "Appuyez sur le bouton Red."),
    ("blue", "Appuyez sur le bouton Blue."),
    ("euphoria", "Appuyez sur le bouton Euphoria."),
    ("plus", "Appuyez sur le bouton +."),
    ("minus", "Appuyez sur le bouton −."),
];

fn bouton<'a>(mapping: &'a mut MidiMapping, nom: &str) -> &'a mut Option<NoteBinding> {
    let b = &mut mapping.buttons;
    match nom {
        "green" => &mut b.green,
        "red" => &mut b.red,
        "blue" => &mut b.blue,
        "euphoria" => &mut b.euphoria,
        "plus" => &mut b.plus,
        _ => &mut b.minus,
    }
}

/// Type de message attendu pour un contrôle.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Genre {
    /// Note On de vélocité non nulle.
    Note,
    /// Control Change.
    Cc,
}

/// Un message lié : son genre, son numéro (note ou CC) et son canal (1 à 16).
type Lie = (Genre, u8, u8);

struct Apprenti<'a> {
    transport: &'a mut dyn MidiTransport,
    delais: Delais,
    sortie: &'a mut dyn Write,
    pause: &'a mut dyn FnMut(),
    /// Messages déjà liés à un contrôle : ignorés pour les suivants.
    lies: Vec<Lie>,
}

impl Apprenti<'_> {
    fn dire(&mut self, texte: &str) -> Result<(), String> {
        writeln!(self.sortie, "{texte}").map_err(|e| e.to_string())
    }

    /// Message reçu de `genre` qui n'est lié à aucun contrôle ; `None` s'il n'y en a pas.
    fn prochain(&mut self, genre: Genre) -> Option<(u8, u8, u8)> {
        while let Some(message) = self.transport.try_recv() {
            let &[statut, numero, valeur] = message.bytes.as_slice() else {
                continue;
            };
            let recu = match statut & 0xF0 {
                0x90 if valeur > 0 => Genre::Note,
                0xB0 => Genre::Cc,
                _ => continue,
            };
            let canal = (statut & 0x0F) + 1;
            if recu == genre
                && numero <= 0x7F
                && valeur <= 0x7F
                && !self.lies.contains(&(genre, numero, canal))
            {
                return Some((numero, canal, valeur));
            }
        }
        None
    }

    /// Demande un contrôle et attend son premier message ; `None` après le délai d'attente.
    fn attendre(&mut self, consigne: &str, genre: Genre) -> Result<Option<(u8, u8, u8)>, String> {
        self.dire(consigne)?;
        let debut = self.transport.now_us();
        loop {
            if let Some((numero, canal, valeur)) = self.prochain(genre) {
                self.lies.push((genre, numero, canal));
                let quoi = match genre {
                    Genre::Note => "note",
                    Genre::Cc => "CC",
                };
                self.dire(&format!("  → {quoi} {numero}, canal {canal}"))?;
                return Ok(Some((numero, canal, valeur)));
            }
            if self.transport.now_us().saturating_sub(debut) >= self.delais.attente_us {
                self.dire("  → rien reçu : contrôle ignoré")?;
                return Ok(None);
            }
            (self.pause)();
        }
    }

    /// Demande un tour de jog dans le sens horaire, puis en déduit son codage, son sens et son
    /// nombre de pas par tour.
    fn jog(&mut self) -> Result<Option<JogBinding>, String> {
        let consigne = "Faites un tour complet du jog dans le sens horaire, puis lâchez-le.";
        let Some((cc, canal, premier)) = self.attendre(consigne, Genre::Cc)? else {
            return Ok(None);
        };
        let valeurs = self.tour(cc, canal, premier);
        let Some((encoding, pas)) = detecter_jog(&valeurs) else {
            self.dire("  → aucun pas net : jog ignoré")?;
            return Ok(None);
        };
        let jog = JogBinding {
            cc,
            channel: Some(canal),
            encoding,
            steps_per_turn: pas.unsigned_abs().min(u16::MAX.into()) as u16,
            inverted: pas < 0,
            window_ms: DEFAULT_JOG_WINDOW_MS,
        };
        self.dire(&format!(
            "  → {} pas par tour, codage {:?}{}",
            jog.steps_per_turn,
            jog.encoding,
            if jog.inverted { ", retourné" } else { "" }
        ))?;
        Ok(Some(jog))
    }

    /// Valeurs du CC `cc` sur `canal`, à partir de `premier`, jusqu'à un silence.
    fn tour(&mut self, cc: u8, canal: u8, premier: u8) -> Vec<u8> {
        let mut valeurs = vec![premier];
        let mut dernier = self.transport.now_us();
        loop {
            while let Some(message) = self.transport.try_recv() {
                if let &[statut, numero, valeur] = message.bytes.as_slice() {
                    if statut == 0xB0 | (canal - 1) && numero == cc && valeur <= 0x7F {
                        valeurs.push(valeur);
                        dernier = message.timestamp_us;
                    }
                }
            }
            if self.transport.now_us().saturating_sub(dernier) >= self.delais.silence_us {
                return valeurs;
            }
            (self.pause)();
        }
    }
}

/// Codage et pas signés d'un tour de jog. Le complément à deux donne des valeurs proches de 0
/// ou de 127, le codage centré des valeurs proches de 64 : la majorité l'emporte. Le zéro de
/// chaque codage (0 ou 64) vote pour lui et ne compte aucun pas. `None` sans pas net.
fn detecter_jog(valeurs: &[u8]) -> Option<(JogEncoding, i64)> {
    let centres = valeurs.iter().filter(|&&v| v.abs_diff(64) < 32).count();
    let encoding = if 2 * centres > valeurs.len() {
        JogEncoding::Offset64
    } else {
        JogEncoding::TwosComplement
    };
    let pas: i64 = valeurs.iter().map(|&v| i64::from(encoding.steps(v))).sum();
    (pas != 0).then_some((encoding, pas))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::VecDeque;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::Arc;

    use rro_adapters::midi::{
        CcBinding, CrossfaderBinding, JogBinding, JogEncoding, MidiMessage, DEFAULT_JOG_WINDOW_MS,
    };

    /// Transport factice : rejoue des messages horodatés quand l'horloge les atteint.
    struct Faux {
        messages: VecDeque<MidiMessage>,
        horloge: Arc<AtomicU64>,
    }

    impl MidiTransport for Faux {
        fn try_recv(&mut self) -> Option<MidiMessage> {
            let maintenant = self.horloge.load(Ordering::SeqCst);
            if self.messages.front()?.timestamp_us <= maintenant {
                self.messages.pop_front()
            } else {
                None
            }
        }
        fn now_us(&self) -> u64 {
            self.horloge.load(Ordering::SeqCst)
        }
    }

    const DELAIS: Delais = Delais {
        attente_us: 10_000_000,
        silence_us: 1_000_000,
    };

    /// Script : (instant en ms, octets).
    fn rejouer(script: &[(u64, [u8; 3])]) -> (Result<MidiMapping, String>, String) {
        let horloge = Arc::new(AtomicU64::new(0));
        let mut faux = Faux {
            messages: script
                .iter()
                .map(|&(ms, octets)| MidiMessage {
                    timestamp_us: ms * 1000,
                    bytes: octets.to_vec(),
                })
                .collect(),
            horloge: Arc::clone(&horloge),
        };
        let mut sortie = Vec::new();
        let mut pause = || {
            horloge.fetch_add(1000, Ordering::SeqCst);
        };
        let mapping = apprendre(&mut faux, DELAIS, &mut sortie, &mut pause);
        (mapping, String::from_utf8(sortie).unwrap())
    }

    fn note(note: u8, channel: u8) -> Option<NoteBinding> {
        Some(NoteBinding {
            note,
            channel: Some(channel),
        })
    }

    /// Les six boutons, un par seconde, sur le canal 1 (Note On puis Note Off).
    fn six_boutons() -> Vec<(u64, [u8; 3])> {
        let mut script = Vec::new();
        for (i, n) in [36u8, 37, 38, 39, 40, 41].into_iter().enumerate() {
            let t = 1000 * (i as u64 + 1);
            script.push((t, [0x90, n, 100]));
            script.push((t + 100, [0x80, n, 0]));
        }
        script
    }

    #[test]
    fn midi_learn_lie_les_boutons_dans_l_ordre_demande() {
        let (mapping, _) = rejouer(&six_boutons());
        let b = mapping.unwrap().buttons;
        assert_eq!(b.green, note(36, 1));
        assert_eq!(b.red, note(37, 1));
        assert_eq!(b.blue, note(38, 1));
        assert_eq!(b.euphoria, note(39, 1));
        assert_eq!(b.plus, note(40, 1));
        assert_eq!(b.minus, note(41, 1));
    }

    #[test]
    fn midi_learn_garde_le_canal_du_message() {
        let (mapping, _) = rejouer(&[(500, [0x93, 60, 1])]);
        assert_eq!(mapping.unwrap().buttons.green, note(60, 4));
    }

    #[test]
    fn midi_learn_ignore_relachements_et_messages_deja_lies() {
        let (mapping, _) = rejouer(&[
            (500, [0x90, 36, 100]),
            // Relâchement de Green, Note On de vélocité 0 et nouvel appui de Green : ignorés.
            (600, [0x80, 36, 0]),
            (700, [0x90, 50, 0]),
            (800, [0x90, 36, 90]),
            (900, [0x90, 37, 90]),
        ]);
        let b = mapping.unwrap().buttons;
        assert_eq!(b.green, note(36, 1));
        assert_eq!(b.red, note(37, 1));
    }

    #[test]
    fn midi_learn_ignore_un_controle_sans_reponse_dans_le_delai() {
        // Rien pour Green pendant 10 s : Red est demandé ensuite.
        let (mapping, sortie) = rejouer(&[(10_500, [0x90, 37, 100])]);
        let b = mapping.unwrap().buttons;
        assert_eq!(b.green, None);
        assert_eq!(b.red, note(37, 1));
        assert!(sortie.contains("ignoré"), "{sortie}");
    }

    /// Ticks de jog sur le CC 22, canal 1, toutes les 10 ms à partir de `debut_ms`.
    fn jog(debut_ms: u64, valeurs: &[u8]) -> Vec<(u64, [u8; 3])> {
        valeurs
            .iter()
            .enumerate()
            .map(|(i, &v)| (debut_ms + 10 * i as u64, [0xB0, 22, v]))
            .collect()
    }

    /// Contrôleur complet : six boutons, Crossfader (CC 8), un tour de jog, dial (CC 17).
    fn controleur(tour: &[u8]) -> Vec<(u64, [u8; 3])> {
        let mut script = six_boutons();
        script.extend([(7000, [0xB0, 8, 20]), (7010, [0xB0, 8, 30])]);
        // Le Crossfader bouge encore au début du jog : ignoré, il est déjà lié.
        script.push((8000, [0xB0, 8, 40]));
        script.extend(jog(8100, tour));
        // Dial bien après le silence qui clôt le tour ; un dernier tick de jog avant lui.
        let fin = 8100 + 10 * tour.len() as u64 + 3000;
        script.extend([(fin, [0xB0, 22, 1]), (fin + 10, [0xB0, 17, 64])]);
        script
    }

    fn jog_appris(tour: &[u8]) -> Option<JogBinding> {
        rejouer(&controleur(tour)).0.unwrap().jog
    }

    #[test]
    fn midi_learn_produit_le_mapping_complet_d_un_controleur() {
        let (mapping, _) = rejouer(&controleur(&[2; 64]));
        let mapping = mapping.unwrap();
        assert_eq!(
            mapping.crossfader,
            Some(CrossfaderBinding {
                cc: 8,
                channel: Some(1),
                inverted: false
            })
        );
        assert_eq!(
            mapping.jog,
            Some(JogBinding {
                cc: 22,
                channel: Some(1),
                encoding: JogEncoding::TwosComplement,
                steps_per_turn: 128,
                inverted: false,
                window_ms: DEFAULT_JOG_WINDOW_MS,
            })
        );
        assert_eq!(
            mapping.effects_dial,
            Some(CcBinding {
                cc: 17,
                channel: Some(1)
            })
        );
        assert_eq!(mapping.buttons.minus, note(41, 1));
        // Le mapping produit se relit tel quel.
        assert_eq!(MidiMapping::from_json(&mapping.to_json()), Ok(mapping));
    }

    #[test]
    fn midi_learn_detecte_le_codage_centre_sur_64() {
        let j = jog_appris(&[66; 50]).unwrap();
        assert_eq!(j.encoding, JogEncoding::Offset64);
        assert_eq!((j.steps_per_turn, j.inverted), (100, false));
    }

    #[test]
    fn midi_learn_detecte_le_complement_a_deux_avec_des_pas_varies() {
        let mut tour = vec![1u8; 30];
        tour.extend([3; 30]);
        let j = jog_appris(&tour).unwrap();
        assert_eq!(j.encoding, JogEncoding::TwosComplement);
        assert_eq!((j.steps_per_turn, j.inverted), (120, false));
    }

    #[test]
    fn midi_learn_retourne_un_jog_qui_compte_a_l_envers() {
        // Le tour est fait dans le sens horaire, comme demandé : des pas négatifs retournent le jog.
        let j = jog_appris(&[127; 90]).unwrap();
        assert_eq!(j.encoding, JogEncoding::TwosComplement);
        assert_eq!((j.steps_per_turn, j.inverted), (90, true));
        let j = jog_appris(&[62; 45]).unwrap();
        assert_eq!(j.encoding, JogEncoding::Offset64);
        assert_eq!((j.steps_per_turn, j.inverted), (90, true));
    }

    #[test]
    fn midi_learn_compte_les_petits_retours_de_la_main() {
        // 100 pas en avant, 4 en arrière (complément à deux) : 96 pas par tour.
        let mut tour = vec![1u8; 100];
        tour.extend([127; 4]);
        let j = jog_appris(&tour).unwrap();
        assert_eq!(
            (j.encoding, j.steps_per_turn),
            (JogEncoding::TwosComplement, 96)
        );
    }

    #[test]
    fn midi_learn_ignore_un_jog_sans_pas_net() {
        let mut tour = vec![1u8; 10];
        tour.extend([127; 10]);
        let (mapping, sortie) = rejouer(&controleur(&tour));
        assert_eq!(mapping.unwrap().jog, None);
        assert!(sortie.contains("jog ignoré"), "{sortie}");
    }

    #[test]
    fn midi_learn_demande_les_controles_dans_l_ordre_du_ticket() {
        let (_, sortie) = rejouer(&controleur(&[2; 64]));
        let position = |mot: &str| {
            sortie
                .find(mot)
                .unwrap_or_else(|| panic!("{mot} : {sortie}"))
        };
        let ordre = [
            "bouton Green",
            "bouton Red",
            "bouton Blue",
            "bouton Euphoria",
            "bouton +",
            "bouton −",
            "Crossfader",
            "jog",
            "dial d'effets",
        ]
        .map(position);
        assert!(ordre.windows(2).all(|p| p[0] < p[1]), "{sortie}");
    }

    #[test]
    fn a_egalite_le_vote_retient_le_complement_a_deux() {
        // Deux valeurs extrêmes (1, 127), deux proches de 64 (66, 66).
        assert_eq!(
            detecter_jog(&[1, 127, 66, 66]),
            Some((JogEncoding::TwosComplement, -124))
        );
    }

    #[test]
    fn midi_learn_sans_aucun_controle_echoue() {
        let (mapping, _) = rejouer(&[]);
        assert!(mapping.unwrap_err().contains("aucun contrôle"));
    }

    fn texte(octets: Vec<u8>) -> String {
        String::from_utf8(octets).unwrap()
    }

    #[test]
    fn midi_list_ecrit_chaque_port_sur_sa_ligne() {
        let mut sortie = Vec::new();
        lister(
            || Ok(vec!["Mixette USB".into(), "loopMIDI Port".into()]),
            &mut sortie,
        )
        .unwrap();
        assert_eq!(texte(sortie), "Mixette USB\nloopMIDI Port\n");
    }

    #[test]
    fn midi_list_sans_port_le_dit() {
        let mut sortie = Vec::new();
        lister(|| Ok(vec![]), &mut sortie).unwrap();
        assert!(
            texte(sortie).contains("aucun port d'entrée MIDI"),
            "message attendu"
        );
    }

    #[test]
    fn midi_list_rend_l_erreur_du_systeme_midi() {
        let mut sortie = Vec::new();
        let erreur =
            lister(|| Err(MidiError::Init("pilote absent".into())), &mut sortie).unwrap_err();
        assert!(erreur.contains("pilote absent"), "{erreur}");
    }
}
