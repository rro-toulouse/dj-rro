//! Transport HID de la Wiimote, initialisation de l'extension et lecture continue (PRD M3).
//!
//! Sous Windows, les rapports de sortie passent par `HidDevice::write` (`WriteFile`, canal de
//! données), jamais par `send_output_report` (canal de contrôle, non géré par la RVL-CNT-01-TR).

use std::fmt;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, OnceLock};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use rro_core::{CrossfaderResolution, InputCapabilities, InputDevice, TurntableState};

use super::{extension, WiiCalibration, WiiDecoder};
use crate::ReportDecoder;

/// Identifiant d'extension de la platine Wii (WiiBrew, Dolphin).
const TURNTABLE_ID: [u8; 6] = [0x03, 0x00, 0xA4, 0x20, 0x01, 0x03];
/// Mode de rapport 0x32 (boutons + 8 octets d'extension), en continu (bit 0x04).
const REPORT_MODE: [u8; 3] = [0x12, 0x04, 0x32];
/// Longueur d'un rapport d'écriture de registre (0x16) : en-tête de 6 octets + 16 de données.
const WRITE_REPORT_LEN: usize = 22;
/// Durée d'une lecture du thread : courte, pour vérifier souvent l'arrêt et le délai de déconnexion.
const READ_SLICE: Duration = Duration::from_millis(100);

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum WiiError {
    /// Aucune Wiimote (VID 0x057E, PID 0x0306 ou 0x0330) n'est visible.
    NotFound,
    /// Erreur du périphérique HID (ouverture, lecture ou écriture).
    Io(String),
    /// Pas de réponse à temps pendant l'étape nommée.
    Timeout { step: &'static str },
    /// La Wiimote a répondu par une erreur pendant l'étape nommée.
    Rejected { step: &'static str, code: u8 },
    /// L'extension branchée n'est pas la platine Wii.
    UnknownExtension([u8; 6]),
}

impl fmt::Display for WiiError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            WiiError::NotFound => write!(
                f,
                "aucune Wiimote trouvée : l'appairer (bouton SYNC, voir docs/hardware/) puis appuyer sur un bouton"
            ),
            WiiError::Io(message) => write!(f, "Wiimote : {message}"),
            WiiError::Timeout { step } => write!(f, "Wiimote : pas de réponse ({step})"),
            WiiError::Rejected { step, code } => {
                write!(f, "Wiimote : erreur {code} ({step})")
            }
            WiiError::UnknownExtension(id) => write!(
                f,
                "extension inconnue {} : la platine Wii (03 00 A4 20 01 03) est attendue",
                hex(id)
            ),
        }
    }
}

impl std::error::Error for WiiError {}

fn hex(bytes: &[u8]) -> String {
    bytes
        .iter()
        .map(|b| format!("{b:02X}"))
        .collect::<Vec<_>>()
        .join(" ")
}

/// Délais de la connexion.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WiiOptions {
    /// Sans rapport pendant ce délai, la Wiimote est considérée comme déconnectée.
    pub disconnect_after: Duration,
    /// Attente de chaque réponse pendant l'initialisation.
    pub reply_timeout: Duration,
    /// Fenêtre glissante de la Platter Speed : somme des ticks de cette durée, divisée par elle
    /// (le capteur avance par pas d'environ 4 ticks). `ZERO` : vitesse rapport par rapport.
    /// 80 ms par défaut, retenu à l'écoute (#74).
    pub platter_window: Duration,
}

impl Default for WiiOptions {
    fn default() -> Self {
        Self {
            disconnect_after: Duration::from_millis(500),
            reply_timeout: Duration::from_secs(1),
            platter_window: Duration::from_millis(80),
        }
    }
}

/// Transport HID de la Wiimote, interne à l'adapter : hidapi en vrai, un faux en test.
/// Le premier octet de chaque tampon est l'identifiant du rapport.
pub trait WiiTransport: Send {
    fn write(&mut self, report: &[u8]) -> Result<(), WiiError>;
    /// Lit un rapport ; renvoie 0 si le délai s'écoule sans rapport.
    fn read_timeout(&mut self, buf: &mut [u8], timeout: Duration) -> Result<usize, WiiError>;
}

