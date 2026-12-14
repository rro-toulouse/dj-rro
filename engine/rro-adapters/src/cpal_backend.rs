//! `AudioBackend` cpal (ADR 0002) : sortie par défaut, WASAPI partagé sous Windows.

use std::sync::atomic::{AtomicI64, AtomicU32, Ordering};
use std::sync::Arc;
use std::time::Duration;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{BufferSize, OutputCallbackInfo, SampleFormat, StreamConfig, SupportedStreamConfig};
use rro_core::ports::{AudioBackend, BackendError};
use rro_core::{Renderer, CHANNELS, SAMPLE_RATE};
use rtrb::RingBuffer;

/// Taille de buffer demandée au périphérique.
const REQUESTED_BUFFER_FRAMES: u32 = 128;

/// Buffer stéréo préalloué du callback : un callback plus long est rendu en plusieurs morceaux.
const SCRATCH_FRAMES: usize = 4096;

/// Sortie audio par défaut. Le `Renderer` vit dans le callback cpal ; le thread de contrôle lit
/// son état par `Controller::snapshot`.
pub struct CpalBackend {
    stream: Option<cpal::Stream>,
    /// Taille du dernier buffer reçu du périphérique (0 : aucun callback encore).
    buffer_frames: Arc<AtomicU32>,
    /// Dernière latence de sortie mesurée, en frames.
    latency_frames: Arc<AtomicI64>,
    /// Taille de buffer avec laquelle le flux a été ouvert.
    buffer_request: Option<BufferSize>,
    /// Crête |échantillon| écrite vers le périphérique depuis la dernière lecture (bits d'un f32 ≥ 0).
    peak_bits: Arc<AtomicU32>,
    /// Nom du périphérique ouvert.
    device_name: Option<String>,
}

impl Default for CpalBackend {
    fn default() -> Self {
        Self::new()
    }
}

impl CpalBackend {
    pub fn new() -> Self {
        Self {
            stream: None,
            buffer_frames: Arc::new(AtomicU32::new(0)),
            latency_frames: Arc::new(AtomicI64::new(0)),
            buffer_request: None,
            peak_bits: Arc::new(AtomicU32::new(0)),
            device_name: None,
        }
    }

    /// Nom de la sortie audio par défaut du système, celle que `start` ouvrira ; `None` s'il n'y
    /// en a pas.
    pub fn default_output_name() -> Option<String> {
        let device = cpal::default_host().default_output_device()?;
        Some(
            device
                .description()
                .map_or_else(|e| format!("(nom inconnu : {e})"), |d| d.name().to_string()),
        )
    }

    /// Nom du périphérique ouvert par `start`.
    pub fn device_name(&self) -> Option<&str> {
        self.device_name.as_deref()
    }

    /// Crête des échantillons écrits vers le périphérique depuis l'appel précédent, puis remise à 0.
    pub fn take_output_peak(&self) -> f32 {
        f32::from_bits(self.peak_bits.swap(0, Ordering::Relaxed))
    }

    /// `Some(true)` si le périphérique a accepté `BufferSize::Fixed(128)`, `Some(false)` s'il a
    /// fallu se replier sur sa taille par défaut ; `None` avant `start`.
    pub fn fixed_buffer_accepted(&self) -> Option<bool> {
        self.buffer_request
            .map(|b| b == BufferSize::Fixed(REQUESTED_BUFFER_FRAMES))
    }

    /// Taille, en frames, des buffers effectivement demandés par le périphérique.
    pub fn buffer_frames(&self) -> Option<u32> {
        match self.buffer_frames.load(Ordering::Relaxed) {
            0 => None,
            frames => Some(frames),
        }
    }
}

impl AudioBackend for CpalBackend {
    /// Latence mesurée au dernier callback (`playback − callback`), 0 avant le premier.
    fn output_latency_frames(&self) -> i64 {
        self.latency_frames.load(Ordering::Relaxed)
    }

