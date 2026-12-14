//! Contrôleur MIDI (platine, mixette ou instrument USB) comme `InputDevice` (PRD M7b, #159,
//! engine.md §9).
//!
//! Un mapping JSON par contrôleur dit quels messages donnent quels contrôles ; `MidiInput` traduit
//! les messages bruts horodatés de son transport en `TurntableState`. Le transport réel est midir
//! (`MidirTransport`) ; les tests en passent un faux.

mod mapping;
mod transport;

use std::time::Duration;

use rro_core::{CrossfaderResolution, InputCapabilities, InputDevice, TurntableState};

use crate::platter_speed::PlatterSpeedWindow;
use mapping::accepts;

pub use mapping::{
    CcBinding, CrossfaderBinding, JogBinding, JogEncoding, MidiButtons, MidiMapping,
    MidiMappingError, NoteBinding, DEFAULT_JOG_WINDOW_MS, MAX_JOG_WINDOW_MS,
};
pub use transport::{list_ports, MidiError, MidirTransport};

/// Message MIDI brut, horodaté à la réception en µs sur l'horloge du transport.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MidiMessage {
    pub timestamp_us: u64,
    pub bytes: Vec<u8>,
}

/// Transport MIDI, interne à l'adapter : midir en vrai, un faux en test.
pub trait MidiTransport: Send {
    /// Prochain message reçu, sans bloquer ; `None` s'il n'y en a pas.
    fn try_recv(&mut self) -> Option<MidiMessage>;
    /// Instant présent en µs, sur la même horloge que `MidiMessage::timestamp_us`.
    fn now_us(&self) -> u64;
}

/// Un contrôleur MIDI comme `InputDevice` : chaque message reconnu par le mapping publie l'état
/// complet du contrôleur. Sans message de jog, la Platter Speed retombe à zéro quand la fenêtre
/// glissante se vide : `try_read` publie alors un état de plus.
pub struct MidiInput {
    id: String,
    transport: Box<dyn MidiTransport>,
    mapping: MidiMapping,
    state: TurntableState,
    window: Option<PlatterSpeedWindow>,
}

impl MidiInput {
    /// Lit `transport` selon `mapping`, après l'avoir validé.
    pub fn new(
        id: impl Into<String>,
        transport: impl MidiTransport + 'static,
        mapping: MidiMapping,
    ) -> Result<Self, MidiMappingError> {
        mapping.validate()?;
        let window = mapping
            .jog
            .map(|j| PlatterSpeedWindow::new(Duration::from_millis(j.window_ms.into())));
        Ok(Self {
            id: id.into(),
            transport: Box::new(transport),
            mapping,
            state: TurntableState::default(),
            window,
        })
    }

    /// Ouvre le port d'entrée MIDI `port` par midir (nom exact, sinon partie de nom sans
    /// ambiguïté, sans tenir compte de la casse).
    pub fn open(port: &str, mapping: MidiMapping) -> Result<Self, MidiError> {
        mapping.validate().map_err(MidiError::Mapping)?;
        let transport = MidirTransport::open(port)?;
        let id = transport.port_name().to_string();
        Self::new(id, transport, mapping).map_err(MidiError::Mapping)
    }

    /// Pousse des pas de jog reçus à `t_us` et met à jour la Platter Speed.
    fn push_steps(&mut self, t_us: u64, steps: i32) {
        let (Some(window), Some(jog)) = (self.window.as_mut(), self.mapping.jog) else {
            return;
        };
        self.state.platter_speed = window.push(t_us, steps) / f32::from(jog.steps_per_turn);
    }

    /// Applique un message ; `true` s'il correspond à un contrôle du mapping.
    fn apply(&mut self, message: &MidiMessage) -> bool {
        let &[status, data1, data2] = message.bytes.as_slice() else {
            return false;
        };
        if data1 > 0x7F || data2 > 0x7F {
            return false;
        }
        // Canal numéroté comme sur les contrôleurs, 1 à 16.
        let channel = (status & 0x0F) + 1;
        let t_us = message.timestamp_us;
        match status & 0xF0 {
            0x90 | 0x80 => {
                let Some(bit) = self.mapping.buttons.bit_for(data1, channel) else {
                    return false;
                };
                if status & 0xF0 == 0x90 && data2 > 0 {
                    self.state.buttons |= bit;
                } else {
                    self.state.buttons &= !bit;
                }
            }
            0xB0 => {
                let m = self.mapping;
                if let Some(c) = m
                    .crossfader
                    .filter(|c| c.cc == data1 && accepts(c.channel, channel))
                {
                    let position = crossfader_position(data2);
                    self.state.crossfader = if c.inverted { -position } else { position };
                } else if let Some(_d) = m
                    .effects_dial
                    .filter(|d| d.cc == data1 && accepts(d.channel, channel))
                {
                    self.state.effects_dial = f32::from(data2) / 127.0;
                } else if let Some(j) = m
                    .jog
                    .filter(|j| j.cc == data1 && accepts(j.channel, channel))
                {
                    let steps = j.encoding.steps(data2);
                    self.push_steps(t_us, if j.inverted { -steps } else { steps });
                } else {
                    return false;
                }
            }
            _ => return false,
        }
        self.state.timestamp_us = t_us as i64;
        true
    }

    /// Fait vieillir la fenêtre du jog jusqu'à maintenant ; `true` si la Platter Speed a changé.
    fn decay(&mut self) -> bool {
        if self.state.platter_speed == 0.0 {
            return false;
        }
        let now = self.transport.now_us();
        let before = self.state.platter_speed;
        self.push_steps(now, 0);
        if self.state.platter_speed == before {
            return false;
        }
        self.state.timestamp_us = now as i64;
        true
    }
}

/// Position du Crossfader d'un CC absolu : 0 → −1, 64 → 0, 127 → +1, linéaire de chaque côté
/// (64 pas vers Green, 63 vers Blue), pour que le centre du contrôleur tombe sur 0.
fn crossfader_position(value: u8) -> f32 {
    let offset = f32::from(value) - 64.0;
    if offset < 0.0 {
        offset / 64.0
    } else {
        offset / 63.0
    }
}

impl InputDevice for MidiInput {
    fn id(&self) -> &str {
        &self.id
    }

    fn capabilities(&self) -> InputCapabilities {
        InputCapabilities {
            crossfader: CrossfaderResolution::Analog,
            platter: self.mapping.jog.is_some(),
            effects_dial: self.mapping.effects_dial.is_some(),
        }
    }

    fn try_read(&mut self) -> Option<TurntableState> {
        while let Some(message) = self.transport.try_recv() {
            if self.apply(&message) {
                return Some(self.state);
            }
        }
        self.decay().then_some(self.state)
    }
}