/// Attend un rapport qui satisfait `wanted`, en ignorant les autres, jusqu'au délai de réponse.
fn wait_for<T: WiiTransport>(
    transport: &mut T,
    options: &WiiOptions,
    step: &'static str,
    wanted: impl Fn(&[u8]) -> bool,
) -> Result<Vec<u8>, WiiError> {
    let deadline = Instant::now() + options.reply_timeout;
    let mut buf = [0u8; 32];
    while Instant::now() < deadline {
        let remaining = deadline.saturating_duration_since(Instant::now());
        let n = transport.read_timeout(&mut buf, remaining.min(Duration::from_millis(20)))?;
        if n > 0 && wanted(&buf[..n]) {
            return Ok(buf[..n].to_vec());
        }
    }
    Err(WiiError::Timeout { step })
}

/// Écrit un octet dans un registre de l'extension (0xA400xx) et attend l'accusé 0x22.
fn write_register<T: WiiTransport>(
    transport: &mut T,
    options: &WiiOptions,
    address_low: u8,
    value: u8,
    step: &'static str,
) -> Result<(), WiiError> {
    let mut report = [0u8; WRITE_REPORT_LEN];
    report[..7].copy_from_slice(&[0x16, 0x04, 0xA4, 0x00, address_low, 0x01, value]);
    transport.write(&report)?;
    // Accusé : 22 BB BB RR EE, RR = rapport accusé (0x16), EE = erreur.
    let ack = wait_for(transport, options, step, |r| {
        r.len() >= 5 && r[0] == 0x22 && r[3] == 0x16
    })?;
    match ack[4] {
        0 => Ok(()),
        code => Err(WiiError::Rejected { step, code }),
    }
}

/// Prouve la connexion, initialise l'extension sans chiffrement, vérifie que c'est la platine,
/// puis choisit le mode de rapport 0x32 en continu.
pub fn initialize<T: WiiTransport>(
    transport: &mut T,
    options: &WiiOptions,
) -> Result<(), WiiError> {
    // Sous Windows 11, l'ouverture peut réussir sans Wiimote : seule une écriture le prouve.
    transport.write(&[0x15, 0x00])?;
    write_register(
        transport,
        options,
        0xF0,
        0x55,
        "écriture de 0x55 en 0xA400F0",
    )?;
    write_register(
        transport,
        options,
        0xFB,
        0x00,
        "écriture de 0x00 en 0xA400FB",
    )?;

    let step = "lecture de l'identifiant en 0xA400FA";
    transport.write(&[0x17, 0x04, 0xA4, 0x00, 0xFA, 0x00, 0x06])?;
    // Réponse : 21 BB BB SE AA AA puis les données ; SE = taille − 1 (haut) et erreur (bas).
    let reply = wait_for(transport, options, step, |r| r.len() >= 12 && r[0] == 0x21)?;
    if reply[3] & 0x0F != 0 {
        return Err(WiiError::Rejected {
            step,
            code: reply[3] & 0x0F,
        });
    }
    let mut id = [0u8; 6];
    id.copy_from_slice(&reply[6..12]);
    if id != TURNTABLE_ID {
        return Err(WiiError::UnknownExtension(id));
    }
    transport.write(&REPORT_MODE)
}

/// Lit un rapport et rend les 6 octets d'extension d'un rapport 0x32 ; un rapport d'état 0x20
/// relance le mode de rapport. `None` : pas de rapport à temps, ou un rapport sans extension.
pub fn next_extension<T: WiiTransport>(
    transport: &mut T,
    timeout: Duration,
) -> Result<Option<[u8; 6]>, WiiError> {
    let mut buf = [0u8; 32];
    let n = transport.read_timeout(&mut buf, timeout)?;
    match buf[0] {
        0x20 if n > 0 => transport.write(&REPORT_MODE).map(|()| None),
        _ => Ok(extension(&buf[..n])),
    }
}

/// Jette les rapports déjà en attente (reçus pendant que l'application attendait autre chose) et
/// renvoie leur nombre. Sans cela, une mesure qui commence reçoit d'un coup des rapports anciens,
/// ce qui fausse la cadence.
pub fn drain_pending<T: WiiTransport>(transport: &mut T) -> Result<usize, WiiError> {
    let mut buf = [0u8; 32];
    let mut count = 0;
    while transport.read_timeout(&mut buf, Duration::ZERO)? > 0 {
        count += 1;
    }
    Ok(count)
}

/// Origine des horodatages monotones (`TurntableState::timestamp_us`).
fn epoch() -> Instant {
    static EPOCH: OnceLock<Instant> = OnceLock::new();
    *EPOCH.get_or_init(Instant::now)
}

