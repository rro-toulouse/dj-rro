//! Rendu du Mix sur le thread audio : Output Clock, Song Position, transport (engine.md §2).
//!
//! `render` n'alloue pas, ne libère pas et ne prend aucun verrou.

use crate::channel::Queues;
use crate::crossfader::{next_zone, Crossfader, CrossfaderConfig, CrossfaderZone, OverrideSource};
use crate::deck::{read_interpolated, Deck, DeckMode, DeckState, ScratchConfig};
use crate::effects::{EffectBank, EffectContext, EffectSlot, EffectsConfig, SlotState};
use crate::events::{EngineEvent, EngineEventKind, PlatterMotion};
use crate::input::{buttons, TurntableState};
use crate::mix::{Mix, CHANNELS};
use crate::sampler::{Sampler, SamplerConfig};
use crate::timeline::{Lane, ZoneKind};
use crate::SAMPLE_RATE;

/// Gain fixe du master bus en M1 : −6 dB de headroom (engine.md §3.1), soit 10^(−6/20).
const HEADROOM: f32 = 0.501_187_2;

/// Pré-roll par défaut : 2 s à 48 kHz.
pub const DEFAULT_PREROLL_FRAMES: i64 = 2 * 48_000;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RendererConfig {
    /// Durée du Pré-roll en frames : la Song Position démarre à `-preroll_frames`.
    pub preroll_frames: i64,
    /// Courbe et lissage du Crossfader (engine.md §3.2).
    pub crossfader: CrossfaderConfig,
    /// Vitesse de référence et lissage du Scratch (engine.md §3.3).
    pub scratch: ScratchConfig,
    /// Seuils de détection des gestes (engine.md §4).
    pub gestures: GestureConfig,
    /// Effet de Rewind, saut au Checkpoint et Override qui suit (engine.md §4).
    pub rewind: RewindConfig,
    /// Fondu d'entrée et de sortie des Zones d'effets (engine.md §5).
    pub effects: EffectsConfig,
    /// Quantification et fondu de relance du sampler freestyle (engine.md §6).
    pub sampler: SamplerConfig,
}

/// Réglages du Rewind (🔬 : à régler à l'écoute).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RewindConfig {
    /// Durée de l'effet de rembobinage, en secondes.
    pub effect_s: f32,
    /// Vitesse de lecture au début et à la fin de l'effet (négatives : en arrière).
    pub start_rate: f32,
    pub end_rate: f32,
    /// À moins de cette durée du début de la Section en cours, le Rewind revient à la précédente.
    pub previous_section_within_s: f32,
    /// Durée pendant laquelle l'Override Rewind fait suivre au Crossfader la cible du Chart.
    pub override_s: f32,
    /// Fondu enchaîné entre la tête de Rewind et la lecture au Checkpoint (0 = saut net).
    pub fade_s: f32,
}

impl Default for RewindConfig {
    fn default() -> Self {
        Self {
            effect_s: 0.600,
            start_rate: -1.0,
            end_rate: -4.0,
            previous_section_within_s: 2.0,
            override_s: 3.0,
            fade_s: 0.005,
        }
    }
}

/// Rewind en cours : une tête commune lit les trois Stems en arrière.
#[derive(Debug, Clone, Copy, PartialEq)]
struct Rewind {
    head: f64,
    elapsed: i64,
    total: i64,
    checkpoint: i64,
    index: Option<u32>,
}

/// Fin de la tête de Rewind, effacée en fondu après le saut.
#[derive(Debug, Clone, Copy, PartialEq)]
struct RewindTail {
    position: f64,
    rate: f64,
    remaining: u32,
    total: u32,
}

/// Durée en frames à 48 kHz.
fn frames_of(seconds: f32) -> i64 {
    (f64::from(seconds.max(0.0)) * f64::from(SAMPLE_RATE)).round() as i64
}

/// Seuils du geste de Rewind (🔬, à régler à l'écoute).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct GestureConfig {
    /// Platter Speed (tours/s) sous laquelle la platine tourne « en arrière vite ». −1,0 par
    /// défaut, retenu à l'écoute avec la platine Wii (#90) : −1,5 demandait un geste trop violent.
    pub rewind_speed: f32,
    /// Durée, en secondes, pendant laquelle la vitesse doit rester sous le seuil.
    pub rewind_duration_s: f32,
    /// Platter Speed (tours/s, en valeur absolue) au-delà de laquelle la platine tourne dans un
    /// sens (`ScratchMotion`). 0,15 par défaut, à régler sur la platine (PRD M7a, ticket 8).
    pub scratch_motion_speed: f32,
    /// Hystérésis du sens : la platine revient à l'arrêt sous `scratch_motion_speed` moins
    /// cette valeur. 0,05 par défaut.
    pub scratch_motion_hysteresis: f32,
}

impl Default for GestureConfig {
    fn default() -> Self {
        Self {
            rewind_speed: -1.0,
            rewind_duration_s: 0.100,
            scratch_motion_speed: 0.15,
            scratch_motion_hysteresis: 0.05,
        }
    }
}

/// Changements du bouton Euphoria gardés entre deux publications (au-delà : perdus et comptés).
const EUPHORIA_EDGES: usize = 8;
/// Engine Events d'input (boutons, zone du Crossfader, sens de la platine) gardés entre deux
/// publications (au-delà : perdus et comptés).
const INPUT_EDGES: usize = 32;

