//! Mapping JSON d'un contrôleur MIDI : quels messages donnent quels contrôles.
//!
//! La lecture parcourt le JSON à la main plutôt que par `serde` : chaque refus nomme le champ
//! fautif par son chemin pointé (`jog.steps_per_turn`), quel que soit le défaut.

use std::fmt;

use rro_core::buttons;
use rro_core::ports::{SettingsError, SettingsStore};
use serde::Serialize;
use serde_json::{Map, Value};

/// Mapping refusé : `field` nomme le champ fautif (chemin pointé, `buttons.green.note`) ;
/// `mapping` désigne le document entier.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MidiMappingError {
    pub field: String,
    pub reason: String,
}

impl fmt::Display for MidiMappingError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "mapping MIDI invalide, champ « {} » : {}",
            self.field, self.reason
        )
    }
}

impl std::error::Error for MidiMappingError {}

fn error(field: &str, reason: impl Into<String>) -> MidiMappingError {
    MidiMappingError {
        field: field.to_string(),
        reason: reason.into(),
    }
}

/// Une note : Note On appuie le bouton, Note Off (ou Note On de vélocité 0) le relâche.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct NoteBinding {
    /// Numéro de note, 0 à 127.
    pub note: u8,
    /// Canal MIDI, 1 à 16 ; absent, tous les canaux.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub channel: Option<u8>,
}

/// Un CC absolu (0 à 127), pour le dial d'effets : 0 → 0, 127 → 1.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct CcBinding {
    /// Numéro de contrôleur, 0 à 127.
    pub cc: u8,
    /// Canal MIDI, 1 à 16 ; absent, tous les canaux.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub channel: Option<u8>,
}

/// Le Crossfader sur un CC absolu : 0 → −1 (Green), 64 → 0, 127 → +1 (Blue).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct CrossfaderBinding {
    pub cc: u8,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub channel: Option<u8>,
    /// Retourne le sens : 0 → +1 (Blue), 127 → −1 (Green). `false` par défaut.
    pub inverted: bool,
}

/// Codage d'un CC relatif : comment une valeur 0 à 127 donne un nombre de pas signé.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum JogEncoding {
    /// Complément à deux sur 7 bits : 1 à 63 = +1 à +63, 127 à 64 = −1 à −64.
    TwosComplement,
    /// Centré sur 64 : 65 = +1, 63 = −1, 0 = −64, 127 = +63.
    #[serde(rename = "offset_64")]
    Offset64,
}

impl JogEncoding {
    /// Pas signés d'une valeur de CC relatif (0 à 127).
    pub fn steps(self, value: u8) -> i32 {
        let value = i32::from(value & 0x7F);
        match self {
            JogEncoding::TwosComplement if value >= 64 => value - 128,
            JogEncoding::TwosComplement => value,
            JogEncoding::Offset64 => value - 64,
        }
    }
}

/// Fenêtre glissante par défaut de la Platter Speed du jog, comme la platine Wii (#74).
pub const DEFAULT_JOG_WINDOW_MS: u32 = 80;
/// Fenêtre glissante la plus longue acceptée, en ms.
pub const MAX_JOG_WINDOW_MS: u32 = 60_000;

/// Le jog sur un CC relatif : il donne la Platter Speed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct JogBinding {
    pub cc: u8,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub channel: Option<u8>,
    pub encoding: JogEncoding,
    /// Pas par tour de jog, au moins 1.
    pub steps_per_turn: u16,
    /// Retourne le sens de rotation. `false` par défaut.
    pub inverted: bool,
    /// Fenêtre glissante de la Platter Speed, en ms, de 1 à 60 000. 80 par défaut.
    pub window_ms: u32,
}

/// Les boutons du mapping ; un bouton absent n'est pas joué par ce contrôleur.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
pub struct MidiButtons {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub green: Option<NoteBinding>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub red: Option<NoteBinding>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub blue: Option<NoteBinding>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub euphoria: Option<NoteBinding>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub plus: Option<NoteBinding>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub minus: Option<NoteBinding>,
}