    fn start(&mut self, renderer: Renderer) -> Result<(), BackendError> {
        let host = cpal::default_host();
        let device = host
            .default_output_device()
            .ok_or_else(|| BackendError("aucune sortie audio par défaut".into()))?;
        let supported = device
            .default_output_config()
            .map_err(|e| BackendError(format!("configuration de la sortie audio : {e}")))?;
        check_output(&supported)?;
        self.device_name = Some(
            device
                .description()
                .map_or_else(|e| format!("(nom inconnu : {e})"), |d| d.name().to_string()),
        );

        // 128 frames demandées, repli sur la taille par défaut du périphérique si elle est refusée.
        let fixed = BufferSize::Fixed(REQUESTED_BUFFER_FRAMES);
        let (stream, renderer_tx, request) = self
            .build(&device, &supported, fixed)
            .map(|(s, tx)| (s, tx, fixed))
            .or_else(|_| {
                self.build(&device, &supported, BufferSize::Default)
                    .map(|(s, tx)| (s, tx, BufferSize::Default))
            })
            .map_err(|e| BackendError(format!("ouverture du flux audio : {e}")))?;
        self.buffer_request = Some(request);
        let mut renderer_tx = renderer_tx;
        renderer_tx
            .push(renderer)
            .map_err(|_| BackendError("remise du Renderer au flux audio".into()))?;
        stream
            .play()
            .map_err(|e| BackendError(format!("démarrage du flux audio : {e}")))?;
        self.stream = Some(stream);
        Ok(())
    }
}

impl CpalBackend {
    /// Construit le flux. Le `Renderer` n'est remis au callback (par la file renvoyée) qu'une
    /// fois le flux construit : un essai refusé ne l'emporte pas avec lui.
    fn build(
        &self,
        device: &cpal::Device,
        supported: &SupportedStreamConfig,
        buffer_size: BufferSize,
    ) -> Result<(cpal::Stream, rtrb::Producer<Renderer>), cpal::Error> {
        let (renderer_tx, arrivals) = RingBuffer::new(1);
        let mut callback = Callback {
            renderer: None,
            arrivals,
            scratch: vec![0.0; SCRATCH_FRAMES * CHANNELS],
            channels: usize::from(supported.channels()),
            buffer_frames: Arc::clone(&self.buffer_frames),
            latency_frames: Arc::clone(&self.latency_frames),
            peak_bits: Arc::clone(&self.peak_bits),
        };
        let config = StreamConfig {
            channels: supported.channels(),
            sample_rate: SAMPLE_RATE,
            buffer_size,
        };
        let stream = device.build_output_stream(
            config,
            move |data: &mut [f32], info: &OutputCallbackInfo| callback.process(data, info),
            |e| eprintln!("rro-adapters : erreur du flux audio : {e}"),
            None,
        )?;
        Ok((stream, renderer_tx))
    }
}

/// État du callback audio. `process` n'alloue pas, ne libère pas et ne prend aucun verrou.
struct Callback {
    renderer: Option<Renderer>,
    arrivals: rtrb::Consumer<Renderer>,
    scratch: Vec<f32>,
    channels: usize,
    buffer_frames: Arc<AtomicU32>,
    latency_frames: Arc<AtomicI64>,
    peak_bits: Arc<AtomicU32>,
}

impl Callback {
    fn process(&mut self, data: &mut [f32], info: &OutputCallbackInfo) {
        if self.renderer.is_none() {
            self.renderer = self.arrivals.pop().ok();
        }
        let Some(renderer) = self.renderer.as_mut() else {
            data.fill(0.0);
            return;
        };
        let timestamp = info.timestamp();
        let latency = latency_frames(
            timestamp
                .playback
                .checked_duration_since(timestamp.callback),
        );
        renderer.set_output_latency_frames(latency);
        self.latency_frames.store(latency, Ordering::Relaxed);
        self.buffer_frames
            .store((data.len() / self.channels) as u32, Ordering::Relaxed);

        for chunk in data.chunks_mut(SCRATCH_FRAMES * self.channels) {
            let stereo = &mut self.scratch[..chunk.len() / self.channels * CHANNELS];
            renderer.render(stereo);
            write_output(stereo, chunk, self.channels);
        }
        // Pour des f32 ≥ 0, l'ordre des bits est celui des valeurs : fetch_max convient.
        let peak = data.iter().fold(0.0f32, |m, s| m.max(s.abs()));
        self.peak_bits.fetch_max(peak.to_bits(), Ordering::Relaxed);
    }
}