impl Default for RendererConfig {
    fn default() -> Self {
        Self {
            preroll_frames: DEFAULT_PREROLL_FRAMES,
            crossfader: CrossfaderConfig::default(),
            scratch: ScratchConfig::default(),
            gestures: GestureConfig::default(),
            rewind: RewindConfig::default(),
            effects: EffectsConfig::default(),
            sampler: SamplerConfig::default(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TransportState {
    /// Mix chargé, lecture pas encore lancée.
    Stopped,
    Playing,
    /// Lecture suspendue : silence, Song Position figée, Output Clock qui avance.
    Paused,
    /// Fin des Stems atteinte : silence, Song Position figée.
    Ended,
}

/// Commande de transport, appliquée par le `Renderer` (au début d'un buffer).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TransportCommand {
    Play,
    Pause,
    /// Déplace la Song Position, en frames à 48 kHz.
    Seek(i64),
}

/// Commande reçue par le `Renderer`, par la file de commandes unique.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Command {
    Transport(TransportCommand),
    /// État normalisé d'un Input Device ; en M2, seul le Crossfader est lu.
    Input(TurntableState),
    /// Active (`Some(cible)`) ou libère (`None`) un Override du Crossfader.
    CrossfaderOverride {
        source: OverrideSource,
        target: Option<f32>,
    },
    /// Active ou désactive l'Euphoria : tant qu'elle est active, l'Override Euphoria fait
    /// suivre au Crossfader la cible du Chart. L'application gère la jauge et la durée.
    SetEuphoria(bool),
    /// Lance le Rewind : effet de rembobinage, puis saut au Checkpoint. Ignoré hors lecture
    /// ou pendant un Rewind en cours.
    TriggerRewind,
    /// Offsets de calibration, en frames (engine.md §2, PRD M7b) : `audio` retarde ce que le joueur
    /// entend, en plus de la latence de sortie ; `video` est publié pour l'affichage.
    SetOffsets {
        audio: i64,
        video: i64,
    },
}

impl From<TransportCommand> for Command {
    fn from(command: TransportCommand) -> Self {
        Command::Transport(command)
    }
}

impl From<TurntableState> for Command {
    fn from(state: TurntableState) -> Self {
        Command::Input(state)
    }
}

/// État lisible du transport à un instant donné.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Snapshot {
    pub state: TransportState,
    /// Song Position en frames à 48 kHz (négative pendant le Pré-roll).
    pub song_position_frames: i64,
    /// Output Clock : frames rendues depuis la création du `Renderer`.
    pub output_clock_frames: i64,
    /// Source de l'Override qui pilote le Crossfader, s'il y en a une.
    pub crossfader_override: Option<OverrideSource>,
    /// Position effective du Crossfader, [−1 ; +1] (après les Overrides, avant le lissage de gain).
    pub crossfader_position: f32,
    /// Position discrète du Crossfader, pour le Judge.
    pub crossfader_zone: CrossfaderZone,
    /// Platter Speed du dernier état d'input reçu, en tours/s.
    pub platter_speed: f32,
    /// Boutons du dernier état d'input reçu (`buttons::*`).
    pub buttons: u32,
    /// Engine Events perdus faute de place dans la file depuis la création du `Renderer`.
    pub events_dropped: u64,
    /// Un Rewind est en cours (effet de rembobinage, avant le saut au Checkpoint).
    pub rewinding: bool,
    /// Paramètre des effets, dans [0 ; 1], tiré des variations du dial d'effets.
    pub effects_param: f32,
    /// Offsets de calibration en cours, en frames (`Command::SetOffsets`).
    pub audio_offset_frames: i64,
    pub video_offset_frames: i64,
    /// Deck du Stem Green.
    pub green_deck: DeckState,
    /// Deck du Stem Blue.
    pub blue_deck: DeckState,
}

pub struct Renderer {
    config: RendererConfig,
    mix: Option<Mix>,
    state: TransportState,
    output_clock: i64,
    /// Ancre de la Song Position : `(songOrigin, outputFramesAtOrigin)`.
    song_origin: i64,
    output_frames_at_origin: i64,
    /// Song Position quand elle ne dérive pas de l'Output Clock (arrêt, fin).
    frozen_position: i64,
    /// Latence de sortie annoncée par le backend, en frames.
    output_latency: i64,
    /// Offsets de calibration (`Command::SetOffsets`), en frames.
    audio_offset: i64,
    video_offset: i64,
    /// Files vers le `Controller` : commandes, Mix prêt, retour de l'ancien Mix.
    queues: Option<Queues>,
    crossfader: Crossfader,
    /// Dernier état d'input reçu : le dernier l'emporte, champ par champ.
    platter_speed: f32,
    buttons: u32,
    /// Têtes de lecture des Stems Green et Blue ; le Stem Red suit la Song Position.
    green_deck: Deck,
    blue_deck: Deck,
    /// Engine Events perdus faute de place dans la file.
    events_dropped: u64,
    /// Euphoria demandée par l'application, et cibles des Overrides pilotés par le Chart telles
    /// qu'appliquées au Crossfader (pour ne les changer que lorsqu'elles changent).
    euphoria: bool,
    applied_euphoria: Option<f32>,
    applied_centre: Option<f32>,
    applied_rewind: Option<f32>,
    /// Rewind : effet en cours, fin de la tête en fondu, saut à publier, Override restant.
    rewind: Option<Rewind>,
    rewind_tail: Option<RewindTail>,
    rewind_done: Option<(i64, Option<u32>)>,
    jump_from: Option<i64>,
    rewind_override_left: i64,
    /// Effets : banque, état de chaque emplacement, paramètre du dial, dernière position reçue du
    /// dial (sans fin : on n'en garde que les variations), pas du fondu par frame.
    effects: EffectBank,
    effect_slots: [SlotState; 4],
    effects_param: f32,
    last_dial: Option<f32>,
    effect_fade_step: f32,
    /// Sampler freestyle : une voix par Lane.
    sampler: Sampler,
    /// Geste de Rewind : frames rendues sous le seuil, et prêt à publier un nouveau geste.
    rewind_frames: i64,
    rewind_armed: bool,
    /// Bouton Euphoria : dernier état connu, et changements en attente de publication.
    euphoria_button: bool,
    euphoria_edges: [bool; EUPHORIA_EDGES],
    euphoria_edges_len: usize,
    input_edges: [EngineEventKind; INPUT_EDGES],
    input_edges_len: usize,
    /// Zone du Crossfader du joueur, sans les Overrides : publiée au Judge.
    player_zone: CrossfaderZone,
    /// Sens de la platine publié au Judge.
    platter_motion: PlatterMotion,
    /// Coefficient par frame du passe-bas du Scratch, calculé une fois.
    scratch_alpha: f64,
    /// Durée du fondu de sortie du Scratch, en frames.
    scratch_exit_fade_frames: u32,
}

impl Renderer {
    pub fn new(config: RendererConfig) -> Self {
        Self {
            config,
            mix: None,
            state: TransportState::Stopped,
            output_clock: 0,
            song_origin: 0,
            output_frames_at_origin: 0,
            frozen_position: -config.preroll_frames,
            output_latency: 0,
            audio_offset: 0,
            video_offset: 0,
            queues: None,
            crossfader: Crossfader::new(config.crossfader, SAMPLE_RATE),
            platter_speed: 0.0,
            buttons: 0,
            green_deck: Deck::new(-config.preroll_frames),
            blue_deck: Deck::new(-config.preroll_frames),
            events_dropped: 0,
            euphoria: false,
            applied_euphoria: None,
            applied_centre: None,
            applied_rewind: None,
            rewind: None,
            rewind_tail: None,
            rewind_done: None,
            jump_from: None,
            rewind_override_left: 0,
            effects: EffectBank::new(),
            effect_slots: [SlotState::default(); 4],
            effects_param: 0.5,
            last_dial: None,
            effect_fade_step: {
                let frames = config.effects.fade_s.max(0.0) * SAMPLE_RATE as f32;
                if frames >= 1.0 {
                    1.0 / frames
                } else {
                    1.0
                }
            },
            sampler: Sampler::new(config.sampler, SAMPLE_RATE),
            rewind_frames: 0,
            rewind_armed: true,
            euphoria_button: false,
            euphoria_edges: [false; EUPHORIA_EDGES],
            euphoria_edges_len: 0,
            input_edges: [EngineEventKind::Beat; INPUT_EDGES],
            input_edges_len: 0,
            player_zone: CrossfaderZone::Centre,
            platter_motion: PlatterMotion::Still,
            scratch_alpha: config.scratch.smoothing_alpha(SAMPLE_RATE),
            scratch_exit_fade_frames: (config.scratch.exit_fade_s.max(0.0) * SAMPLE_RATE as f32)
                .round() as u32,
        }
    }

