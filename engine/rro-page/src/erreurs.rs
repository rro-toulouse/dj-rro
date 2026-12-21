//! Les erreurs de la façade (PRD M18, ticket 2) : un code stable et ses paramètres, que la page
//! traduit, et un message de secours. La page les lit en JSON dans `rro_page_last_error` ; le
//! format est décrit dans `docs/web/page.md`, « Errors ».

use rro_adapters::ChartError;
use rro_core::ports::{LoadError, MixError};
use serde_json::{json, Value};

/// Une erreur de la façade.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Erreur {
    /// Le code, stable : `PasStereo`, `DureeDifferente`…
    code: &'static str,
    /// Ses paramètres, un objet JSON aux clés en camelCase.
    params: Value,
    /// Le message de secours : en français pour un refus du Mix, que voit le joueur ; en anglais
    /// pour les erreurs internes.
    message: String,
}

impl Erreur {
    fn new(code: &'static str, params: Value, message: String) -> Self {
        Self {
            code,
            params,
            message,
        }
    }

    /// Un slot de validation inconnu : une erreur de la page, pas du Mix.
    pub(crate) fn slot_inconnu(slot: u32) -> Self {
        Self::new(
            "SlotInconnu",
            json!({ "slot": slot }),
            format!("unknown slot: {slot}"),
        )
    }

    /// Une Difficulté hors de 1 à 5.
    pub(crate) fn difficulte_inconnue(difficulte: u32) -> Self {
        Self::new(
            "DifficulteInconnue",
            json!({ "difficulte": difficulte }),
            format!("unknown Difficulty: {difficulte}"),
        )
    }

    /// Une durée de Mix négative ou NaN (`null` en JSON).
    pub(crate) fn duree_invalide(frames: f64) -> Self {
        Self::new(
            "DureeInvalide",
            json!({ "frames": frames }),
            format!("invalid Mix length: {frames}"),
        )
    }

    /// Un Chart, donné à `rro_page_create`, qui n'est pas en UTF-8.
    pub(crate) fn chart_non_utf8() -> Self {
        Self::new(
            "TexteNonUtf8",
            json!({ "fichier": "chart" }),
            "Chart: not UTF-8".to_owned(),
        )
    }

    /// Un Chart, donné à `rro_page_create`, refusé par le parseur : sans nom de fichier.
    pub(crate) fn chart(e: &ChartError) -> Self {
        let (element, index) = element(e.item.map(|(item, index)| (item.name(), index)));
        Self::new(
            "ChartInvalide",
            json!({ "element": element, "index": index, "detail": e.message }),
            format!("Chart: {e}"),
        )
    }

    pub(crate) fn lane_inconnue(lane: u32) -> Self {
        Self::new(
            "LaneInconnue",
            json!({ "lane": lane }),
            format!("unknown Lane: {lane}"),
        )
    }

    pub(crate) fn stem_manquant(lane: u32) -> Self {
        Self::new(
            "StemManquant",
            json!({ "lane": lane }),
            format!("missing Stem: Lane {lane}"),
        )
    }

    pub(crate) fn analyse_absente() -> Self {
        Self::new("AnalyseAbsente", json!({}), "no analysis".to_owned())
    }

    pub(crate) fn tempo_introuvable() -> Self {
        Self::new(
            "TempoIntrouvable",
            json!({}),
            "aucun tempo trouvé dans le Stem red".to_owned(),
        )
    }

    pub(crate) fn bpm_invalide(bpm: f64) -> Self {
        Self::new(
            "BpmInvalide",
            json!({ "bpm": bpm }),
            format!("le BPM doit être compris entre 20 et 400 : {bpm}"),
        )
    }

    pub(crate) fn mix_trop_court() -> Self {
        Self::new(
            "MixTropCourt",
            json!({}),
            "le Mix dure moins d'une mesure".to_owned(),
        )
    }

    pub(crate) fn stems_de_durees_differentes() -> Self {
        Self::new(
            "StemsDeDureesDifferentes",
            json!({}),
            "les trois Stems n'ont pas la même durée".to_owned(),
        )
    }

    /// Le JSON que lit la page.
    pub(crate) fn json(&self) -> String {
        json!({ "code": self.code, "params": self.params, "message": self.message }).to_string()
    }
}

/// L'élément d'un Chart en cause, ou `null` pour le document entier.
fn element(element: Option<(&str, usize)>) -> (Value, Value) {
    match element {
        Some((nom, index)) => (json!(nom), json!(index)),
        None => (Value::Null, Value::Null),
    }
}

impl From<MixError> for Erreur {
    fn from(e: MixError) -> Self {
        let message = e.to_string();
        let (code, params) = match e {
            MixError::FichierManquant { fichier } => {
                ("FichierManquant", json!({ "fichier": fichier }))
            }
            MixError::TexteNonUtf8 { fichier } => ("TexteNonUtf8", json!({ "fichier": fichier })),
            MixError::JsonIllisible { fichier, detail } => (
                "JsonIllisible",
                json!({ "fichier": fichier, "detail": detail }),
            ),
            MixError::FormatInconnu {
                fichier,
                format,
                attendu,
            } => (
                "FormatInconnu",
                json!({ "fichier": fichier, "format": format, "attendu": attendu }),
            ),
            MixError::StemDouble { flac, opus } => {
                ("StemDouble", json!({ "flac": flac, "opus": opus }))
            }
            MixError::CodecsMelanges { reference, fichier } => (
                "CodecsMelanges",
                json!({ "reference": reference, "fichier": fichier }),
            ),
            MixError::FrequenceInvalide {
                fichier,
                frequence,
                attendue,
            } => (
                "FrequenceInvalide",
                json!({ "fichier": fichier, "frequence": frequence, "attendue": attendue }),
            ),
            MixError::PasStereo { fichier, canaux } => {
                ("PasStereo", json!({ "fichier": fichier, "canaux": canaux }))
            }
            MixError::DureeDifferente {
                reference,
                frames_reference,
                fichier,
                frames,
            } => (
                "DureeDifferente",
                json!({
                    "reference": reference,
                    "framesReference": frames_reference,
                    "fichier": fichier,
                    "frames": frames,
                }),
            ),
            MixError::ChartInvalide {
                fichier,
                element: el,
                detail,
            } => {
                let (element, index) = element(el.as_ref().map(|(n, i)| (n.as_str(), *i)));
                (
                    "ChartInvalide",
                    json!({ "fichier": fichier, "element": element, "index": index, "detail": detail }),
                )
            }
            MixError::AudioIllisible { fichier, detail } => (
                "AudioIllisible",
                json!({ "fichier": fichier, "detail": detail }),
            ),
        };
        Self::new(code, params, message)
    }
}

impl From<LoadError> for Erreur {
    fn from(e: LoadError) -> Self {
        match e {
            LoadError::InvalidMix(e) => e.into(),
            // La validation lit des octets déjà en mémoire : aucune E/S.
            LoadError::Io { path, message } => Self::new(
                "Io",
                json!({ "fichier": path.display().to_string(), "detail": message }),
                format!("{}: {message}", path.display()),
            ),
        }
    }
}
