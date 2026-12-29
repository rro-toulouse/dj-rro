//! Façade WASM du moteur pour l'AudioWorklet (ADR 0014 amendé, PRD M12).
//!
//! Une API C (`extern "C"`, pointeurs dans la mémoire linéaire, aucune chaîne), sans
//! `wasm-bindgen` : le worklet instancie le module à la main et n'échange que des nombres.
//!
//! Cycle de vie, côté worklet :
//! 1. [`rro_engine_new`] ;
//! 2. hors de `process()` : [`rro_file_alloc`] et [`rro_audio_alloc`] pour chaque fichier du Mix,
//!    le JS écrit dans la mémoire rendue, puis [`rro_mix_load`]. La mémoire du WASM ne grandit
//!    qu'ici : le worklet recrée ses vues ensuite ;
//! 3. dans `process()` : les commandes reçues sont copiées dans [`rro_inbox`] et versées par
//!    [`rro_submit`], puis [`rro_render`] rend le bloc dans [`rro_left`] et [`rro_right`], publie
//!    les Engine Events dans [`rro_events`], les commandes appliquées dans [`rro_journal`], et met
//!    à jour [`rro_snapshot`]. Rien n'y alloue.
//!
//! Changer de Mix : un nouveau moteur (PRD M12, Q15).
//!
//! Le décodeur de la platine Wii et sa calibration (`rro_wii_*`, PRD M15) suivent la même
//! convention, comme le décodeur de la platine PS3 (`rro_ps3_*`, ADR 0018) ; ils servent au thread
//! principal, hors du worklet.

mod decoder;
mod messages;
mod ps3;
mod wii;

pub use decoder::*;
pub use messages::*;
pub use ps3::*;
pub use wii::*;

use rro_adapters::{chart_file_name, load_mix, MemoryMixFiles, Script, STEM_LANES};
use rro_core::ports::DecodedAudio;
use rro_core::{
    channel_with_effects, Controller, Difficulty, Renderer, RendererConfig, SAMPLE_RATE,
};

/// Slots des fichiers d'un Mix ([`rro_file_alloc`], [`rro_audio_alloc`]).
pub const SLOT_MIX_JSON: u32 = 0;
/// Le Chart de la Difficulté passée à [`rro_mix_load`].
pub const SLOT_CHART: u32 = 1;
pub const SLOT_GREEN: u32 = 2;
pub const SLOT_BLUE: u32 = 3;
pub const SLOT_RED: u32 = 4;
/// Un script de commandes (`script.json` des golden), lu par [`rro_script_parse`].
pub const SLOT_SCRIPT: u32 = 5;
/// `SLOT_SAMPLE + n` : le sample `samples/NN.wav` (n de 1 à 99).
pub const SLOT_SAMPLE: u32 = 100;

/// Commandes versées au plus par [`rro_submit`].
pub const INBOX_CAPACITY: usize = 256;
/// Commandes en attente de leur `at` ; au-delà, elles sont refusées et comptées.
pub const PENDING_CAPACITY: usize = 256;
/// Entrées du journal des commandes appliquées par un bloc : autant que le tampon d'attente.
pub const JOURNAL_CAPACITY: usize = 256;
/// Engine Events publiés au plus par bloc ; au-delà, ils sont comptés comme perdus.
pub const EVENT_CAPACITY: usize = 1_024;
/// Taille maximale d'un bloc rendu, en frames.
pub const MAX_BLOCK_FRAMES: usize = 1_024;

/// Le moteur et ses buffers, tous alloués à la création.
pub struct Engine {
    controller: Controller,
    renderer: Renderer,
    files: Vec<(u32, Vec<u8>)>,
    audio: Vec<(u32, Vec<f32>, u16)>,
    last_error: String,
    inbox: Box<[CommandMessage]>,
    pending: Box<[CommandMessage]>,
    pending_len: usize,
    interleaved: Box<[f32]>,
    left: Box<[f32]>,
    right: Box<[f32]>,
    events: Box<[EventMessage]>,
    journal: Box<[CommandMessage]>,
    journal_len: usize,
    snapshot: SnapshotMessage,
    events_dropped: u64,
    commands_rejected: u64,
    output_latency: f64,
}