    /// Banque d'effets, construite hors du thread audio (avant le démarrage de la sortie).
    pub(crate) fn set_effects(&mut self, effects: EffectBank) {
        self.effects = effects;
    }

    pub(crate) fn with_queues(config: RendererConfig, queues: Queues) -> Self {
        Self {
            queues: Some(queues),
            ..Self::new(config)
        }
    }

    /// Remplace le Mix : transport arrêté au début du Pré-roll. L'ancien Mix est libéré ici :
    /// sur le thread audio, passer par `Controller::submit`.
    pub fn load(&mut self, mix: Mix) {
        drop(self.swap_mix(mix));
    }

    fn swap_mix(&mut self, mix: Mix) -> Option<Mix> {
        self.state = TransportState::Stopped;
        self.frozen_position = -self.config.preroll_frames;
        self.sync_decks();
        self.sampler.cut();
        // Le Rewind de l'ancien Mix (effet, traîne du saut, Override) ne survit pas au nouveau.
        self.rewind = None;
        self.rewind_tail = None;
        self.rewind_override_left = 0;
        self.mix.replace(mix)
    }

    /// Début de buffer : bascule du Mix prêt, puis commandes, dans l'ordre d'envoi.
    fn drain_queues(&mut self) {
        let Some(mut queues) = self.queues.take() else {
            return;
        };
        // Bascule seulement si l'ancien Mix peut repartir : il n'est jamais libéré ici.
        if queues.returns.slots() > 0 {
            if let Ok(mix) = queues.mixes.pop() {
                if let Some(old) = self.swap_mix(mix) {
                    let _ = queues.returns.push(old);
                }
            }
        }
        while let Ok(command) = queues.commands.pop() {
            self.apply(command);
        }
        self.queues = Some(queues);
    }