/// Noms JSON des boutons et leurs bits logiques `buttons::*`.
const BUTTON_NAMES: [(&str, u32); 6] = [
    ("green", buttons::GREEN),
    ("red", buttons::RED),
    ("blue", buttons::BLUE),
    ("euphoria", buttons::EUPHORIA),
    ("plus", buttons::PLUS),
    ("minus", buttons::MINUS),
];

impl MidiButtons {
    fn slots(&self) -> [(&'static str, u32, Option<NoteBinding>); 6] {
        let b = [
            self.green,
            self.red,
            self.blue,
            self.euphoria,
            self.plus,
            self.minus,
        ];
        std::array::from_fn(|i| (BUTTON_NAMES[i].0, BUTTON_NAMES[i].1, b[i]))
    }

    fn slot_mut(&mut self, name: &str) -> Option<&mut Option<NoteBinding>> {
        Some(match name {
            "green" => &mut self.green,
            "red" => &mut self.red,
            "blue" => &mut self.blue,
            "euphoria" => &mut self.euphoria,
            "plus" => &mut self.plus,
            "minus" => &mut self.minus,
            _ => return None,
        })
    }

    /// Bit du bouton lié à la note `note` reçue sur `channel` (1 à 16).
    pub(super) fn bit_for(&self, note: u8, channel: u8) -> Option<u32> {
        self.slots()
            .iter()
            .find(|(_, _, b)| b.is_some_and(|b| b.note == note && accepts(b.channel, channel)))
            .map(|(_, bit, _)| *bit)
    }
}

/// Mapping d'un contrôleur MIDI. Chaque contrôle est facultatif, mais il en faut au moins un.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
pub struct MidiMapping {
    pub buttons: MidiButtons,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub crossfader: Option<CrossfaderBinding>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub effects_dial: Option<CcBinding>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub jog: Option<JogBinding>,
}

/// Section des réglages qui contient les mappings, un par contrôleur.
const SETTINGS_SECTION: &str = "midi";

/// Type de message d'un contrôle, pour détecter deux contrôles sur un même message.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Kind {
    Note,
    Cc,
}

impl MidiMapping {
    /// Lit et valide un mapping JSON.
    pub fn from_json(json: &str) -> Result<Self, MidiMappingError> {
        let value: Value = serde_json::from_str(json)
            .map_err(|e| error("mapping", format!("JSON illisible : {e}")))?;
        Self::from_value(&value)
    }

    fn from_value(value: &Value) -> Result<Self, MidiMappingError> {
        let mut mapping = Self::default();
        for (key, value) in object(value, "mapping")? {
            match key.as_str() {
                "buttons" => {
                    for (name, value) in object(value, "buttons")? {
                        let field = format!("buttons.{name}");
                        let slot = mapping
                            .buttons
                            .slot_mut(name)
                            .ok_or_else(|| error(&field, "bouton inconnu"))?;
                        let mut f = Fields::new(value, &field)?;
                        *slot = Some(NoteBinding {
                            note: f.data_byte("note")?,
                            channel: f.channel()?,
                        });
                        f.finish()?;
                    }
                }
                "crossfader" => {
                    let mut f = Fields::new(value, "crossfader")?;
                    mapping.crossfader = Some(CrossfaderBinding {
                        cc: f.data_byte("cc")?,
                        channel: f.channel()?,
                        inverted: f.flag("inverted")?,
                    });
                    f.finish()?;
                }
                "effects_dial" => {
                    let mut f = Fields::new(value, "effects_dial")?;
                    mapping.effects_dial = Some(CcBinding {
                        cc: f.data_byte("cc")?,
                        channel: f.channel()?,
                    });
                    f.finish()?;
                }
                "jog" => {
                    let mut f = Fields::new(value, "jog")?;
                    mapping.jog = Some(JogBinding {
                        cc: f.data_byte("cc")?,
                        channel: f.channel()?,
                        encoding: f.encoding()?,
                        steps_per_turn: f.required_number("steps_per_turn", u16::MAX.into())?
                            as u16,
                        inverted: f.flag("inverted")?,
                        window_ms: f
                            .number("window_ms", MAX_JOG_WINDOW_MS.into())?
                            .map_or(DEFAULT_JOG_WINDOW_MS, |v| v as u32),
                    });
                    f.finish()?;
                }
                _ => return Err(error(key, "champ inconnu")),
            }
        }
        mapping.validate()?;
        Ok(mapping)
    }

