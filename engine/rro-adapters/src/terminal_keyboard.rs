//! Clavier du terminal, premier `InputDevice` (PRD M2).
//!
//! Les touches du Crossfader deviennent des `TurntableState` ; P et Q, qui ne sont pas des états
//! de contrôleur, partent vers l'application par `AppKeys`. Positions verrouillées : le
//! relâchement d'une touche n'est pas fiable dans un terminal.

use std::sync::mpsc::{self, Receiver, Sender};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use crossterm::event::{self, Event, KeyCode, KeyEvent, KeyEventKind};
use crossterm::terminal;
use rro_core::{CrossfaderResolution, InputCapabilities, InputDevice, TurntableState};

/// Ce qu'une touche demande.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum KeyAction {
    /// Place le Crossfader, [−1 ; +1].
    Crossfader(f32),
    TogglePause,
    Quit,
}

/// Commande de l'application, hors état de contrôleur.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AppKey {
    TogglePause,
    Quit,
}

/// 9 positions : ← et → aux extrémités, ↓ et Espace au centre, 1 à 9 par pas de 0,25.
pub const KEYBOARD_CAPABILITIES: InputCapabilities = InputCapabilities {
    crossfader: CrossfaderResolution::Steps(9),
    platter: false,
    effects_dial: false,
};

/// Traduit une touche ; seul l'appui compte (Windows envoie aussi relâchements et répétitions).
pub fn translate(key: KeyEvent) -> Option<KeyAction> {
    if key.kind != KeyEventKind::Press {
        return None;
    }
    match key.code {
        KeyCode::Left => Some(KeyAction::Crossfader(-1.0)),
        KeyCode::Right => Some(KeyAction::Crossfader(1.0)),
        KeyCode::Down | KeyCode::Char(' ') => Some(KeyAction::Crossfader(0.0)),
        KeyCode::Char(c @ '1'..='9') => {
            let rang = c as u8 - b'1';
            Some(KeyAction::Crossfader(-1.0 + 0.25 * f32::from(rang)))
        }
        KeyCode::Char('p' | 'P') => Some(KeyAction::TogglePause),
        KeyCode::Char('q' | 'Q') | KeyCode::Esc => Some(KeyAction::Quit),
        _ => None,
    }
}

/// Mode brut du terminal, désactivé quand le garde est détruit (panique comprise).
pub struct RawModeGuard(());

impl Drop for RawModeGuard {
    fn drop(&mut self) {
        let _ = terminal::disable_raw_mode();
    }
}

/// Ouvre le clavier : active le mode brut et renvoie le périphérique, les touches de
/// l'application et le garde qui restaure le terminal.
pub fn open() -> std::io::Result<(TerminalKeyboardInput, AppKeys, RawModeGuard)> {
    terminal::enable_raw_mode()?;
    let guard = RawModeGuard(());
    // Une panique restaure le terminal avant d'afficher son message.
    let precedent = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let _ = terminal::disable_raw_mode();
        precedent(info);
    }));
    let (sender, receiver) = mpsc::channel();
    Ok((
        TerminalKeyboardInput { app_keys: sender },
        AppKeys { receiver },
        guard,
    ))
}

/// `InputDevice` du clavier : lit les événements du terminal sans bloquer.
pub struct TerminalKeyboardInput {
    app_keys: Sender<AppKey>,
}

impl InputDevice for TerminalKeyboardInput {
    fn id(&self) -> &str {
        "clavier du terminal"
    }

    fn capabilities(&self) -> InputCapabilities {
        KEYBOARD_CAPABILITIES
    }

    fn try_read(&mut self) -> Option<TurntableState> {
        while event::poll(Duration::ZERO).unwrap_or(false) {
            let Ok(Event::Key(key)) = event::read() else {
                continue;
            };
            match translate(key) {
                Some(KeyAction::Crossfader(crossfader)) => {
                    return Some(TurntableState {
                        crossfader,
                        timestamp_us: horodatage_us(),
                        ..TurntableState::default()
                    })
                }
                Some(KeyAction::TogglePause) => {
                    let _ = self.app_keys.send(AppKey::TogglePause);
                }
                Some(KeyAction::Quit) => {
                    let _ = self.app_keys.send(AppKey::Quit);
                }
                None => {}
            }
        }
        None
    }
}

/// Touches destinées à l'application (pause, quitter).
pub struct AppKeys {
    receiver: Receiver<AppKey>,
}

impl AppKeys {
    pub fn try_recv(&self) -> Option<AppKey> {
        self.receiver.try_recv().ok()
    }
}

/// Horodatage en µs (ignoré en M2 : le port `IClock` arrive en M3).
fn horodatage_us() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_micros() as i64)
}

#[cfg(test)]
mod tests {
    use crossterm::event::{KeyCode, KeyEvent, KeyEventKind, KeyModifiers};

    use super::*;

    fn appui(code: KeyCode) -> KeyEvent {
        KeyEvent::new(code, KeyModifiers::NONE)
    }

    #[test]
    fn les_fleches_placent_le_crossfader_aux_extremites_ou_au_centre() {
        assert_eq!(
            translate(appui(KeyCode::Left)),
            Some(KeyAction::Crossfader(-1.0))
        );
        assert_eq!(
            translate(appui(KeyCode::Right)),
            Some(KeyAction::Crossfader(1.0))
        );
        assert_eq!(
            translate(appui(KeyCode::Down)),
            Some(KeyAction::Crossfader(0.0))
        );
        assert_eq!(
            translate(appui(KeyCode::Char(' '))),
            Some(KeyAction::Crossfader(0.0))
        );
    }

    #[test]
    fn les_chiffres_placent_le_crossfader_par_pas_de_0_25() {
        let attendus = [-1.0, -0.75, -0.5, -0.25, 0.0, 0.25, 0.5, 0.75, 1.0];
        for (chiffre, attendu) in ('1'..='9').zip(attendus) {
            assert_eq!(
                translate(appui(KeyCode::Char(chiffre))),
                Some(KeyAction::Crossfader(attendu)),
                "touche {chiffre}"
            );
        }
    }

    #[test]
    fn p_bascule_la_pause_et_q_ou_echap_quittent() {
        assert_eq!(
            translate(appui(KeyCode::Char('p'))),
            Some(KeyAction::TogglePause)
        );
        assert_eq!(
            translate(appui(KeyCode::Char('P'))),
            Some(KeyAction::TogglePause)
        );
        assert_eq!(translate(appui(KeyCode::Char('q'))), Some(KeyAction::Quit));
        assert_eq!(translate(appui(KeyCode::Esc)), Some(KeyAction::Quit));
    }

    #[test]
    fn les_autres_touches_le_zero_les_relachements_et_les_repetitions_sont_ignores() {
        assert_eq!(translate(appui(KeyCode::Char('x'))), None);
        assert_eq!(translate(appui(KeyCode::Char('0'))), None);
        assert_eq!(translate(appui(KeyCode::Up)), None);
        for kind in [KeyEventKind::Release, KeyEventKind::Repeat] {
            let mut evenement = appui(KeyCode::Left);
            evenement.kind = kind;
            assert_eq!(translate(evenement), None, "{kind:?}");
        }
    }

    #[test]
    fn le_clavier_annonce_9_positions_sans_platine_ni_dial() {
        assert_eq!(
            KEYBOARD_CAPABILITIES,
            rro_core::InputCapabilities {
                crossfader: rro_core::CrossfaderResolution::Steps(9),
                platter: false,
                effects_dial: false,
            }
        );
    }
}