impl Engine {
    fn new() -> Self {
        let (controller, renderer) =
            channel_with_effects(RendererConfig::default(), rro_adapters::effects::bank());
        let mut engine = Self {
            controller,
            renderer,
            files: Vec::new(),
            audio: Vec::new(),
            last_error: String::new(),
            inbox: vec![CommandMessage::default(); INBOX_CAPACITY].into_boxed_slice(),
            pending: vec![CommandMessage::default(); PENDING_CAPACITY].into_boxed_slice(),
            pending_len: 0,
            interleaved: vec![0.0; MAX_BLOCK_FRAMES * 2].into_boxed_slice(),
            left: vec![0.0; MAX_BLOCK_FRAMES].into_boxed_slice(),
            right: vec![0.0; MAX_BLOCK_FRAMES].into_boxed_slice(),
            events: vec![EventMessage::default(); EVENT_CAPACITY].into_boxed_slice(),
            journal: vec![CommandMessage::default(); JOURNAL_CAPACITY].into_boxed_slice(),
            journal_len: 0,
            snapshot: SnapshotMessage::default(),
            events_dropped: 0,
            commands_rejected: 0,
            output_latency: 0.0,
        };
        engine.update_snapshot();
        engine
    }

    fn file_alloc(&mut self, slot: u32, len: usize) -> *mut u8 {
        self.files.retain(|(s, _)| *s != slot);
        self.files.push((slot, vec![0; len]));
        self.files
            .last_mut()
            .map_or(std::ptr::null_mut(), |(_, v)| v.as_mut_ptr())
    }

    fn audio_alloc(&mut self, slot: u32, frames: usize, channels: u16) -> *mut f32 {
        self.audio.retain(|(s, _, _)| *s != slot);
        self.audio
            .push((slot, vec![0.0; frames * usize::from(channels)], channels));
        self.audio
            .last_mut()
            .map_or(std::ptr::null_mut(), |(_, v, _)| v.as_mut_ptr())
    }

    fn load(&mut self, difficulty: u32) -> Result<(), String> {
        let difficulty = match difficulty {
            0 => None,
            n => Some(
                *Difficulty::ALL
                    .get(n as usize - 1)
                    .ok_or_else(|| format!("Difficulté inconnue : {n}"))?,
            ),
        };
        let mut files = MemoryMixFiles::new();
        for (slot, octets) in self.files.drain(..) {
            match (slot, difficulty) {
                (SLOT_MIX_JSON, _) => files.insert_file("mix.json", octets),
                (SLOT_CHART, Some(d)) => files.insert_file(&chart_file_name(d), octets),
                _ => {}
            }
        }
        for (slot, samples, channels) in self.audio.drain(..) {
            // Le navigateur décode à la fréquence de son AudioContext, 48 kHz (PRD M12).
            let audio = DecodedAudio {
                sample_rate: SAMPLE_RATE,
                channels,
                samples,
            };
            match slot {
                // Un Stem décodé n'a plus de codec : il est donné par sa Lane (PRD M17).
                SLOT_GREEN | SLOT_BLUE | SLOT_RED => {
                    files.insert_stem(STEM_LANES[(slot - SLOT_GREEN) as usize], audio)
                }
                s if s > SLOT_SAMPLE && s < SLOT_SAMPLE + 100 => {
                    files.insert_audio(&format!("samples/{:02}.wav", s - SLOT_SAMPLE), audio)
                }
                _ => {}
            }
        }
        let mix = load_mix(&mut files, difficulty).map_err(|e| e.to_string())?;
        self.renderer.load(mix);
        self.update_snapshot();
        Ok(())
    }

    /// Écrit dans l'inbox les messages du script du slot [`SLOT_SCRIPT`] ; renvoie leur nombre.
    fn parse_script(&mut self) -> Result<usize, String> {
        let position = self
            .files
            .iter()
            .position(|(slot, _)| *slot == SLOT_SCRIPT)
            .ok_or("aucun script dans le slot SLOT_SCRIPT")?;
        let (_, octets) = self.files.remove(position);
        let texte = String::from_utf8(octets).map_err(|_| "script : pas en UTF-8".to_owned())?;
        let script = Script::parse(&texte).map_err(|e| format!("script : {e}"))?;
        let commandes = script.commands();
        if commandes.len() > INBOX_CAPACITY {
            return Err(format!(
                "script : {} commandes, {INBOX_CAPACITY} au plus",
                commandes.len()
            ));
        }
        for (message, s) in self.inbox.iter_mut().zip(commandes) {
            *message = CommandMessage::from_command(s.at, s.command);
        }
        Ok(commandes.len())
    }

    /// Verse les `count` premières commandes de l'inbox dans le tampon d'attente.
    fn submit(&mut self, count: usize) -> u32 {
        let mut refusees = 0;
        for i in 0..count.min(INBOX_CAPACITY) {
            if self.pending_len == PENDING_CAPACITY {
                refusees += 1;
                continue;
            }
            self.pending[self.pending_len] = self.inbox[i];
            self.pending_len += 1;
        }
        self.commands_rejected += u64::from(refusees);
        self.snapshot.commands_pending = self.pending_len as u32;
        self.snapshot.commands_rejected = self.commands_rejected as f64;
        refusees
    }

