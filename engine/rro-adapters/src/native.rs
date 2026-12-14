//! Format natif (ADR 0006) : `mix.json`, un Stem par Lane (`green`, `blue`, `red`, en `.flac` ou
//! en `.opus`, le même codec pour les trois : PRD M17), un `chart_<difficulté>.json` par Difficulté
//! (PRD M4) et les samples `samples/NN.wav`. Les noms des Stems viennent d'une seule table,
//! [`stem_file_names`].
//!
//! Les règles du format sont écrites une seule fois, dans [`load_mix`], qui lit les fichiers par
//! un [`MixFiles`] : un dossier sur le disque ([`NativeMixSource`]) ou des fichiers déjà en
//! mémoire ([`MemoryMixFiles`], pour le navigateur, PRD M12).

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use rro_core::ports::{AudioDecoder, DecodedAudio, LoadError, MixError, MixSource};
use rro_core::{Difficulty, Lane, Mix, Stem, Timeline, ZoneKind, CHANNELS, SAMPLE_RATE};
use serde::Deserialize;

use crate::chart::{chart_file_name, validate_chart};
use crate::decoder::AudioInfo;

/// Seule version du format natif prise en charge.
const FORMAT: u32 = 1;

/// Métadonnées de `mix.json`. Les champs inconnus sont ignorés.
#[derive(Debug, Deserialize)]
#[allow(dead_code)] // `title` et `artist` ne sont pas encore exposés.
struct MixJson {
    format: u32,
    title: Option<String>,
    artist: Option<String>,
}

/// Les Lanes, dans l'ordre des Stems d'un Mix.
pub const STEM_LANES: [Lane; 3] = [Lane::Green, Lane::Blue, Lane::Red];

/// Les extensions acceptées pour un Stem, une par codec (ADR 0006 amendé) : FLAC, puis Opus.
pub const STEM_EXTENSIONS: [&str; 2] = ["flac", "opus"];

/// Le nom de `lane` dans les noms de fichiers : `green`, `blue` ou `red`.
pub fn lane_name(lane: Lane) -> &'static str {
    match lane {
        Lane::Green => "green",
        Lane::Blue => "blue",
        Lane::Red => "red",
    }
}

/// La table des noms acceptés pour le Stem de `lane`, un par codec, dans l'ordre de
/// [`STEM_EXTENSIONS`] : `green.flac`, `green.opus`.
pub fn stem_file_names(lane: Lane) -> [String; 2] {
    STEM_EXTENSIONS.map(|ext| format!("{}.{ext}", lane_name(lane)))
}

/// Le nom du fichier du Stem de `lane`, parmi ceux que `present` dit dans le Mix. Sans fichier,
/// le nom FLAC : l'erreur le dira manquant. Deux fichiers pour une Lane sont refusés.
fn nom_du_stem(lane: Lane, present: impl Fn(&str) -> bool) -> Result<String, LoadError> {
    let [flac, opus] = stem_file_names(lane);
    match (present(&flac), present(&opus)) {
        (true, true) => Err(LoadError::InvalidMix(MixError::StemDouble { flac, opus })),
        (false, true) => Ok(opus),
        _ => Ok(flac),
    }
}

/// Les trois Stems d'un Mix ont le même codec : la même extension.
fn verifier_codecs(noms: &[String; 3]) -> Result<(), LoadError> {
    let extension = |nom: &str| nom.rsplit_once('.').map(|(_, ext)| ext.to_owned());
    for nom in &noms[1..] {
        if extension(nom) != extension(&noms[0]) {
            return Err(LoadError::InvalidMix(MixError::CodecsMelanges {
                reference: noms[0].clone(),
                fichier: nom.clone(),
            }));
        }
    }
    Ok(())
}

/// Les noms des trois Stems, par Lane, après les règles des codecs.
fn noms_des_stems(
    mut nom: impl FnMut(Lane) -> Result<String, LoadError>,
) -> Result<[String; 3], LoadError> {
    let [green, blue, red] = STEM_LANES;
    let noms = [nom(green)?, nom(blue)?, nom(red)?];
    verifier_codecs(&noms)?;
    Ok(noms)
}

/// Les fichiers d'un Mix natif, désignés par leur nom relatif au Mix (`mix.json`, `green.flac`,
/// `chart_expert.json`, `samples/01.wav`).
pub trait MixFiles {
    /// Le nom du fichier du Stem de `lane`, d'après [`stem_file_names`].
    fn stem_name(&self, lane: Lane) -> Result<String, LoadError>;
    /// Contenu texte du fichier `nom`.
    fn text(&mut self, nom: &str) -> Result<String, LoadError>;
    /// PCM décodé du fichier audio `nom`, tel que le fichier le contient.
    fn audio(&mut self, nom: &str) -> Result<DecodedAudio, LoadError>;
}

