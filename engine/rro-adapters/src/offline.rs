//! `AudioBackend` hors ligne : rend le Mix en mémoire, par blocs de taille fixe.
//!
//! Sert d'horloge simulée aux tests et à l'export : chaque bloc rendu fait avancer l'Output Clock.

use rro_core::ports::{AudioBackend, BackendError};
use rro_core::{Renderer, TransportState, CHANNELS};

use crate::Script;

pub struct OfflineBackend {
    block_frames: usize,
    renderer: Option<Renderer>,
}

impl OfflineBackend {
    /// `block_frames` : taille des buffers passés au `Renderer` (128 en M1).
    pub fn new(block_frames: usize) -> Self {
        assert!(block_frames > 0, "taille de bloc nulle");
        Self {
            block_frames,
            renderer: None,
        }
    }

    pub fn renderer(&self) -> Option<&Renderer> {
        self.renderer.as_ref()
    }

    /// Rend des blocs jusqu'à l'état `Ended` (bloc de fin compris) et renvoie le PCM entrelacé.
    /// Échoue si le Mix n'est pas terminé après `max_frames` frames.
    pub fn render_until_ended(&mut self, max_frames: usize) -> Result<Vec<f32>, BackendError> {
        let renderer = self
            .renderer
            .as_mut()
            .ok_or_else(|| BackendError("backend hors ligne non démarré".into()))?;
        let mut out = Vec::new();
        let mut block = vec![0.0f32; self.block_frames * CHANNELS];
        while renderer.snapshot().state != TransportState::Ended {
            if out.len() / CHANNELS >= max_frames {
                return Err(BackendError(format!(
                    "Mix non terminé après {max_frames} frames"
                )));
            }
            renderer.render(&mut block);
            out.extend_from_slice(&block);
        }
        Ok(out)
    }

    /// Rejoue `script` : chaque commande s'applique au début du premier bloc dont l'Output Clock
    /// de départ est ≥ son `at`. S'arrête en `Ended` une fois toutes les commandes appliquées.
    pub fn render_script(
        &mut self,
        script: &Script,
        max_frames: usize,
    ) -> Result<Vec<f32>, BackendError> {
        let renderer = self
            .renderer
            .as_mut()
            .ok_or_else(|| BackendError("backend hors ligne non démarré".into()))?;
        let mut out = Vec::new();
        let mut block = vec![0.0f32; self.block_frames * CHANNELS];
        let mut pending = script.commands().iter().peekable();
        loop {
            let clock = renderer.snapshot().output_clock_frames;
            while let Some(scheduled) = pending.next_if(|s| s.at <= clock) {
                renderer.apply(scheduled.command);
            }
            if pending.peek().is_none() && renderer.snapshot().state == TransportState::Ended {
                return Ok(out);
            }
            if out.len() / CHANNELS >= max_frames {
                return Err(BackendError(format!(
                    "script non terminé après {max_frames} frames"
                )));
            }
            renderer.render(&mut block);
            out.extend_from_slice(&block);
        }
    }
}

impl AudioBackend for OfflineBackend {
    /// Rendu en mémoire : aucune latence entre le rendu et l'écoute.
    fn output_latency_frames(&self) -> i64 {
        0
    }

    fn start(&mut self, mut renderer: Renderer) -> Result<(), BackendError> {
        renderer.set_output_latency_frames(self.output_latency_frames());
        self.renderer = Some(renderer);
        Ok(())
    }
}
