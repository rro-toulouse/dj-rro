//! Harnais des tests de la façade : il joue le rôle du worklet, en natif, par l'API C de
//! `rro-web`. Les Stems sont décodés par `symphonia`, là où le navigateur utilisera
//! `decodeAudioData`.

#![allow(dead_code)] // Chaque binaire de test n'utilise qu'une partie du harnais.

use std::path::{Path, PathBuf};

use rro_adapters::SymphoniaDecoder;
use rro_core::ports::AudioDecoder;
use rro_web::*;

pub fn golden_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../tests/golden")
}

/// Un moteur de la façade, libéré à la fin du test.
pub struct Moteur(pub *mut Engine);

impl Moteur {
    pub fn new() -> Self {
        Self(rro_engine_new())
    }

    /// Copie le texte `octets` dans le slot `slot`.
    pub fn fichier(&mut self, slot: u32, octets: &[u8]) {
        let ptr = unsafe { rro_file_alloc(self.0, slot, octets.len() as u32) };
        unsafe { std::ptr::copy_nonoverlapping(octets.as_ptr(), ptr, octets.len()) };
    }

    /// Copie le PCM entrelacé `samples` (`channels` canaux) dans le slot `slot`.
    pub fn audio(&mut self, slot: u32, samples: &[f32], channels: u32) {
        let frames = samples.len() as u32 / channels;
        let ptr = unsafe { rro_audio_alloc(self.0, slot, frames, channels) };
        unsafe { std::ptr::copy_nonoverlapping(samples.as_ptr(), ptr, samples.len()) };
    }

    /// Charge les fichiers déjà copiés, avec le Chart de `difficulty` (0 : sans Chart).
    pub fn charger(&mut self, difficulty: u32) -> Result<(), String> {
        if unsafe { rro_mix_load(self.0, difficulty) } == 0 {
            return Ok(());
        }
        let message = unsafe {
            std::slice::from_raw_parts(rro_last_error(self.0), rro_last_error_len(self.0) as usize)
        };
        Err(String::from_utf8(message.to_vec()).expect("erreur en UTF-8"))
    }

    /// Copie le Mix natif du dossier `dossier` dans le moteur et le charge. Seul le Chart de
    /// `difficulty` est copié, et tous les samples du dossier, comme le fera le navigateur.
    pub fn charger_dossier(&mut self, dossier: &Path, difficulty: u32) -> Result<(), String> {
        self.fichier(
            SLOT_MIX_JSON,
            &std::fs::read(dossier.join("mix.json")).expect("mix.json"),
        );
        if difficulty > 0 {
            let nom = rro_core::Difficulty::ALL[difficulty as usize - 1].name();
            self.fichier(
                SLOT_CHART,
                &std::fs::read(dossier.join(format!("chart_{nom}.json"))).expect("chart"),
            );
        }
        for (slot, nom) in [
            (SLOT_GREEN, "green.flac"),
            (SLOT_BLUE, "blue.flac"),
            (SLOT_RED, "red.flac"),
        ] {
            let audio = SymphoniaDecoder.decode(&dossier.join(nom)).expect(nom);
            self.audio(slot, &audio.samples, u32::from(audio.channels));
        }
        if let Ok(samples) = std::fs::read_dir(dossier.join("samples")) {
            for entree in samples {
                let chemin = entree.expect("sample").path();
                let n: u32 = chemin
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .and_then(|s| s.parse().ok())
                    .expect("samples/NN.wav");
                let audio = SymphoniaDecoder.decode(&chemin).expect("sample");
                self.audio(SLOT_SAMPLE + n, &audio.samples, u32::from(audio.channels));
            }
        }
        self.charger(difficulty)
    }

    /// Verse `commandes` dans le tampon d'attente ; renvoie le nombre de commandes refusées.
    pub fn soumettre(&mut self, commandes: &[CommandMessage]) -> u32 {
        let inbox = unsafe { rro_inbox(self.0) };
        assert!(commandes.len() <= INBOX_CAPACITY);
        unsafe { std::ptr::copy_nonoverlapping(commandes.as_ptr(), inbox, commandes.len()) };
        unsafe { rro_submit(self.0, commandes.len() as u32) }
    }

    /// Rend un bloc de `frames` frames ; renvoie le PCM entrelacé et les Engine Events publiés.
    pub fn rendre(&mut self, frames: u32) -> (Vec<f32>, Vec<EventMessage>) {
        let n = unsafe { rro_render(self.0, frames) } as usize;
        let gauche = unsafe { std::slice::from_raw_parts(rro_left(self.0), frames as usize) };
        let droite = unsafe { std::slice::from_raw_parts(rro_right(self.0), frames as usize) };
        let pcm = gauche
            .iter()
            .zip(droite)
            .flat_map(|(&l, &r)| [l, r])
            .collect();
        let events = unsafe { std::slice::from_raw_parts(rro_events(self.0), n) }.to_vec();
        (pcm, events)
    }

    /// Journal des commandes appliquées par le dernier bloc rendu.
    pub fn journal(&self) -> Vec<CommandMessage> {
        let n = unsafe { rro_journal_len(self.0) } as usize;
        unsafe { std::slice::from_raw_parts(rro_journal(self.0), n) }.to_vec()
    }

    pub fn snapshot(&self) -> SnapshotMessage {
        unsafe { *rro_snapshot(self.0) }
    }

    /// Rend des blocs de 128 frames jusqu'à ce que toutes les commandes soient appliquées et le
    /// Mix terminé, comme `OfflineBackend::render_script`.
    pub fn rendre_jusqu_a_la_fin(&mut self, max_frames: usize) -> Vec<f32> {
        let mut rendu = Vec::new();
        loop {
            let snap = self.snapshot();
            if snap.commands_pending == 0 && snap.state == STATE_ENDED {
                return rendu;
            }
            assert!(
                rendu.len() / 2 < max_frames,
                "Mix non terminé après {max_frames} frames"
            );
            rendu.extend(self.rendre(128).0);
        }
    }
}

impl Drop for Moteur {
    fn drop(&mut self) {
        unsafe { rro_engine_free(self.0) };
    }
}