/// Charge un Mix natif depuis `files`, avec le Chart de `difficulty`. Sans Difficulté, la
/// Timeline du Mix est vide. Seuls les samples visés par une Zone de sample sont lus.
pub fn load_mix(
    files: &mut impl MixFiles,
    difficulty: Option<Difficulty>,
) -> Result<Mix, LoadError> {
    lire_meta(&files.text("mix.json")?)?;
    let noms = noms_des_stems(|lane| files.stem_name(lane))?;
    let green = stem(files, &noms[0])?;
    let blue = stem(files, &noms[1])?;
    let red = stem(files, &noms[2])?;
    verifier_durees(&noms, [green.frames(), blue.frames(), red.frames()])?;
    let mix = Mix::new(green, blue, red);
    let Some(difficulty) = difficulty else {
        return Ok(mix);
    };
    let nom = chart_file_name(difficulty);
    let timeline = chart(&nom, &files.text(&nom)?, mix.frames())?;
    let samples = numeros_de_samples(&timeline)
        .into_iter()
        .map(|n| Ok((n, stem(files, &sample_file_name(n))?)))
        .collect::<Result<Vec<_>, LoadError>>()?;
    Ok(mix.with_timeline(timeline).with_samples(samples))
}

/// Lit `mix.json` et vérifie son format.
fn lire_meta(texte: &str) -> Result<MixJson, LoadError> {
    let meta: MixJson = serde_json::from_str(texte).map_err(|e| {
        LoadError::InvalidMix(MixError::JsonIllisible {
            fichier: "mix.json".to_owned(),
            detail: e.to_string(),
        })
    })?;
    if meta.format != FORMAT {
        return Err(LoadError::InvalidMix(MixError::FormatInconnu {
            fichier: "mix.json".to_owned(),
            format: meta.format,
            attendu: FORMAT,
        }));
    }
    Ok(meta)
}

/// Les trois Stems ont la durée du Mix, celle du Stem green.
fn verifier_durees(noms: &[String; 3], frames: [usize; 3]) -> Result<(), LoadError> {
    let green = frames[0];
    for (nom, frames) in noms.iter().zip(frames).skip(1) {
        if frames != green {
            return Err(LoadError::InvalidMix(MixError::DureeDifferente {
                reference: noms[0].clone(),
                frames_reference: green,
                fichier: nom.clone(),
                frames,
            }));
        }
    }
    Ok(())
}

/// Parse le Chart `nom` pour un Mix de `frames` frames ; l'erreur nomme le fichier.
fn chart(nom: &str, texte: &str, frames: usize) -> Result<Timeline, LoadError> {
    validate_chart(texte, frames).map_err(|e| {
        LoadError::InvalidMix(MixError::ChartInvalide {
            fichier: nom.to_owned(),
            element: e.item.map(|(item, index)| (item.name().to_owned(), index)),
            detail: e.message,
        })
    })
}

/// Les numéros des samples visés par une Zone de sample, triés, sans doublon.
fn numeros_de_samples(timeline: &Timeline) -> Vec<u8> {
    let mut numeros: Vec<u8> = timeline
        .zones()
        .iter()
        .filter_map(|z| match z.kind {
            ZoneKind::Sample(n) => Some(n),
            _ => None,
        })
        .collect();
    numeros.sort_unstable();
    numeros.dedup();
    numeros
}

fn sample_file_name(n: u8) -> String {
    format!("samples/{n:02}.wav")
}

/// Lit le fichier audio `nom` en Stem, en 48 kHz stéréo.
fn stem(files: &mut impl MixFiles, nom: &str) -> Result<Stem, LoadError> {
    let audio = files.audio(nom)?;
    verifier_audio(nom, audio.sample_rate, audio.channels)?;
    Ok(Stem::from_interleaved(audio.samples))
}

/// Les fichiers audio d'un Mix sont en 48 kHz stéréo : le runtime ne rééchantillonne jamais,
/// c'est le rôle de l'import (engine.md §2). Même règle pour les Stems et les samples.
fn verifier_audio(nom: &str, sample_rate: u32, channels: u16) -> Result<(), LoadError> {
    if sample_rate != SAMPLE_RATE {
        return Err(LoadError::InvalidMix(MixError::FrequenceInvalide {
            fichier: nom.to_owned(),
            frequence: sample_rate,
            attendue: SAMPLE_RATE,
        }));
    }
    if usize::from(channels) != CHANNELS {
        return Err(LoadError::InvalidMix(MixError::PasStereo {
            fichier: nom.to_owned(),
            canaux: channels,
        }));
    }
    Ok(())
}