    /// Applique, dans l'ordre, les commandes dues à l'Output Clock courante ; garde les autres.
    /// Journalise chaque commande appliquée, son `at` remplacé par l'Output Clock du bloc.
    fn apply_due(&mut self) {
        let clock = self.renderer.snapshot().output_clock_frames as f64;
        self.journal_len = 0;
        let mut gardees = 0;
        for i in 0..self.pending_len {
            let message = self.pending[i];
            let traitee = message.at <= clock
                && match self.apply(&message) {
                    Applied::Yes => {
                        // Au plus PENDING_CAPACITY commandes par bloc : le journal ne déborde pas.
                        self.journal[self.journal_len] = CommandMessage {
                            at: clock,
                            ..message
                        };
                        self.journal_len += 1;
                        true
                    }
                    Applied::Rejected => true,
                    Applied::QueueFull => false,
                };
            if !traitee {
                self.pending[gardees] = message;
                gardees += 1;
            }
        }
        self.pending_len = gardees;
    }

    /// Applique `message`.
    fn apply(&mut self, message: &CommandMessage) -> Applied {
        if message.kind == CMD_OUTPUT_LATENCY {
            self.renderer.set_output_latency_frames(message.x as i64);
            self.output_latency = message.x.trunc();
            return Applied::Yes;
        }
        match message.to_command() {
            Some(command) => match self.controller.send(command) {
                Ok(()) => Applied::Yes,
                Err(_) => Applied::QueueFull,
            },
            None => {
                self.commands_rejected += 1;
                Applied::Rejected
            }
        }
    }

    fn render(&mut self, frames: usize) -> usize {
        let frames = frames.min(MAX_BLOCK_FRAMES);
        self.apply_due();
        let bloc = &mut self.interleaved[..frames * 2];
        self.renderer.render(bloc);
        for (i, [l, r]) in bloc.as_chunks::<2>().0.iter().enumerate() {
            self.left[i] = *l;
            self.right[i] = *r;
        }
        let mut n = 0;
        for event in self.controller.events() {
            if n == EVENT_CAPACITY {
                self.events_dropped += 1;
                continue;
            }
            self.events[n] = event.into();
            n += 1;
        }
        self.update_snapshot();
        n
    }

    fn update_snapshot(&mut self) {
        self.snapshot = SnapshotMessage::from_snapshot(
            &self.renderer.snapshot(),
            self.events_dropped,
            self.commands_rejected,
            self.pending_len,
            self.output_latency,
        );
    }
}

/// Sort d'une commande due.
enum Applied {
    Yes,
    /// `kind` inconnu : comptée dans `commands_rejected`, ni appliquée ni journalisée.
    Rejected,
    /// File du moteur pleine : elle reste en attente.
    QueueFull,
}

/// Crée un moteur, avec la banque d'effets et les réglages par défaut.
#[no_mangle]
pub extern "C" fn rro_engine_new() -> *mut Engine {
    Box::into_raw(Box::new(Engine::new()))
}

/// Libère un moteur créé par [`rro_engine_new`].
///
/// # Safety
/// `engine` vient de [`rro_engine_new`] et n'est plus utilisé ensuite.
#[no_mangle]
pub unsafe extern "C" fn rro_engine_free(engine: *mut Engine) {
    if !engine.is_null() {
        drop(unsafe { Box::from_raw(engine) });
    }
}

/// Réserve `len` octets pour le fichier texte du slot `slot` et renvoie où les écrire. Le
/// pointeur reste valable jusqu'à [`rro_mix_load`] ou à une autre réservation du même slot.
///
/// # Safety
/// `engine` vient de [`rro_engine_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_file_alloc(engine: *mut Engine, slot: u32, len: u32) -> *mut u8 {
    unsafe { &mut *engine }.file_alloc(slot, len as usize)
}

/// Réserve `frames` frames de `channels` canaux entrelacés (f32) pour le fichier audio du slot
/// `slot`, et renvoie où les écrire. Même durée de validité que [`rro_file_alloc`].
///
/// # Safety
/// `engine` vient de [`rro_engine_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_audio_alloc(
    engine: *mut Engine,
    slot: u32,
    frames: u32,
    channels: u32,
) -> *mut f32 {
    let channels = u16::try_from(channels).unwrap_or(u16::MAX);
    unsafe { &mut *engine }.audio_alloc(slot, frames as usize, channels)
}