/// La platine Wii comme `InputDevice` : un thread lit les rapports, les décode, les
/// normalise et les dépose dans une file que `try_read` vide sans bloquer.
pub struct WiiTurntableInput {
    states: Receiver<TurntableState>,
    connected: Arc<AtomicBool>,
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

impl WiiTurntableInput {
    /// Initialise la Wiimote sur `transport`, puis lance le thread de lecture.
    pub fn open<T: WiiTransport + 'static>(
        mut transport: T,
        calibration: WiiCalibration,
        options: WiiOptions,
    ) -> Result<Self, WiiError> {
        epoch();
        initialize(&mut transport, &options)?;
        let (sender, states) = mpsc::channel();
        let connected = Arc::new(AtomicBool::new(true));
        let stop = Arc::new(AtomicBool::new(false));
        let thread = std::thread::Builder::new()
            .name("rro-wii".into())
            .spawn({
                let connected = Arc::clone(&connected);
                let stop = Arc::clone(&stop);
                move || read_loop(transport, calibration, options, sender, connected, stop)
            })
            .map_err(|e| WiiError::Io(format!("thread de lecture : {e}")))?;
        Ok(Self {
            states,
            connected,
            stop,
            thread: Some(thread),
        })
    }

    pub fn is_connected(&self) -> bool {
        self.connected.load(Ordering::SeqCst)
    }
}

/// Boucle native : lit les rapports et les confie au [`WiiDecoder`], le même que sur le web.
fn read_loop<T: WiiTransport>(
    mut transport: T,
    calibration: WiiCalibration,
    options: WiiOptions,
    states: Sender<TurntableState>,
    connected: Arc<AtomicBool>,
    stop: Arc<AtomicBool>,
) {
    let mut buf = [0u8; 32];
    let mut last_report = Instant::now();
    let mut decoder = WiiDecoder::with_platter_window(calibration, options.platter_window);
    while !stop.load(Ordering::SeqCst) {
        let n = match transport.read_timeout(&mut buf, READ_SLICE.min(options.disconnect_after)) {
            Ok(n) => n,
            Err(_) => break,
        };
        let now = Instant::now();
        if n == 0 {
            if now.duration_since(last_report) > options.disconnect_after {
                break;
            }
            continue;
        }
        last_report = now;
        let t_us = now.duration_since(epoch()).as_micros().max(1) as u64;
        if let Some(state) = decoder.push(&buf[..n], t_us) {
            if states.send(state).is_err() {
                break;
            }
        }
        // Rapport d'état (extension branchée ou débranchée) : sans 0x12, les rapports
        // s'arrêtent. Si la relance échoue, la Wiimote est perdue. Le décodeur, lui, est déjà
        // reparti de zéro.
        if buf[0] == 0x20 && transport.write(&REPORT_MODE).is_err() {
            break;
        }
    }
    connected.store(false, Ordering::SeqCst);
}

impl InputDevice for WiiTurntableInput {
    fn id(&self) -> &str {
        "platine Wii"
    }

    fn capabilities(&self) -> InputCapabilities {
        InputCapabilities {
            crossfader: CrossfaderResolution::Steps(16),
            platter: true,
            effects_dial: true,
        }
    }

    fn try_read(&mut self) -> Option<TurntableState> {
        if !self.is_connected() {
            return None;
        }
        self.states.try_recv().ok()
    }
}

impl Drop for WiiTurntableInput {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

/// Transport réel : la première Wiimote visible par hidapi (VID 0x057E, PID 0x0306 ou 0x0330).
pub struct HidTransport {
    device: hidapi::HidDevice,
}

impl HidTransport {
    pub fn open() -> Result<Self, WiiError> {
        let api = hidapi::HidApi::new().map_err(|e| WiiError::Io(e.to_string()))?;
        let info = api
            .device_list()
            .find(|d| d.vendor_id() == 0x057E && matches!(d.product_id(), 0x0306 | 0x0330))
            .ok_or(WiiError::NotFound)?;
        let device = info
            .open_device(&api)
            .map_err(|e| WiiError::Io(format!("ouverture : {e}")))?;
        Ok(Self { device })
    }
}

impl WiiTransport for HidTransport {
    fn write(&mut self, report: &[u8]) -> Result<(), WiiError> {
        self.device
            .write(report)
            .map(|_| ())
            .map_err(|e| WiiError::Io(format!("écriture : {e}")))
    }

    fn read_timeout(&mut self, buf: &mut [u8], timeout: Duration) -> Result<usize, WiiError> {
        let millis = i32::try_from(timeout.as_millis()).unwrap_or(i32::MAX);
        self.device
            .read_timeout(buf, millis)
            .map_err(|e| WiiError::Io(format!("lecture : {e}")))
    }
}