    /// Lance ou reprend la lecture depuis la Song Position courante.
    /// Sans effet sans Mix, en lecture ou en `Ended` (seul un `Seek` en arrière relance).
    fn play(&mut self) {
        if self.mix.is_none()
            || !matches!(self.state, TransportState::Stopped | TransportState::Paused)
        {
            return;
        }
        self.anchor(self.frozen_position);
        self.state = TransportState::Playing;
    }

    pub fn apply(&mut self, command: impl Into<Command>) {
        match command.into() {
            Command::Transport(command) => self.apply_transport(command),
            // Le dernier état reçu l'emporte ; seul le Crossfader est lu en M2.
            Command::Input(state) => {
                self.crossfader.set_position(state.crossfader);
                let zone = next_zone(
                    self.player_zone,
                    state.crossfader,
                    self.config.crossfader.zone_threshold,
                    self.config.crossfader.zone_hysteresis,
                );
                if zone != self.player_zone {
                    self.player_zone = zone;
                    self.push_input_edge(EngineEventKind::CrossfaderZone(zone));
                }
                if state.platter_speed.is_finite() {
                    self.platter_speed = state.platter_speed;
                }
                let motion = self.next_platter_motion();
                if motion != self.platter_motion {
                    self.platter_motion = motion;
                    self.push_input_edge(EngineEventKind::ScratchMotion(motion));
                }
                // Dial sans fin : la variation par le plus court chemin (passage de 1 à 0 compris)
                // s'ajoute au paramètre, borné à [0 ; 1]. Le premier état ne sert que de référence.
                if state.effects_dial.is_finite() {
                    if let Some(previous) = self.last_dial {
                        let mut delta = state.effects_dial - previous;
                        if delta > 0.5 {
                            delta -= 1.0;
                        } else if delta < -0.5 {
                            delta += 1.0;
                        }
                        self.effects_param = (self.effects_param + delta).clamp(0.0, 1.0);
                    }
                    self.last_dial = Some(state.effects_dial);
                }
                // Boutons de Lane : chaque appui et chaque relâchement, dans l'ordre des Lanes.
                for (bit, lane) in [
                    (buttons::GREEN, Lane::Green),
                    (buttons::RED, Lane::Red),
                    (buttons::BLUE, Lane::Blue),
                ] {
                    let pressed = state.buttons & bit != 0;
                    if pressed != (self.buttons & bit != 0) {
                        self.push_input_edge(if pressed {
                            EngineEventKind::ButtonDown(lane)
                        } else {
                            EngineEventKind::ButtonUp(lane)
                        });
                    }
                }
                self.buttons = state.buttons;
                self.sampler.on_buttons(state.buttons);
                // Bouton Euphoria : chaque changement est gardé, publié en fin de buffer.
                let euphoria = state.buttons & buttons::EUPHORIA != 0;
                if euphoria != self.euphoria_button {
                    self.euphoria_button = euphoria;
                    if self.euphoria_edges_len < EUPHORIA_EDGES {
                        self.euphoria_edges[self.euphoria_edges_len] = euphoria;
                        self.euphoria_edges_len += 1;
                    } else {
                        self.events_dropped += 1;
                    }
                }
            }
            Command::CrossfaderOverride { source, target } => {
                self.crossfader.set_override(source, target)
            }
            Command::SetEuphoria(on) => self.euphoria = on,
            Command::TriggerRewind => self.trigger_rewind(),
            Command::SetOffsets { audio, video } => {
                self.audio_offset = audio;
                self.video_offset = video;
            }
        }
        self.sync_decks();
    }

    /// Début de buffer : Overrides pilotés par le Chart, à la Song Position courante. L'Euphoria
    /// vise la cible de crossfade du Chart ; une Zone de centre forcé active l'Override Centre.
    /// Un Override n'est mis à jour que si sa cible change (le lissage de M2 fait le reste).
    fn update_chart_overrides(&mut self) {
        let Some(mix) = &self.mix else { return };
        let position = self.song_position();
        let timeline = mix.timeline();
        let euphoria = self
            .euphoria
            .then(|| timeline.crossfade_target_at(position));
        let rewind =
            (self.rewind_override_left > 0).then(|| timeline.crossfade_target_at(position));
        if rewind != self.applied_rewind {
            self.crossfader.set_override(OverrideSource::Rewind, rewind);
            self.applied_rewind = rewind;
        }
        let centre = timeline
            .in_zone(ZoneKind::ForcedCentre, position)
            .then_some(0.0);
        if euphoria != self.applied_euphoria {
            self.crossfader
                .set_override(OverrideSource::Euphoria, euphoria);
            self.applied_euphoria = euphoria;
        }
        if centre != self.applied_centre {
            self.crossfader.set_override(OverrideSource::Centre, centre);
            self.applied_centre = centre;
        }
    }