/// Charge le Mix des fichiers réservés, avec le Chart de `difficulty` (0 : sans Chart ; 1 à 5 :
/// Beginner à Expert). Renvoie 0, ou −1 avec le message de [`rro_last_error`]. Les fichiers
/// réservés sont consommés dans les deux cas.
///
/// # Safety
/// `engine` vient de [`rro_engine_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_mix_load(engine: *mut Engine, difficulty: u32) -> i32 {
    let engine = unsafe { &mut *engine };
    match engine.load(difficulty) {
        Ok(()) => 0,
        Err(message) => {
            engine.last_error = message;
            -1
        }
    }
}

/// Analyse le script réservé dans le slot [`SLOT_SCRIPT`] (format `script.json` des golden) et
/// écrit ses commandes dans [`rro_inbox`], prêtes à être mises dans la file des commandes.
/// Renvoie leur nombre, ou −1 ([`rro_last_error`]). Outil des tests du navigateur, appelé sur
/// un moteur à part : le script n'a qu'une implémentation, `rro_adapters::Script`.
///
/// # Safety
/// `engine` vient de [`rro_engine_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_script_parse(engine: *mut Engine) -> i32 {
    let engine = unsafe { &mut *engine };
    match engine.parse_script() {
        Ok(n) => n as i32,
        Err(message) => {
            engine.last_error = message;
            -1
        }
    }
}

/// Message, en UTF-8, de la dernière erreur ; sa longueur est [`rro_last_error_len`].
///
/// # Safety
/// `engine` vient de [`rro_engine_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_last_error(engine: *const Engine) -> *const u8 {
    unsafe { &*engine }.last_error.as_ptr()
}

/// Longueur en octets de [`rro_last_error`].
///
/// # Safety
/// `engine` vient de [`rro_engine_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_last_error_len(engine: *const Engine) -> u32 {
    unsafe { &*engine }.last_error.len() as u32
}

/// Les [`INBOX_CAPACITY`] messages où le worklet copie les commandes reçues.
///
/// # Safety
/// `engine` vient de [`rro_engine_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_inbox(engine: *mut Engine) -> *mut CommandMessage {
    unsafe { &mut *engine }.inbox.as_mut_ptr()
}

/// Verse les `count` premiers messages de [`rro_inbox`] dans le tampon d'attente. Renvoie le
/// nombre de commandes refusées faute de place, aussi comptées dans le snapshot.
///
/// # Safety
/// `engine` vient de [`rro_engine_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_submit(engine: *mut Engine, count: u32) -> u32 {
    unsafe { &mut *engine }.submit(count as usize)
}

/// Rend un bloc de `frames` frames (au plus [`MAX_BLOCK_FRAMES`]) dans [`rro_left`] et
/// [`rro_right`], après avoir appliqué les commandes dues. Renvoie le nombre d'Engine Events
/// publiés dans [`rro_events`].
///
/// # Safety
/// `engine` vient de [`rro_engine_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_render(engine: *mut Engine, frames: u32) -> u32 {
    unsafe { &mut *engine }.render(frames as usize) as u32
}

/// Canal gauche du dernier bloc rendu.
///
/// # Safety
/// `engine` vient de [`rro_engine_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_left(engine: *const Engine) -> *const f32 {
    unsafe { &*engine }.left.as_ptr()
}

/// Canal droit du dernier bloc rendu.
///
/// # Safety
/// `engine` vient de [`rro_engine_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_right(engine: *const Engine) -> *const f32 {
    unsafe { &*engine }.right.as_ptr()
}

/// Engine Events publiés par le dernier [`rro_render`].
///
/// # Safety
/// `engine` vient de [`rro_engine_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_events(engine: *const Engine) -> *const EventMessage {
    unsafe { &*engine }.events.as_ptr()
}

/// Journal des commandes appliquées par le dernier [`rro_render`], dans l'ordre : chacune a pour
/// `at` l'Output Clock de départ du bloc. Leur nombre est [`rro_journal_len`].
///
/// # Safety
/// `engine` vient de [`rro_engine_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_journal(engine: *const Engine) -> *const CommandMessage {
    unsafe { &*engine }.journal.as_ptr()
}

/// Nombre d'entrées de [`rro_journal`], au plus [`JOURNAL_CAPACITY`].
///
/// # Safety
/// `engine` vient de [`rro_engine_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_journal_len(engine: *const Engine) -> u32 {
    unsafe { &*engine }.journal_len as u32
}

/// État du moteur à la fin du dernier bloc rendu.
///
/// # Safety
/// `engine` vient de [`rro_engine_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_snapshot(engine: *const Engine) -> *const SnapshotMessage {
    &unsafe { &*engine }.snapshot
}
