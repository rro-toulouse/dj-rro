//! Liaison entre le thread de contrôle et le thread audio : files SPSC sans verrou.

use rtrb::{Consumer, Producer, RingBuffer};

use crate::effects::EffectBank;
use crate::events::EngineEvent;
use crate::mix::Mix;
use crate::renderer::{Command, Renderer, RendererConfig, Snapshot};

/// Commandes en attente au plus entre deux buffers.
const COMMAND_CAPACITY: usize = 256;
/// Un seul Mix prêt en attente de bascule.
const MIX_CAPACITY: usize = 1;
/// Places de retour : le `Renderer` ne bascule que s'il peut y renvoyer l'ancien Mix.
const RETURN_CAPACITY: usize = 2;
/// Snapshots publiés par le thread audio, un par buffer ; au-delà, ils sont perdus sans conséquence.
const SNAPSHOT_CAPACITY: usize = 64;
/// Engine Events en attente d'être vidés ; au-delà, ils sont comptés comme perdus.
const EVENT_CAPACITY: usize = 1_024;

/// File pleine : la commande ou le Mix n'a pas été envoyé.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct QueueFull;

/// Côté thread de contrôle : envoie les commandes au `Renderer`.
pub struct Controller {
    commands: Producer<Command>,
    mixes: Producer<Mix>,
    returns: Consumer<Mix>,
    snapshots: Consumer<Snapshot>,
    events: Consumer<EngineEvent>,
    /// Dernier snapshot connu côté contrôle.
    last_snapshot: Snapshot,
}

impl Controller {
    /// Envoie une commande, appliquée au début du prochain buffer rendu.
    pub fn send(&mut self, command: impl Into<Command>) -> Result<(), QueueFull> {
        self.commands.push(command.into()).map_err(|_| QueueFull)
    }

    /// Propose un Mix prêt (décodé sur ce thread). Le `Renderer` le bascule au début d'un
    /// prochain buffer. Si une bascule est déjà en attente, le Mix est rendu à l'appelant.
    pub fn submit(&mut self, mix: Mix) -> Result<(), Mix> {
        self.collect();
        self.mixes
            .push(mix)
            .map_err(|rtrb::PushError::Full(mix)| mix)
    }

    /// Dernier état publié par le `Renderer` (à la fin de chaque buffer rendu) ; avant tout rendu,
    /// l'état initial.
    pub fn snapshot(&mut self) -> Snapshot {
        while let Ok(snapshot) = self.snapshots.pop() {
            self.last_snapshot = snapshot;
        }
        self.last_snapshot
    }

    /// Vide les Engine Events publiés par le `Renderer`, dans l'ordre de publication.
    pub fn events(&mut self) -> impl Iterator<Item = EngineEvent> + '_ {
        std::iter::from_fn(|| self.events.pop().ok())
    }

    /// Libère, sur ce thread, les Mix remplacés que le `Renderer` a renvoyés. Renvoie leur nombre.
    pub fn collect(&mut self) -> usize {
        let mut count = 0;
        while let Ok(old) = self.returns.pop() {
            drop(old);
            count += 1;
        }
        count
    }
}

/// Extrémités des files côté thread audio.
pub(crate) struct Queues {
    pub(crate) commands: Consumer<Command>,
    pub(crate) mixes: Consumer<Mix>,
    pub(crate) returns: Producer<Mix>,
    pub(crate) snapshots: Producer<Snapshot>,
    pub(crate) events: Producer<EngineEvent>,
}

/// Comme `channel`, avec une banque d'effets (port `Effect`, engine.md §5), construite hors du thread
/// audio. Sans banque, les Zones d'effets laissent passer le son sans le modifier.
pub fn channel_with_effects(config: RendererConfig, effects: EffectBank) -> (Controller, Renderer) {
    let (controller, mut renderer) = channel(config);
    renderer.set_effects(effects);
    (controller, renderer)
}

/// Crée la paire `Controller` (thread de contrôle) et `Renderer` (thread audio).
pub fn channel(config: RendererConfig) -> (Controller, Renderer) {
    let (commands, command_rx) = RingBuffer::new(COMMAND_CAPACITY);
    let (mixes, mix_rx) = RingBuffer::new(MIX_CAPACITY);
    let (return_tx, returns) = RingBuffer::new(RETURN_CAPACITY);
    let (snapshot_tx, snapshots) = RingBuffer::new(SNAPSHOT_CAPACITY);
    let (event_tx, events) = RingBuffer::new(EVENT_CAPACITY);
    let renderer = Renderer::with_queues(
        config,
        Queues {
            commands: command_rx,
            mixes: mix_rx,
            returns: return_tx,
            snapshots: snapshot_tx,
            events: event_tx,
        },
    );
    let last_snapshot = renderer.snapshot();
    (
        Controller {
            commands,
            mixes,
            returns,
            snapshots,
            events,
            last_snapshot,
        },
        renderer,
    )
}