    /// Début de buffer : pour chaque emplacement, la Zone d'effets qui couvre la Song Position.
    /// Une nouvelle Zone remet l'effet à zéro (`reset`) ; le fondu se fait ensuite frame par frame.
    fn update_effects(&mut self) {
        let Some(mix) = &self.mix else { return };
        let position = self.song_position();
        for slot in EffectSlot::ALL {
            let zone = mix.timeline().zones().iter().find(|z| {
                let ZoneKind::Effect { all, .. } = z.kind else {
                    return false;
                };
                z.contains(position)
                    && match slot {
                        EffectSlot::All => all,
                        EffectSlot::Green => !all && z.lane == Lane::Green,
                        EffectSlot::Blue => !all && z.lane == Lane::Blue,
                        EffectSlot::Red => !all && z.lane == Lane::Red,
                    }
            });
            let state = &mut self.effect_slots[slot.index()];
            match zone.map(|z| (z.kind, z.start)) {
                Some((ZoneKind::Effect { effect, .. }, start)) => {
                    state.active = true;
                    if state.zone_start != Some(start) {
                        state.zone_start = Some(start);
                        state.current = Some(effect);
                        if let Some(e) = self.effects.get_mut(slot, effect) {
                            e.reset();
                        }
                    }
                }
                _ => {
                    state.active = false;
                    state.zone_start = None;
                }
            }
        }
    }

    /// Début de buffer : engage, poursuit ou quitte le Scratch de chaque Deck. Condition :
    /// lecture en cours, Song Position dans une Scratch Zone de la Lane, bouton de la Lane maintenu.
    fn update_scratch(&mut self) {
        let position = self.song_position();
        // Pendant un Rewind, la tête commune lit les trois Stems : pas de Scratch.
        let playing = self.state == TransportState::Playing && self.rewind.is_none();
        let target = f64::from(self.platter_speed) / f64::from(self.config.scratch.reference_speed);
        let Some(mix) = &self.mix else { return };
        for (deck, lane, bit) in [
            (&mut self.green_deck, Lane::Green, buttons::GREEN),
            (&mut self.blue_deck, Lane::Blue, buttons::BLUE),
        ] {
            let active = playing
                && self.buttons & bit != 0
                && mix.timeline().in_scratch_zone(lane, position);
            if active {
                deck.scratch(target, self.scratch_alpha);
            } else if deck.mode() == DeckMode::Scratch {
                deck.release(position, self.scratch_exit_fade_frames);
            }
        }
    }

    /// Recale les Decks en `Play` sur la Song Position (après un chargement ou une commande).
    fn sync_decks(&mut self) {
        let position = self.song_position();
        self.green_deck.follow(position);
        self.blue_deck.follow(position);
    }

    fn apply_transport(&mut self, command: TransportCommand) {
        match command {
            TransportCommand::Play => self.play(),
            TransportCommand::Pause => {
                if self.state == TransportState::Playing {
                    self.frozen_position = self.song_position();
                    self.state = TransportState::Paused;
                }
            }
            TransportCommand::Seek(position) => {
                // Un seek annule un Rewind en cours.
                self.rewind = None;
                self.rewind_tail = None;
                self.sampler.cut();
                self.seek(position)
            }
        }
    }

    /// Latence de sortie annoncée par le backend (0 par défaut, et en offline).
    pub fn set_output_latency_frames(&mut self, frames: i64) {
        self.output_latency = frames;
    }

    /// Retard entre la position rendue et ce que le joueur entend, en lecture : latence de sortie
    /// et offset audio de calibration (engine.md §2).
    fn heard_delay(&self) -> i64 {
        self.output_latency + self.audio_offset
    }

    /// La Song Position publiée est la position entendue : en lecture, la position rendue moins
    /// la latence de sortie et l'offset audio. Figée, elle vaut la position figée.
    pub fn snapshot(&self) -> Snapshot {
        let heard = match self.state {
            // Pendant l'effet de Rewind, la position publiée est celle de la tête.
            TransportState::Playing if self.rewind.is_some() => self.song_position(),
            TransportState::Playing => self.song_position() - self.heard_delay(),
            TransportState::Stopped | TransportState::Paused | TransportState::Ended => {
                self.song_position()
            }
        };
        let offset = heard - self.song_position();
        Snapshot {
            state: self.state,
            song_position_frames: heard,
            output_clock_frames: self.output_clock,
            crossfader_override: self.crossfader.winner(),
            crossfader_position: self.crossfader.position(),
            crossfader_zone: self.crossfader.zone(),
            platter_speed: self.platter_speed,
            buttons: self.buttons,
            events_dropped: self.events_dropped,
            rewinding: self.rewind.is_some(),
            effects_param: self.effects_param,
            audio_offset_frames: self.audio_offset,
            video_offset_frames: self.video_offset,
            green_deck: self.green_deck.state(offset),
            blue_deck: self.blue_deck.state(offset),
        }
    }

