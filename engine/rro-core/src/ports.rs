//! Ports du moteur (engine.md §1) : traits implémentés dans `rro-adapters`.

use std::fmt;
use std::path::{Path, PathBuf};

use crate::{Difficulty, Mix, Renderer};

/// PCM décodé, tel que le fichier le contient : aucune conversion de fréquence ni de canaux.
#[derive(Debug, Clone, PartialEq)]
pub struct DecodedAudio {
    pub sample_rate: u32,
    pub channels: u16,
    /// Échantillons entrelacés, normalisés dans [−1 ; 1].
    pub samples: Vec<f32>,
}

/// Échec de chargement d'un Mix ou de décodage d'un fichier audio.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LoadError {
    /// Fichier absent ou illisible.
    Io { path: PathBuf, message: String },
    /// Contenu présent mais non conforme au format natif.
    InvalidMix(MixError),
}

impl fmt::Display for LoadError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            LoadError::Io { path, message } => write!(f, "{} : {message}", path.display()),
            LoadError::InvalidMix(erreur) => write!(f, "Mix invalide : {erreur}"),
        }
    }
}

/// La règle du format natif qu'un Mix enfreint, avec ses paramètres (PRD M18, ticket 2) : la page
/// la traduit d'après son code (`docs/web/page.md`, « Errors »). Les fichiers sont nommés comme
/// dans le Mix (`red.flac`, `samples/01.wav`).
///
/// `Display` en donne le message de secours, en français, affiché tant que la page ne traduit pas
/// les codes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MixError {
    /// Un fichier requis est absent.
    FichierManquant { fichier: String },
    /// Un fichier texte (`mix.json`, un Chart) n'est pas en UTF-8.
    TexteNonUtf8 { fichier: String },
    /// `mix.json` n'est pas du JSON attendu ; `detail` vient du parseur.
    JsonIllisible { fichier: String, detail: String },
    /// La version du format de `mix.json` n'est pas prise en charge.
    FormatInconnu {
        fichier: String,
        format: u32,
        attendu: u32,
    },
    /// Une Lane a deux Stems, un par codec.
    StemDouble { flac: String, opus: String },
    /// Les Stems n'ont pas tous le codec de `reference`, le Stem green.
    CodecsMelanges { reference: String, fichier: String },
    /// Un fichier audio n'est pas à la fréquence du moteur.
    FrequenceInvalide {
        fichier: String,
        frequence: u32,
        attendue: u32,
    },
    /// Un fichier audio n'est pas en stéréo.
    PasStereo { fichier: String, canaux: u16 },
    /// Un Stem n'a pas la durée de `reference`, le Stem green.
    DureeDifferente {
        reference: String,
        frames_reference: usize,
        fichier: String,
        frames: usize,
    },
    /// Un Chart est refusé. `element` est le tableau (`marker`, `note`, `zone`) et l'index de
    /// l'élément en cause, absent quand c'est le document entier ; `detail` vient du parseur.
    ChartInvalide {
        fichier: String,
        element: Option<(String, usize)>,
        detail: String,
    },
    /// Un fichier audio est illisible ; `detail` vient du décodeur.
    AudioIllisible { fichier: String, detail: String },
}

impl fmt::Display for MixError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            MixError::FichierManquant { fichier } => write!(f, "{fichier} manquant"),
            MixError::TexteNonUtf8 { fichier } => write!(f, "{fichier} n'est pas en UTF-8"),
            MixError::JsonIllisible { fichier, detail } => write!(f, "{fichier} : {detail}"),
            MixError::FormatInconnu {
                fichier,
                format,
                attendu,
            } => write!(
                f,
                "{fichier} : format {format} non pris en charge (format {attendu} attendu)"
            ),
            MixError::StemDouble { flac, opus } => {
                write!(f, "{flac} et {opus} : un seul fichier par Lane")
            }
            MixError::CodecsMelanges { reference, fichier } => write!(
                f,
                "{reference} et {fichier} : les trois Stems doivent avoir le même codec"
            ),
            MixError::FrequenceInvalide {
                fichier,
                frequence,
                attendue,
            } => write!(f, "{fichier} est en {frequence} Hz, {attendue} Hz attendus"),
            MixError::PasStereo { fichier, canaux } => {
                let pluriel = if *canaux > 1 { "canaux" } else { "canal" };
                write!(f, "{fichier} a {canaux} {pluriel}, stéréo attendue")
            }
            MixError::DureeDifferente {
                reference,
                frames_reference,
                fichier,
                frames,
            } => write!(
                f,
                "durées inégales : {reference} a {frames_reference} frames, {fichier} en a {frames}"
            ),
            MixError::ChartInvalide {
                fichier,
                element: Some((element, index)),
                detail,
            } => write!(f, "{fichier} : {element} {index} : {detail}"),
            MixError::ChartInvalide {
                fichier,
                element: None,
                detail,
            } => write!(f, "{fichier} : {detail}"),
            MixError::AudioIllisible { fichier, detail } => write!(f, "{fichier} : {detail}"),
        }
    }
}

impl std::error::Error for MixError {}

impl std::error::Error for LoadError {}

/// Échec d'ouverture ou de pilotage d'une sortie audio.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BackendError(pub String);

impl fmt::Display for BackendError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "sortie audio : {}", self.0)
    }
}

impl std::error::Error for BackendError {}

/// Décode un fichier audio en PCM.
pub trait AudioDecoder {
    fn decode(&self, path: &Path) -> Result<DecodedAudio, LoadError>;
}

/// Charge un Mix prêt à jouer (PCM décodé) depuis son emplacement, avec le Chart de la
/// Difficulté demandée. Sans Difficulté, la Timeline du Mix est vide.
pub trait MixSource {
    fn load(&self, path: &Path, difficulty: Option<Difficulty>) -> Result<Mix, LoadError>;
}

/// Sortie audio : reçoit le `Renderer` du moteur et l'appelle pour chaque buffer de sortie.
pub trait AudioBackend {
    /// Latence de sortie annoncée, en frames : délai entre le rendu d'une frame et le moment où
    /// elle est entendue. `start` la transmet au `Renderer` (`Renderer::set_output_latency_frames`).
    fn output_latency_frames(&self) -> i64;

    fn start(&mut self, renderer: Renderer) -> Result<(), BackendError>;
}

/// Erreur d'un `SettingsStore` (lecture ou écriture du stockage, contenu invalide).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SettingsError(pub String);

impl fmt::Display for SettingsError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "réglages : {}", self.0)
    }
}

impl std::error::Error for SettingsError {}

/// Réglages persistants (calibration, offsets, préférences ; engine.md §1),
/// rangés par section. Le cœur ne dépend pas de serde : chaque section est un texte JSON opaque,
/// que l'adapter concerné sérialise et relit.
pub trait SettingsStore {
    /// Texte JSON de la section, ou `None` si elle n'existe pas.
    fn load(&self, section: &str) -> Result<Option<String>, SettingsError>;
    /// Remplace la section par `json`, sans toucher aux autres.
    fn save(&mut self, section: &str, json: &str) -> Result<(), SettingsError>;
}
