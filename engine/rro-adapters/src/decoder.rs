//! `AudioDecoder` basé sur symphonia : FLAC et WAV. L'en-tête d'un Opus est lu par `opus`.

use std::fs::File;
use std::path::Path;

use rro_core::ports::{AudioDecoder, DecodedAudio, LoadError, MixError};
use symphonia::core::codecs::audio::AudioDecoderOptions;
use symphonia::core::errors::Error;
use symphonia::core::formats::probe::Hint;
use symphonia::core::formats::{FormatOptions, TrackType};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;

#[derive(Debug, Clone, Copy, Default)]
pub struct SymphoniaDecoder;

impl AudioDecoder for SymphoniaDecoder {
    fn decode(&self, path: &Path) -> Result<DecodedAudio, LoadError> {
        let io = |message: String| LoadError::Io {
            path: path.to_path_buf(),
            message,
        };
        let illisible = |detail: String| {
            LoadError::InvalidMix(MixError::AudioIllisible {
                fichier: path.display().to_string(),
                detail,
            })
        };
        let invalide = |etape: &str, e: Error| illisible(format!("{etape} : {e}"));

        let fichier = File::open(path).map_err(|e| io(e.to_string()))?;
        let mss = MediaSourceStream::new(Box::new(fichier), Default::default());
        let mut hint = Hint::new();
        if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
            hint.with_extension(ext);
        }
        let mut format = symphonia::default::get_probe()
            .probe(
                &hint,
                mss,
                FormatOptions::default(),
                MetadataOptions::default(),
            )
            .map_err(|e| invalide("format non reconnu", e))?;
        let track = format
            .default_track(TrackType::Audio)
            .ok_or_else(|| illisible("aucune piste audio".to_owned()))?;
        let track_id = track.id;
        let params = track
            .codec_params
            .as_ref()
            .and_then(|p| p.audio())
            .ok_or_else(|| illisible("paramètres audio absents".to_owned()))?;
        let mut decoder = symphonia::default::get_codecs()
            .make_audio_decoder(params, &AudioDecoderOptions::default())
            .map_err(|e| invalide("codec non pris en charge", e))?;

        let mut samples = Vec::new();
        let mut paquet = Vec::new();
        let mut spec = None;
        loop {
            let packet = match format.next_packet() {
                Ok(Some(packet)) => packet,
                Ok(None) => break,
                // Certains flux signalent leur fin par une erreur d'E/S plutôt que par `None`.
                Err(Error::IoError(e)) if e.kind() == std::io::ErrorKind::UnexpectedEof => break,
                Err(e) => return Err(invalide("lecture du flux", e)),
            };
            if packet.track_id != track_id {
                continue;
            }
            let buffer = decoder
                .decode(&packet)
                .map_err(|e| invalide("décodage", e))?;
            spec.get_or_insert_with(|| buffer.spec().clone());
            paquet.resize(buffer.samples_interleaved(), 0.0f32);
            buffer.copy_to_slice_interleaved(&mut paquet);
            samples.extend_from_slice(&paquet);
        }
        let spec = spec.ok_or_else(|| illisible("aucun échantillon décodé".to_owned()))?;
        Ok(DecodedAudio {
            sample_rate: spec.rate(),
            channels: spec.channels().count() as u16,
            samples,
        })
    }
}

/// Ce que l'en-tête d'un fichier audio dit de son flux, sans décoder le PCM.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AudioInfo {
    pub sample_rate: u32,
    pub channels: u16,
    pub frames: u64,
}

/// Lit l'en-tête du fichier audio `nom` (FLAC, WAV ou, par son extension `.opus`, Ogg/Opus)
/// depuis ses octets bruts : fréquence, canaux et durée, sans décoder ni rééchantillonner (PRD M16,
/// ticket 2 ; PRD M17, ticket 1). L'erreur nomme `nom`.
pub fn probe_audio(nom: &str, octets: &[u8]) -> Result<AudioInfo, LoadError> {
    let invalide = |detail: String| {
        LoadError::InvalidMix(MixError::AudioIllisible {
            fichier: nom.to_owned(),
            detail,
        })
    };
    if nom.ends_with(".opus") {
        return crate::opus::probe_opus(octets).map_err(invalide);
    }
    let mss = MediaSourceStream::new(Box::new(std::io::Cursor::new(octets)), Default::default());
    let mut hint = Hint::new();
    if let Some((_, ext)) = nom.rsplit_once('.') {
        hint.with_extension(ext);
    }
    let format = symphonia::default::get_probe()
        .probe(
            &hint,
            mss,
            FormatOptions::default(),
            MetadataOptions::default(),
        )
        .map_err(|e| invalide(format!("format non reconnu : {e}")))?;
    let track = format
        .default_track(TrackType::Audio)
        .ok_or_else(|| invalide("aucune piste audio".to_owned()))?;
    let params = track
        .codec_params
        .as_ref()
        .and_then(|p| p.audio())
        .ok_or_else(|| invalide("paramètres audio absents".to_owned()))?;
    let sample_rate = params
        .sample_rate
        .ok_or_else(|| invalide("fréquence d'échantillonnage absente".to_owned()))?;
    let channels = params
        .channels
        .as_ref()
        .map(|c| c.count() as u16)
        .ok_or_else(|| invalide("nombre de canaux absent".to_owned()))?;
    let frames = track
        .num_frames
        .ok_or_else(|| invalide("durée absente de l'en-tête".to_owned()))?;
    Ok(AudioInfo {
        sample_rate,
        channels,
        frames,
    })
}