    /// Le mapping en JSON, relisible par `from_json`.
    pub fn to_json(&self) -> String {
        serde_json::to_string_pretty(self).unwrap_or_default()
    }

    /// Vérifie un mapping, lu ou construit en code : bornes des champs, au moins un contrôle, et
    /// jamais deux contrôles sur un même message.
    pub fn validate(&self) -> Result<(), MidiMappingError> {
        // (champ, type, numéro, canal) de chaque contrôle, dans l'ordre du JSON.
        let mut controls: Vec<(String, Kind, u8, Option<u8>)> = Vec::new();
        for (name, _, binding) in self.buttons.slots() {
            if let Some(b) = binding {
                controls.push((format!("buttons.{name}"), Kind::Note, b.note, b.channel));
            }
        }
        if let Some(c) = self.crossfader {
            controls.push(("crossfader".into(), Kind::Cc, c.cc, c.channel));
        }
        if let Some(d) = self.effects_dial {
            controls.push(("effects_dial".into(), Kind::Cc, d.cc, d.channel));
        }
        if let Some(j) = self.jog {
            controls.push(("jog".into(), Kind::Cc, j.cc, j.channel));
            if j.steps_per_turn == 0 {
                return Err(error("jog.steps_per_turn", "au moins 1 pas par tour"));
            }
            if !(1..=MAX_JOG_WINDOW_MS).contains(&j.window_ms) {
                return Err(error(
                    "jog.window_ms",
                    format!("une fenêtre de 1 à {MAX_JOG_WINDOW_MS} ms est attendue"),
                ));
            }
        }
        if controls.is_empty() {
            return Err(error("mapping", "aucun contrôle n'est lié"));
        }
        for (i, (field, kind, number, channel)) in controls.iter().enumerate() {
            let number_field = match kind {
                Kind::Note => format!("{field}.note"),
                Kind::Cc => format!("{field}.cc"),
            };
            if *number > 127 {
                return Err(error(&number_field, "un entier de 0 à 127 est attendu"));
            }
            if channel.is_some_and(|c| !(1..=16).contains(&c)) {
                return Err(error(
                    &format!("{field}.channel"),
                    "un canal de 1 à 16 est attendu",
                ));
            }
            let clash = controls[..i].iter().find(|(_, k, n, c)| {
                k == kind && n == number && (c.is_none() || channel.is_none() || c == channel)
            });
            if let Some((other, ..)) = clash {
                return Err(error(
                    &number_field,
                    format!("message déjà lié à « {other} »"),
                ));
            }
        }
        Ok(())
    }

    /// Mapping enregistré pour `controller` dans la section `"midi"` des réglages ; `None` s'il
    /// n'y en a pas.
    pub fn load(
        store: &dyn SettingsStore,
        controller: &str,
    ) -> Result<Option<Self>, SettingsError> {
        let Some(section) = store.load(SETTINGS_SECTION)? else {
            return Ok(None);
        };
        let mappings: Value = serde_json::from_str(&section)
            .map_err(|e| SettingsError(format!("section « midi » invalide : {e}")))?;
        if !mappings.is_object() {
            return Err(section_pas_un_objet());
        }
        let Some(value) = mappings.get(controller) else {
            return Ok(None);
        };
        Self::from_value(value).map(Some).map_err(|e| {
            SettingsError(format!(
                "section « midi », contrôleur « {controller} » : {e}"
            ))
        })
    }