    /// Rend `out.len() / 2` frames stéréo entrelacées et fait avancer l'Output Clock d'autant.
    /// Sens de la platine d'après la dernière Platter Speed, avec hystérésis : il faut dépasser
    /// le seuil pour prendre un sens, et repasser sous le seuil moins l'hystérésis pour s'arrêter.
    /// Un passage direct d'un sens à l'autre ne passe pas par l'arrêt.
    fn next_platter_motion(&self) -> PlatterMotion {
        let speed = self.platter_speed;
        let enter = self.config.gestures.scratch_motion_speed;
        let leave = enter - self.config.gestures.scratch_motion_hysteresis;
        match self.platter_motion {
            _ if speed > enter => PlatterMotion::Up,
            _ if speed < -enter => PlatterMotion::Down,
            PlatterMotion::Up if speed < leave => PlatterMotion::Still,
            PlatterMotion::Down if speed > -leave => PlatterMotion::Still,
            motion => motion,
        }
    }

    /// Garde un Engine Event d'input, publié en fin de buffer ; au-delà de la place, il est perdu
    /// et compté.
    fn push_input_edge(&mut self, kind: EngineEventKind) {
        if self.input_edges_len < INPUT_EDGES {
            self.input_edges[self.input_edges_len] = kind;
            self.input_edges_len += 1;
        } else {
            self.events_dropped += 1;
        }
    }

    pub fn render(&mut self, out: &mut [f32]) {
        self.drain_queues();
        self.update_scratch();
        self.update_chart_overrides();
        self.update_effects();
        let playing = self.state == TransportState::Playing && self.rewind.is_none();
        self.sampler
            .update(self.mix.as_ref(), playing, self.song_position());
        let was_playing = self.state == TransportState::Playing;
        let start = self.song_position();
        for frame in out.as_chunks_mut::<CHANNELS>().0 {
            frame.fill(0.0);
            // Le lissage avance à chaque frame, quel que soit l'état du transport.
            let gains = self.crossfader.next_gains();
            if self.state == TransportState::Playing {
                if self.rewind.is_some() {
                    self.render_rewind_frame(frame, gains);
                } else {
                    self.render_playing_frame(frame, gains);
                }
            }
            self.output_clock += 1;
        }
        self.sync_decks();
        if was_playing && self.rewind_override_left > 0 {
            self.rewind_override_left -= (out.len() / CHANNELS) as i64;
        }
        let rewind_gesture = self.detect_rewind_gesture(was_playing, start);
        // Après un saut de Rewind dans ce buffer, seule la plage parcourue depuis le Checkpoint
        // compte ; pendant le recul, rien n'est franchi.
        let from = self.jump_from.take().unwrap_or(start);
        let range = was_playing.then(|| from..self.song_position());
        let ended = was_playing && self.state == TransportState::Ended;
        self.publish_events(start, range, ended, rewind_gesture);
        self.publish_snapshot();
    }

    /// Fin de buffer : geste de Rewind. Pendant la lecture, hors Scratch, les frames
    /// rendues avec la dernière Platter Speed sous le seuil s'additionnent ; à la durée voulue, le
    /// geste est publié une fois, à la position exacte où elle est atteinte. Il faut repasser
    /// au-dessus du seuil pour qu'un nouveau geste compte.
    fn detect_rewind_gesture(&mut self, was_playing: bool, start: i64) -> Option<i64> {
        let scratching = self.green_deck.mode() == DeckMode::Scratch
            || self.blue_deck.mode() == DeckMode::Scratch;
        if !was_playing || scratching || self.rewind.is_some() || self.jump_from.is_some() {
            self.rewind_frames = 0;
            return None;
        }
        if self.platter_speed >= self.config.gestures.rewind_speed {
            self.rewind_frames = 0;
            self.rewind_armed = true;
            return None;
        }
        if !self.rewind_armed {
            return None;
        }
        let needed = (f64::from(self.config.gestures.rewind_duration_s) * f64::from(SAMPLE_RATE))
            .round() as i64;
        let before = self.rewind_frames;
        self.rewind_frames += self.song_position() - start;
        (self.rewind_frames >= needed).then(|| {
            self.rewind_armed = false;
            start + (needed - before).max(0)
        })
    }

    /// Fin de buffer : publie les Engine Events, dans un ordre fixe : changements du bouton
    /// Euphoria (à la position de début du buffer), puis, pendant la lecture, ce qui a été franchi
    /// dans `range` (fins de Zone, débuts de Section, débuts de Zone, temps), le geste de Rewind,
    /// la fin du Mix. Chaque type est trié par position. Une file pleine compte l'événement comme
    /// perdu.
    fn publish_events(
        &mut self,
        start: i64,
        range: Option<std::ops::Range<i64>>,
        ended: bool,
        rewind_gesture: Option<i64>,
    ) {
        let edges = std::mem::take(&mut self.euphoria_edges_len);
        let input_edges = std::mem::take(&mut self.input_edges_len);
        let started = self.sampler.take_started();
        let rewind_done = self.rewind_done.take();
        let Some(queues) = self.queues.as_mut() else {
            return;
        };
        // Le joueur réagit à ce qu'il entend : en lecture, ses gestes sont datés à la position
        // entendue, dans le repère de la Song Position publiée (#153).
        let geste = if range.is_some() {
            start - (self.output_latency + self.audio_offset)
        } else {
            start
        };
        let dropped = &mut self.events_dropped;
        let mut push = |kind, position| {
            if queues.events.push(EngineEvent { kind, position }).is_err() {
                *dropped += 1;
            }
        };
        for &pressed in &self.euphoria_edges[..edges] {
            push(EngineEventKind::EuphoriaButton(pressed), geste);
        }
        for &kind in &self.input_edges[..input_edges] {
            push(kind, geste);
        }
        let (Some(mix), Some(range)) = (&self.mix, range) else {
            return;
        };
        let timeline = mix.timeline();
        for z in timeline.zones() {
            if range.contains(&z.end) {
                push(
                    EngineEventKind::ZoneExit {
                        kind: z.kind,
                        lane: z.lane,
                    },
                    z.end,
                );
            }
        }
        for (index, section) in timeline.sections().iter().enumerate() {
            if range.contains(&section.start) {
                push(EngineEventKind::SectionStart(index as u32), section.start);
            }
        }
        for z in timeline.zones() {
            if range.contains(&z.start) {
                push(
                    EngineEventKind::ZoneEnter {
                        kind: z.kind,
                        lane: z.lane,
                    },
                    z.start,
                );
            }
        }
        for beat in timeline.beats_in(range.clone()) {
            push(EngineEventKind::Beat, beat);
        }
        for (n, position) in started.into_iter().flatten() {
            push(EngineEventKind::SampleTriggered(n), position);
        }
        if let Some(position) = rewind_gesture {
            push(EngineEventKind::RewindGesture, position);
        }
        if let Some((position, index)) = rewind_done {
            push(EngineEventKind::RewindDone(index), position);
        }
        if ended {
            push(EngineEventKind::MixEnded, mix.frames() as i64);
        }
    }