/// Refuse une sortie qui n'est pas en 48 kHz `f32` : le moteur ne resample jamais (engine.md §2).
fn check_output(config: &SupportedStreamConfig) -> Result<(), BackendError> {
    if config.sample_rate() != SAMPLE_RATE {
        return Err(BackendError(format!(
            "la sortie audio par défaut est en {} Hz, {SAMPLE_RATE} Hz attendus :              régler le périphérique en {SAMPLE_RATE} Hz dans les paramètres son du système",
            config.sample_rate()
        )));
    }
    if config.sample_format() != SampleFormat::F32 {
        return Err(BackendError(format!(
            "la sortie audio par défaut est en {}, f32 attendu",
            config.sample_format()
        )));
    }
    Ok(())
}

/// Latence de sortie en frames à partir de l'écart `playback − callback` ; 0 si inconnu.
fn latency_frames(delay: Option<Duration>) -> i64 {
    delay.map_or(0, |d| {
        (d.as_nanos() * u128::from(SAMPLE_RATE) / 1_000_000_000) as i64
    })
}

/// Recopie des frames stéréo vers un buffer de `channels` canaux, bornées à [−1 ; 1] :
/// gauche et droite sur les deux premiers canaux, les autres à zéro ; en mono, leur moyenne.
fn write_output(stereo: &[f32], out: &mut [f32], channels: usize) {
    let frames = stereo.as_chunks::<CHANNELS>().0;
    for (frame, sortie) in frames.iter().zip(out.chunks_exact_mut(channels)) {
        let [gauche, droite] = frame.map(|s| s.clamp(-1.0, 1.0));
        match sortie {
            [mono] => *mono = (gauche + droite) * 0.5,
            [g, d, reste @ ..] => {
                *g = gauche;
                *d = droite;
                reste.fill(0.0);
            }
            [] => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use cpal::{SampleFormat, SupportedBufferSize, SupportedStreamConfig};

    use super::*;

    fn sortie(sample_rate: u32, format: SampleFormat) -> SupportedStreamConfig {
        SupportedStreamConfig::new(2, sample_rate, SupportedBufferSize::Unknown, format)
    }

    #[test]
    fn une_sortie_48_khz_f32_est_acceptee() {
        assert!(check_output(&sortie(48_000, SampleFormat::F32)).is_ok());
    }

    #[test]
    fn une_sortie_qui_n_est_pas_en_48_khz_est_refusee_avec_un_message() {
        let erreur = check_output(&sortie(44_100, SampleFormat::F32)).unwrap_err();
        assert!(
            erreur.0.contains("44100") && erreur.0.contains("48000"),
            "{}",
            erreur.0
        );
    }

    #[test]
    fn une_sortie_qui_n_est_pas_en_f32_est_refusee_avec_un_message() {
        let erreur = check_output(&sortie(48_000, SampleFormat::I16)).unwrap_err();
        assert!(
            erreur.0.contains("i16") && erreur.0.contains("f32"),
            "{}",
            erreur.0
        );
    }

    #[test]
    fn la_latence_est_l_ecart_des_timestamps_en_frames() {
        assert_eq!(latency_frames(Some(Duration::from_millis(10))), 480);
        assert_eq!(latency_frames(Some(Duration::from_micros(2_667))), 128);
        // Timestamps inversés ou absents : pas de latence connue.
        assert_eq!(latency_frames(None), 0);
    }

    #[test]
    fn la_sortie_stereo_est_recopiee_et_bornee_a_moins_un_un() {
        let stereo = [0.5, -0.25, 1.5, -2.0];
        let mut out = [9.0; 4];
        write_output(&stereo, &mut out, 2);
        assert_eq!(out, [0.5, -0.25, 1.0, -1.0]);
    }

    #[test]
    fn les_canaux_au_dela_du_stereo_sont_mis_a_zero() {
        let stereo = [0.5, -0.25, 0.1, 0.2];
        let mut out = [9.0; 8];
        write_output(&stereo, &mut out, 4);
        assert_eq!(out, [0.5, -0.25, 0.0, 0.0, 0.1, 0.2, 0.0, 0.0]);
    }

    #[test]
    fn une_sortie_mono_recoit_la_moyenne_des_deux_canaux() {
        let stereo = [0.5, -0.25, 1.0, 1.0];
        let mut out = [9.0; 2];
        write_output(&stereo, &mut out, 1);
        assert_eq!(out, [0.125, 1.0]);
    }
}