    /// Enregistre le mapping de `controller`, sans toucher à ceux des autres contrôleurs.
    pub fn save(
        &self,
        store: &mut dyn SettingsStore,
        controller: &str,
    ) -> Result<(), SettingsError> {
        // Une section illisible est refusée, comme par `load`, plutôt qu'écrasée : elle peut
        // contenir les mappings d'autres contrôleurs.
        let mut mappings = match store.load(SETTINGS_SECTION)? {
            Some(section) => match serde_json::from_str(&section) {
                Ok(Value::Object(m)) => m,
                _ => return Err(section_pas_un_objet()),
            },
            None => Map::new(),
        };
        let value = serde_json::to_value(self).map_err(|e| SettingsError(e.to_string()))?;
        mappings.insert(controller.to_string(), value);
        store.save(SETTINGS_SECTION, &Value::Object(mappings).to_string())
    }
}

/// La section `"midi"` doit être un objet, avec un mapping par contrôleur.
fn section_pas_un_objet() -> SettingsError {
    SettingsError("section « midi » invalide : un objet par contrôleur est attendu".to_string())
}

/// Un contrôle sans canal accepte tous les canaux.
pub(super) fn accepts(bound: Option<u8>, channel: u8) -> bool {
    bound.is_none_or(|c| c == channel)
}

fn object<'a>(value: &'a Value, field: &str) -> Result<&'a Map<String, Value>, MidiMappingError> {
    value
        .as_object()
        .ok_or_else(|| error(field, "un objet JSON est attendu"))
}

/// Les champs d'un objet du mapping : chaque lecture retire son champ, `finish` refuse le reste.
struct Fields<'a> {
    path: &'a str,
    rest: Map<String, Value>,
}

impl<'a> Fields<'a> {
    fn new(value: &Value, path: &'a str) -> Result<Self, MidiMappingError> {
        Ok(Self {
            path,
            rest: object(value, path)?.clone(),
        })
    }

    fn field(&self, key: &str) -> String {
        format!("{}.{key}", self.path)
    }

    fn take(&mut self, key: &str) -> Option<Value> {
        self.rest.remove(key)
    }

    fn required(&mut self, key: &str) -> Result<Value, MidiMappingError> {
        self.take(key)
            .ok_or_else(|| error(&self.field(key), "champ manquant"))
    }

    /// Entier facultatif de 0 à `max` ; les bornes du domaine sont vérifiées par `validate`.
    fn number(&mut self, key: &str, max: u64) -> Result<Option<u64>, MidiMappingError> {
        let Some(value) = self.take(key) else {
            return Ok(None);
        };
        value
            .as_u64()
            .filter(|&v| v <= max)
            .map(Some)
            .ok_or_else(|| {
                error(
                    &self.field(key),
                    format!("un entier de 0 à {max} est attendu"),
                )
            })
    }

    fn required_number(&mut self, key: &str, max: u64) -> Result<u64, MidiMappingError> {
        self.number(key, max)?
            .ok_or_else(|| error(&self.field(key), "champ manquant"))
    }

    /// Octet de données MIDI ; `validate` le borne à 127.
    fn data_byte(&mut self, key: &str) -> Result<u8, MidiMappingError> {
        self.required_number(key, u8::MAX.into()).map(|v| v as u8)
    }

    /// Canal MIDI, facultatif ; `validate` le borne de 1 à 16.
    fn channel(&mut self) -> Result<Option<u8>, MidiMappingError> {
        Ok(self.number("channel", u8::MAX.into())?.map(|v| v as u8))
    }

    /// Booléen facultatif, `false` par défaut.
    fn flag(&mut self, key: &str) -> Result<bool, MidiMappingError> {
        match self.take(key) {
            None => Ok(false),
            Some(Value::Bool(b)) => Ok(b),
            Some(_) => Err(error(&self.field(key), "true ou false est attendu")),
        }
    }

    fn encoding(&mut self) -> Result<JogEncoding, MidiMappingError> {
        match self.required("encoding")?.as_str() {
            Some("twos_complement") => Ok(JogEncoding::TwosComplement),
            Some("offset_64") => Ok(JogEncoding::Offset64),
            _ => Err(error(
                &self.field("encoding"),
                "« twos_complement » ou « offset_64 » est attendu",
            )),
        }
    }

    /// Refuse les champs que personne n'a lus.
    fn finish(self) -> Result<(), MidiMappingError> {
        match self.rest.keys().next() {
            Some(key) => Err(error(&self.field(key), "champ inconnu")),
            None => Ok(()),
        }
    }
}
