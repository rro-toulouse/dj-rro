//! `SettingsStore` en fichier JSON : un objet dont chaque clé est une section.

use std::path::{Path, PathBuf};

use rro_core::ports::{SettingsError, SettingsStore};
use serde_json::{Map, Value};

pub struct JsonSettingsStore {
    path: PathBuf,
}

impl JsonSettingsStore {
    pub fn new(path: impl Into<PathBuf>) -> Self {
        Self { path: path.into() }
    }

    /// Emplacement par défaut : `%APPDATA%\rro\settings.json` (sinon le dossier courant).
    pub fn default_path() -> PathBuf {
        std::env::var_os("APPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("."))
            .join("rro")
            .join("settings.json")
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    fn erreur(&self, detail: impl std::fmt::Display) -> SettingsError {
        SettingsError(format!("{} : {detail}", self.path.display()))
    }

    /// Toutes les sections ; un fichier absent donne un objet vide.
    fn read_all(&self) -> Result<Map<String, Value>, SettingsError> {
        let texte = match std::fs::read_to_string(&self.path) {
            Ok(texte) => texte,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Map::new()),
            Err(e) => return Err(self.erreur(e)),
        };
        match serde_json::from_str::<Value>(&texte).map_err(|e| self.erreur(e))? {
            Value::Object(sections) => Ok(sections),
            _ => Err(self.erreur("le fichier doit contenir un objet JSON")),
        }
    }
}

impl SettingsStore for JsonSettingsStore {
    fn load(&self, section: &str) -> Result<Option<String>, SettingsError> {
        Ok(self.read_all()?.get(section).map(Value::to_string))
    }

    fn save(&mut self, section: &str, json: &str) -> Result<(), SettingsError> {
        let valeur: Value = serde_json::from_str(json)
            .map_err(|e| self.erreur(format!("section « {section} » invalide : {e}")))?;
        let mut sections = self.read_all()?;
        sections.insert(section.to_string(), valeur);
        let texte =
            serde_json::to_string_pretty(&Value::Object(sections)).map_err(|e| self.erreur(e))?;
        if let Some(dossier) = self.path.parent().filter(|d| !d.as_os_str().is_empty()) {
            std::fs::create_dir_all(dossier).map_err(|e| self.erreur(e))?;
        }
        // Écriture complète dans un fichier voisin, puis renommage : une coupure au milieu ne
        // corrompt pas les réglages.
        let temporaire = self.path.with_extension("json.tmp");
        std::fs::write(&temporaire, texte).map_err(|e| self.erreur(e))?;
        std::fs::rename(&temporaire, &self.path).map_err(|e| self.erreur(e))
    }
}
