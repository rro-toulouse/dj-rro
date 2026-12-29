//! Ce que les décodeurs de platine ont en commun dans l'API C : un tampon où le JS écrit chaque
//! rapport, et le dernier Turntable State décodé. Les fonctions `extern "C"` de chaque platine
//! (`wii`, `ps3`) ne font que l'appeler.

use rro_adapters::ReportDecoder;
use rro_core::TurntableState;

/// Turntable State publié par un décodeur : 24 octets, sans entier 64 bits (un `BigInt` en JS
/// allouerait).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct TurntableStateMessage {
    /// Platter Speed, en tours/s, + = sens horaire.
    pub platter_speed: f32,
    /// Boutons appuyés (`buttons::*`).
    pub buttons: u32,
    /// Crossfader, [−1 ; +1].
    pub crossfader: f32,
    /// Dial d'effets filtré, [0 ; 1[.
    pub effects_dial: f32,
    /// Horodatage du rapport, en µs (celui passé à `push`).
    pub timestamp_us: f64,
}

impl From<&TurntableState> for TurntableStateMessage {
    fn from(state: &TurntableState) -> Self {
        Self {
            platter_speed: state.platter_speed,
            buttons: state.buttons,
            crossfader: state.crossfader,
            effects_dial: state.effects_dial,
            timestamp_us: state.timestamp_us as f64,
        }
    }
}

/// Un décodeur et son tampon de rapport de `N` octets.
pub struct DecoderHandle<D, const N: usize> {
    pub(crate) decoder: D,
    pub(crate) report: [u8; N],
    pub(crate) state: TurntableStateMessage,
}

impl<D: ReportDecoder, const N: usize> DecoderHandle<D, N> {
    pub(crate) fn into_raw(decoder: D) -> *mut Self {
        Box::into_raw(Box::new(Self {
            decoder,
            report: [0; N],
            state: TurntableStateMessage::default(),
        }))
    }

    /// Décode les `len` premiers octets du tampon : 1 si un nouvel état est prêt, 0 sinon (aucun
    /// état, ou longueur hors du tampon).
    pub(crate) fn push(&mut self, len: u32, t_us: f64) -> u32 {
        let state = self
            .report
            .get(..len as usize)
            .and_then(|report| self.decoder.push(report, t_us.max(0.0) as u64));
        match state {
            Some(state) => {
                self.state = TurntableStateMessage::from(&state);
                1
            }
            None => 0,
        }
    }
}