    /// Fin de buffer : publie l'état vers le `Controller` s'il reste de la place.
    fn publish_snapshot(&mut self) {
        let snapshot = self.snapshot();
        if let Some(queues) = self.queues.as_mut() {
            let _ = queues.snapshots.push(snapshot);
        }
    }

    /// Lance le Rewind depuis la Song Position : Checkpoint choisi tout de suite, Decks en Play.
    fn trigger_rewind(&mut self) {
        if self.state != TransportState::Playing || self.rewind.is_some() {
            return;
        }
        let Some(mix) = &self.mix else { return };
        let position = self.song_position();
        let within = frames_of(self.config.rewind.previous_section_within_s);
        let (checkpoint, index) = mix.timeline().rewind_checkpoint(position, within);
        self.green_deck.release(position, 0);
        self.blue_deck.release(position, 0);
        self.sampler.cut();
        self.rewind = Some(Rewind {
            head: position as f64,
            elapsed: 0,
            total: frames_of(self.config.rewind.effect_s).max(1),
            checkpoint,
            index,
        });
    }

    /// Une frame de l'effet de Rewind : les trois Stems lus en arrière par la tête commune, à une
    /// vitesse qui passe linéairement de `start_rate` à `end_rate`. À la fin de l'effet, la Song
    /// Position saute au Checkpoint (à la frame suivante), avec un fondu depuis la tête.
    fn render_rewind_frame(&mut self, frame: &mut [f32; CHANNELS], gains: (f32, f32)) {
        let (Some(mix), Some(rewind)) = (&self.mix, self.rewind.as_mut()) else {
            return;
        };
        let config = self.config.rewind;
        let t = rewind.elapsed as f64 / rewind.total as f64;
        let rate = f64::from(config.start_rate)
            + (f64::from(config.end_rate) - f64::from(config.start_rate)) * t;
        *frame = mix_at(mix, rewind.head, gains);
        rewind.head += rate;
        rewind.elapsed += 1;
        if rewind.elapsed < rewind.total {
            return;
        }
        let Rewind {
            head,
            checkpoint,
            index,
            ..
        } = *rewind;
        self.rewind = None;
        let fade = frames_of(config.fade_s) as u32;
        self.rewind_tail = (fade > 0).then_some(RewindTail {
            position: head,
            rate,
            remaining: fade,
            total: fade,
        });
        // La frame suivante est la première au Checkpoint.
        self.song_origin = checkpoint;
        self.output_frames_at_origin = self.output_clock + 1;
        self.jump_from = Some(checkpoint);
        self.rewind_done = Some((checkpoint, index));
        self.rewind_override_left = frames_of(config.override_s);
    }

