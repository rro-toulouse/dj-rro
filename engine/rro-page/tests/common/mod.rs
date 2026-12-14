//! Harnais des tests de la façade : il joue le rôle de la page, en natif, par l'API C de
//! `rro-page`.

#![allow(dead_code)] // Chaque binaire de test n'utilise qu'une partie du harnais.

use std::path::{Path, PathBuf};

use rro_adapters::SymphoniaDecoder;
use rro_core::ports::AudioDecoder;
use rro_page::*;

pub const EASY: u32 = 2;
pub const EXPERT: u32 = 5;

pub fn golden_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../tests/golden")
}

/// Durée du Mix du dossier `dossier`, en frames : celle de son Stem Green.
pub fn frames_du_mix(dossier: &Path) -> f64 {
    let audio = SymphoniaDecoder
        .decode(&dossier.join("green.flac"))
        .expect("green.flac");
    (audio.samples.len() / usize::from(audio.channels)) as f64
}

/// Une façade, libérée à la fin du test.
pub struct Facade(pub *mut Page);

/// Ce qu'a rendu un `update`.
#[derive(Debug, Clone, Default)]
pub struct Sortie {
    pub results: Vec<ResultMessage>,
    pub commands: Vec<JudgeCommandMessage>,
    pub state: StateMessage,
}

impl Facade {
    pub fn new() -> Self {
        Self(rro_page_new())
    }

    /// Crée le Judge du Chart `chart`, pour la Difficulté `difficulty` (1 à 5) et un Mix de
    /// `frames` frames.
    pub fn creer(&mut self, chart: &[u8], difficulty: u32, frames: f64) -> Result<(), String> {
        let ptr = unsafe { rro_page_chart_alloc(self.0, chart.len() as u32) };
        unsafe { std::ptr::copy_nonoverlapping(chart.as_ptr(), ptr, chart.len()) };
        if unsafe { rro_page_create(self.0, difficulty, frames) } == 0 {
            return Ok(());
        }
        Err(self.erreur())
    }

    /// Crée le Judge du Chart de `difficulty` du Mix `dossier`.
    pub fn creer_depuis(&mut self, dossier: &Path, difficulty: u32) -> Result<(), String> {
        let nom = rro_core::Difficulty::ALL[difficulty as usize - 1].name();
        let chart = std::fs::read(dossier.join(format!("chart_{nom}.json"))).expect("chart");
        self.creer(&chart, difficulty, frames_du_mix(dossier))
    }

    /// Le texte de la dernière erreur : son JSON (`docs/web/page.md`, « Errors »).
    pub fn erreur_json(&self) -> String {
        let message = unsafe {
            std::slice::from_raw_parts(
                rro_page_last_error(self.0),
                rro_page_last_error_len(self.0) as usize,
            )
        };
        String::from_utf8(message.to_vec()).expect("erreur en UTF-8")
    }

    /// Le code et les paramètres de la dernière erreur.
    pub fn code(&self) -> (String, serde_json::Value) {
        let json: serde_json::Value =
            serde_json::from_str(&self.erreur_json()).expect("erreur en JSON");
        (
            json["code"].as_str().expect("code").to_owned(),
            json["params"].clone(),
        )
    }

    /// Le message de secours de la dernière erreur.
    pub fn erreur(&self) -> String {
        let json: serde_json::Value =
            serde_json::from_str(&self.erreur_json()).expect("erreur en JSON");
        json["message"].as_str().expect("message").to_owned()
    }

    pub fn notes(&self) -> Vec<NoteMessage> {
        unsafe { tranche(rro_page_notes(self.0), rro_page_note_count(self.0)) }
    }

    pub fn zones(&self) -> Vec<ZoneMessage> {
        unsafe { tranche(rro_page_zones(self.0), rro_page_zone_count(self.0)) }
    }

    pub fn markers(&self) -> Vec<MarkerMessage> {
        unsafe { tranche(rro_page_markers(self.0), rro_page_marker_count(self.0)) }
    }

    pub fn state(&self) -> StateMessage {
        unsafe { *rro_page_state(self.0) }
    }

    /// Copie `events` dans le tampon des Engine Events et juge à `position`.
    pub fn update(&mut self, events: &[rro_web::EventMessage], position: f64) -> Sortie {
        assert!(events.len() <= EVENT_CAPACITY);
        let tampon = unsafe { rro_page_events(self.0) };
        for (i, e) in events.iter().enumerate() {
            // Même disposition de 16 octets des deux côtés (tests/disposition.rs).
            unsafe {
                *tampon.add(i) = EventMessage {
                    kind: e.kind,
                    arg: e.arg,
                    position: e.position,
                }
            };
        }
        let n = unsafe { rro_page_update(self.0, events.len() as u32, position) };
        let state = self.state();
        assert_eq!(n, state.result_count);
        Sortie {
            results: unsafe { tranche(rro_page_results(self.0), n) },
            commands: unsafe { tranche(rro_page_commands(self.0), state.command_count) },
            state,
        }
    }
}

impl Drop for Facade {
    fn drop(&mut self) {
        unsafe { rro_page_free(self.0) };
    }
}

/// Copie `n` éléments depuis `ptr`.
///
/// # Safety
/// `ptr` désigne `n` éléments valides.
unsafe fn tranche<T: Copy>(ptr: *const T, n: u32) -> Vec<T> {
    if n == 0 {
        return Vec::new();
    }
    unsafe { std::slice::from_raw_parts(ptr, n as usize) }.to_vec()
}