/// Les fichiers d'un Mix à valider sans le charger : le texte, et l'en-tête des fichiers audio
/// ([`probe_audio`](crate::probe_audio)).
pub trait MixHeaders {
    /// Le fichier `nom` est-il dans le Mix ?
    fn contains(&self, nom: &str) -> bool;
    /// Contenu texte du fichier `nom`.
    fn text(&mut self, nom: &str) -> Result<String, LoadError>;
    /// En-tête du fichier audio `nom`.
    fn audio_info(&mut self, nom: &str) -> Result<AudioInfo, LoadError>;
}

/// Ce que la validation d'un Mix en dit.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MixSummary {
    /// La durée du Mix, en frames.
    pub frames: usize,
    /// Les Difficultés dont le Mix a un Chart, dans l'ordre.
    pub difficulties: Vec<Difficulty>,
}

/// Valide un Mix natif sans décoder son audio (PRD M16, ticket 2) : les règles de [`load_mix`],
/// pour chaque Chart présent et chaque sample qu'il vise. Les erreurs sont celles du chargement,
/// la première dans l'ordre : `mix.json`, les Stems, puis les Charts par Difficulté.
pub fn validate_mix(files: &mut impl MixHeaders) -> Result<MixSummary, LoadError> {
    lire_meta(&files.text("mix.json")?)?;
    let noms = noms_des_stems(|lane| nom_du_stem(lane, |nom| files.contains(nom)))?;
    let mut stem_frames = [0; 3];
    for (frames, nom) in stem_frames.iter_mut().zip(&noms) {
        let info = files.audio_info(nom)?;
        verifier_audio(nom, info.sample_rate, info.channels)?;
        *frames = info.frames as usize;
    }
    verifier_durees(&noms, stem_frames)?;
    let green = stem_frames[0];
    let mut difficulties = Vec::new();
    for difficulty in Difficulty::ALL {
        let nom = chart_file_name(difficulty);
        if !files.contains(&nom) {
            continue;
        }
        let timeline = chart(&nom, &files.text(&nom)?, green)?;
        for n in numeros_de_samples(&timeline) {
            let nom = sample_file_name(n);
            let info = files.audio_info(&nom)?;
            verifier_audio(&nom, info.sample_rate, info.channels)?;
        }
        difficulties.push(difficulty);
    }
    Ok(MixSummary {
        frames: green,
        difficulties,
    })
}

/// Les fichiers d'un Mix à valider, en mémoire : le texte en octets, l'en-tête des fichiers audio
/// déjà sondé (avec son erreur éventuelle, rendue quand la validation le demande).
#[derive(Debug, Default)]
pub struct MemoryMixHeaders {
    fichiers: HashMap<String, Vec<u8>>,
    audio: HashMap<String, Result<AudioInfo, LoadError>>,
}

impl MemoryMixHeaders {
    pub fn new() -> Self {
        Self::default()
    }

    /// Ajoute le fichier texte `nom` (`mix.json`, un Chart), en octets.
    pub fn insert_file(&mut self, nom: &str, octets: Vec<u8>) {
        self.fichiers.insert(nom.to_owned(), octets);
    }

    /// Ajoute l'en-tête du fichier audio `nom`, ou l'erreur de sa lecture.
    pub fn insert_audio(&mut self, nom: &str, info: Result<AudioInfo, LoadError>) {
        self.audio.insert(nom.to_owned(), info);
    }

    /// Retire le fichier `nom`, texte ou audio.
    pub fn remove(&mut self, nom: &str) {
        self.fichiers.remove(nom);
        self.audio.remove(nom);
    }

    /// Retire tous les fichiers.
    pub fn clear(&mut self) {
        self.fichiers.clear();
        self.audio.clear();
    }
}

impl MixHeaders for MemoryMixHeaders {
    fn contains(&self, nom: &str) -> bool {
        self.fichiers.contains_key(nom) || self.audio.contains_key(nom)
    }

    fn text(&mut self, nom: &str) -> Result<String, LoadError> {
        texte_utf8(nom, self.fichiers.get(nom))
    }

    fn audio_info(&mut self, nom: &str) -> Result<AudioInfo, LoadError> {
        self.audio
            .get(nom)
            .cloned()
            .unwrap_or_else(|| Err(manquant(nom)))
    }
}

fn texte_utf8(nom: &str, octets: Option<&Vec<u8>>) -> Result<String, LoadError> {
    let octets = octets.ok_or_else(|| manquant(nom))?;
    String::from_utf8(octets.clone()).map_err(|_| {
        LoadError::InvalidMix(MixError::TexteNonUtf8 {
            fichier: nom.to_owned(),
        })
    })
}