    fn render_playing_frame(&mut self, frame: &mut [f32; CHANNELS], (green, blue): (f32, f32)) {
        let Some(mix) = &self.mix else { return };
        let position = self.song_position();
        self.green_deck.follow(position);
        self.blue_deck.follow(position);
        let length = mix.frames() as i64;
        if position >= length {
            self.state = TransportState::Ended;
            self.frozen_position = length;
            return;
        }
        let green_frame = self.green_deck.next_frame(mix.green());
        let blue_frame = self.blue_deck.next_frame(mix.blue());
        if position >= 0 {
            let start = position as usize * CHANNELS;
            let ctx = EffectContext {
                param: self.effects_param,
                beat_frames: mix.timeline().beat_frames_at(position),
                beat_offset: mix.timeline().beat_offset_at(position),
                song_position: position,
            };
            let step = self.effect_fade_step;
            let slots = &mut self.effect_slots;
            let bank = &mut self.effects;
            let mut red_frame = [0.0; CHANNELS];
            red_frame.copy_from_slice(&mix.red().samples()[start..start + CHANNELS]);
            // Voix du sampler : ajoutées au son de leur Lane, avant l'effet et le Crossfader.
            let mut green_frame = green_frame;
            let mut blue_frame = blue_frame;
            for (index, lane) in [&mut green_frame, &mut blue_frame, &mut red_frame]
                .into_iter()
                .enumerate()
            {
                let voice = self.sampler.next_frame(index, mix, position);
                for (s, v) in lane.iter_mut().zip(voice) {
                    *s += v;
                }
            }
            // Effets de Lane : après le Deck, avant le gain du Crossfader.
            let green_frame = apply_effect(slots, bank, EffectSlot::Green, step, green_frame, &ctx);
            let blue_frame = apply_effect(slots, bank, EffectSlot::Blue, step, blue_frame, &ctx);
            let red_frame = apply_effect(slots, bank, EffectSlot::Red, step, red_frame, &ctx);
            let mut sum = [0.0; CHANNELS];
            for (channel, s) in sum.iter_mut().enumerate() {
                // Le Stem Red ne passe pas par le Crossfader (ADR 0005).
                *s = green_frame[channel] * green + blue_frame[channel] * blue + red_frame[channel];
            }
            // Effet `all` : sur la somme, avant le headroom du master bus.
            let sum = apply_effect(slots, bank, EffectSlot::All, step, sum, &ctx);
            for (sample, s) in frame.iter_mut().zip(sum) {
                *sample = s * HEADROOM;
            }
        }
        // Fondu de sortie du Rewind : la tête de Rewind s'efface, à sa dernière vitesse.
        if let Some(tail) = self.rewind_tail.as_mut() {
            let old = mix_at(mix, tail.position, (green, blue));
            let w = tail.remaining as f32 / tail.total as f32;
            for (sample, old) in frame.iter_mut().zip(old) {
                *sample = old * w + *sample * (1.0 - w);
            }
            tail.position += tail.rate;
            tail.remaining -= 1;
            if tail.remaining == 0 {
                self.rewind_tail = None;
            }
        }
        if position + 1 >= length {
            self.state = TransportState::Ended;
            self.frozen_position = length;
        }
    }

    /// Seek borné à [−Pré-roll ; fin du Mix] ; à la fin du Mix (ou au-delà), le transport passe à `Ended`.
    fn seek(&mut self, position: i64) {
        let Some(mix) = &self.mix else { return };
        let length = mix.frames() as i64;
        let position = position.clamp(-self.config.preroll_frames, length);
        if position == length {
            self.state = TransportState::Ended;
            self.frozen_position = length;
            return;
        }
        match self.state {
            TransportState::Playing => self.anchor(position),
            // Un Seek en arrière depuis la fin relance la lecture.
            TransportState::Ended => {
                self.anchor(position);
                self.state = TransportState::Playing;
            }
            TransportState::Stopped | TransportState::Paused => self.frozen_position = position,
        }
    }

    fn anchor(&mut self, song_position: i64) {
        self.song_origin = song_position;
        self.output_frames_at_origin = self.output_clock;
    }

    fn song_position(&self) -> i64 {
        if let (TransportState::Playing, Some(rewind)) = (self.state, &self.rewind) {
            return rewind.head.round() as i64;
        }
        match self.state {
            TransportState::Playing => {
                self.song_origin + (self.output_clock - self.output_frames_at_origin)
            }
            TransportState::Stopped | TransportState::Paused | TransportState::Ended => {
                self.frozen_position
            }
        }
    }
}

/// Mélange des trois Stems lus à `position` (interpolée), avec les gains du Crossfader et le
/// headroom du master bus ; le Stem Red ne passe pas par le Crossfader (ADR 0005).
fn mix_at(mix: &Mix, position: f64, (green, blue): (f32, f32)) -> [f32; CHANNELS] {
    let g = read_interpolated(mix.green(), position);
    let b = read_interpolated(mix.blue(), position);
    let r = read_interpolated(mix.red(), position);
    let mut frame = [0.0; CHANNELS];
    for c in 0..CHANNELS {
        frame[c] = (g[c] * green + b[c] * blue + r[c]) * HEADROOM;
    }
    frame
}

/// Applique l'effet de l'emplacement `slot` à une frame, avec le fondu d'entrée et de sortie :
/// poids 0 = son d'origine (l'effet n'est pas appelé), 1 = son traité. Sans effet dans la banque,
/// la frame passe sans modification.
fn apply_effect(
    slots: &mut [SlotState; 4],
    bank: &mut EffectBank,
    slot: EffectSlot,
    step: f32,
    frame: [f32; CHANNELS],
    ctx: &EffectContext,
) -> [f32; CHANNELS] {
    let state = &mut slots[slot.index()];
    state.weight = if state.active {
        (state.weight + step).min(1.0)
    } else {
        (state.weight - step).max(0.0)
    };
    if state.weight <= 0.0 {
        state.current = None;
        return frame;
    }
    let Some(effect) = state.current.and_then(|kind| bank.get_mut(slot, kind)) else {
        return frame;
    };
    let wet = effect.process(frame, ctx);
    if state.weight >= 1.0 {
        return wet;
    }
    let w = state.weight;
    [
        wet[0] * w + frame[0] * (1.0 - w),
        wet[1] * w + frame[1] * (1.0 - w),
    ]
}