/// Fichiers d'un Mix déjà en mémoire : le texte en octets, l'audio déjà décodé. Le PCM est rendu
/// par déplacement, sans copie : chaque fichier audio ne se lit qu'une fois.
#[derive(Debug, Default)]
pub struct MemoryMixFiles {
    fichiers: HashMap<String, Vec<u8>>,
    audio: HashMap<String, DecodedAudio>,
}

impl MemoryMixFiles {
    pub fn new() -> Self {
        Self::default()
    }

    /// Ajoute le fichier texte `nom` (`mix.json`, un Chart), en octets.
    pub fn insert_file(&mut self, nom: &str, octets: Vec<u8>) {
        self.fichiers.insert(nom.to_owned(), octets);
    }

    /// Ajoute le fichier audio `nom`, déjà décodé.
    pub fn insert_audio(&mut self, nom: &str, audio: DecodedAudio) {
        self.audio.insert(nom.to_owned(), audio);
    }

    /// Ajoute le Stem de `lane`, déjà décodé : son codec n'importe plus. Il est nommé par sa Lane
    /// (`Stem green`) et remplace un Stem de cette Lane ajouté par son nom de fichier.
    pub fn insert_stem(&mut self, lane: Lane, audio: DecodedAudio) {
        for nom in stem_file_names(lane) {
            self.audio.remove(&nom);
        }
        self.audio.insert(stem_decode(lane), audio);
    }
}

/// Le nom d'un Stem ajouté déjà décodé, par [`MemoryMixFiles::insert_stem`].
fn stem_decode(lane: Lane) -> String {
    format!("Stem {}", lane_name(lane))
}

fn manquant(nom: &str) -> LoadError {
    LoadError::InvalidMix(MixError::FichierManquant {
        fichier: nom.to_owned(),
    })
}

impl MixFiles for MemoryMixFiles {
    fn stem_name(&self, lane: Lane) -> Result<String, LoadError> {
        let decode = stem_decode(lane);
        if self.audio.contains_key(&decode) {
            return Ok(decode);
        }
        nom_du_stem(lane, |nom| self.audio.contains_key(nom))
    }

    fn text(&mut self, nom: &str) -> Result<String, LoadError> {
        texte_utf8(nom, self.fichiers.get(nom))
    }

    fn audio(&mut self, nom: &str) -> Result<DecodedAudio, LoadError> {
        self.audio.remove(nom).ok_or_else(|| manquant(nom))
    }
}

/// `MixSource` du format natif : un dossier, dont les fichiers audio sont lus par `D`.
pub struct NativeMixSource<D> {
    decoder: D,
}

impl<D: AudioDecoder> NativeMixSource<D> {
    pub fn new(decoder: D) -> Self {
        Self { decoder }
    }
}

impl<D: AudioDecoder> MixSource for NativeMixSource<D> {
    fn load(&self, path: &Path, difficulty: Option<Difficulty>) -> Result<Mix, LoadError> {
        load_mix(
            &mut Dossier {
                dossier: path,
                decoder: &self.decoder,
            },
            difficulty,
        )
    }
}

/// Le dossier d'un Mix sur le disque.
struct Dossier<'a, D> {
    dossier: &'a Path,
    decoder: &'a D,
}

impl<D> Dossier<'_, D> {
    /// Chemin du fichier `nom`. Dans un dossier qui existe, un fichier absent rend le Mix
    /// incomplet, pas illisible : `InvalidMix`. Un dossier absent reste une erreur d'E/S.
    fn chemin(&self, nom: &str) -> Result<PathBuf, LoadError> {
        let chemin = self.dossier.join(nom);
        if self.dossier.is_dir() && !chemin.is_file() {
            return Err(LoadError::InvalidMix(MixError::FichierManquant {
                fichier: chemin.display().to_string(),
            }));
        }
        Ok(chemin)
    }
}

impl<D: AudioDecoder> MixFiles for Dossier<'_, D> {
    fn stem_name(&self, lane: Lane) -> Result<String, LoadError> {
        nom_du_stem(lane, |nom| self.dossier.join(nom).is_file())
    }

    fn text(&mut self, nom: &str) -> Result<String, LoadError> {
        let chemin = self.chemin(nom)?;
        fs::read_to_string(&chemin).map_err(|e| LoadError::Io {
            path: chemin,
            message: e.to_string(),
        })
    }

    fn audio(&mut self, nom: &str) -> Result<DecodedAudio, LoadError> {
        self.decoder.decode(&self.chemin(nom)?)
    }
}
