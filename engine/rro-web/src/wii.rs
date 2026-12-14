//! Platine Wii par WebHID (PRD M15, #321) : le JS transporte les octets des rapports, le
//! décodage reste en Rust, dans le même [`WiiDecoder`] que le transport natif.
//!
//! Le JS ne voit que des nombres et des pointeurs dans la mémoire linéaire :
//! 1. [`rro_wii_decoder_new`] avec la calibration (côté, bornes du Crossfader, tours par tick) ;
//! 2. à chaque `inputreport` : l'identifiant du rapport puis ses `data` dans le tampon de
//!    [`rro_wii_decoder_report`], puis [`rro_wii_decoder_push`] ; s'il renvoie 1, le Turntable
//!    State est dans [`rro_wii_decoder_state`].
//!
//! La calibration (#325) passe par un [`WiiCalibrator`] : il garde les rapports d'une étape et en
//! tire le côté monté, les bornes du Crossfader et les tours par tick, comme `rro-cli
//! wii-calibrate`.
//!
//! Ces handles vivent sur le thread principal, pas dans le worklet : ils peuvent allouer.

use rro_adapters::wii::WiiDecoder;
use rro_adapters::wii::{calibration, decode, extension, RawTurntable, Side, WiiCalibration};
use rro_core::TurntableState;

/// Taille du tampon d'un rapport : l'identifiant, puis les données (22 octets au plus en mode
/// 0x32 et pour les rapports d'état).
pub const WII_REPORT_CAPACITY: u32 = 32;
/// Côté de montage de la platine.
pub const WII_SIDE_LEFT: u32 = 0;
pub const WII_SIDE_RIGHT: u32 = 1;

fn side(code: u32) -> Option<Side> {
    match code {
        WII_SIDE_LEFT => Some(Side::Left),
        WII_SIDE_RIGHT => Some(Side::Right),
        _ => None,
    }
}

fn side_code(side: Side) -> u32 {
    match side {
        Side::Left => WII_SIDE_LEFT,
        Side::Right => WII_SIDE_RIGHT,
    }
}

/// Turntable State publié par le décodeur : 24 octets, sans entier 64 bits (un `BigInt` en JS
/// allouerait).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct WiiStateMessage {
    /// Platter Speed, en tours/s, + = sens horaire.
    pub platter_speed: f32,
    /// Boutons appuyés (`buttons::*`).
    pub buttons: u32,
    /// Crossfader, [−1 ; +1].
    pub crossfader: f32,
    /// Dial d'effets filtré, [0 ; 1[.
    pub effects_dial: f32,
    /// Horodatage du rapport, en µs (celui passé à [`rro_wii_decoder_push`]).
    pub timestamp_us: f64,
}

impl From<&TurntableState> for WiiStateMessage {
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

/// Le rapport que le JS vient d'écrire, s'il tient dans le tampon.
fn written(report: &[u8; WII_REPORT_CAPACITY as usize], len: u32) -> Option<&[u8]> {
    report.get(..len as usize)
}

/// Décodeur de la platine Wii et son tampon de rapport.
pub struct WiiDecoderHandle {
    decoder: WiiDecoder,
    report: [u8; WII_REPORT_CAPACITY as usize],
    state: WiiStateMessage,
}

/// Crée un décodeur. `side` : [`WII_SIDE_LEFT`] ou [`WII_SIDE_RIGHT`], sinon pointeur nul.
/// Bornes du Crossfader de 0 à 15.
#[no_mangle]
pub extern "C" fn rro_wii_decoder_new(
    side_code: u32,
    crossfader_min: u32,
    crossfader_max: u32,
    turns_per_tick: f32,
) -> *mut WiiDecoderHandle {
    let Some(side) = side(side_code) else {
        return std::ptr::null_mut();
    };
    let calibration = WiiCalibration {
        side,
        crossfader_min: crossfader_min.min(15) as u8,
        crossfader_max: crossfader_max.min(15) as u8,
        turns_per_tick,
        report_rate_hz: None,
    };
    Box::into_raw(Box::new(WiiDecoderHandle {
        decoder: WiiDecoder::new(calibration),
        report: [0; WII_REPORT_CAPACITY as usize],
        state: WiiStateMessage::default(),
    }))
}

/// Libère un décodeur créé par [`rro_wii_decoder_new`].
///
/// # Safety
/// `decoder` vient de [`rro_wii_decoder_new`] et n'est plus utilisé ensuite.
#[no_mangle]
pub unsafe extern "C" fn rro_wii_decoder_free(decoder: *mut WiiDecoderHandle) {
    if !decoder.is_null() {
        drop(unsafe { Box::from_raw(decoder) });
    }
}

/// Tampon de [`WII_REPORT_CAPACITY`] octets où écrire le prochain rapport : son identifiant,
/// puis ses données.
///
/// # Safety
/// `decoder` vient de [`rro_wii_decoder_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_wii_decoder_report(decoder: *mut WiiDecoderHandle) -> *mut u8 {
    unsafe { &mut *decoder }.report.as_mut_ptr()
}

/// Décode les `len` premiers octets du tampon, reçus à `t_us` (µs, monotone). Renvoie 1 si un
/// nouveau Turntable State est dans [`rro_wii_decoder_state`], 0 sinon (rapport sans extension,
/// rapport d'état 0x20 qui remet le décodeur à zéro, ou longueur hors du tampon).
///
/// # Safety
/// `decoder` vient de [`rro_wii_decoder_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_wii_decoder_push(
    decoder: *mut WiiDecoderHandle,
    len: u32,
    t_us: f64,
) -> u32 {
    let handle = unsafe { &mut *decoder };
    let Some(report) = written(&handle.report, len) else {
        return 0;
    };
    match handle.decoder.push(report, t_us.max(0.0) as u64) {
        Some(state) => {
            handle.state = WiiStateMessage::from(&state);
            1
        }
        None => 0,
    }
}

/// Dernier Turntable State décodé.
///
/// # Safety
/// `decoder` vient de [`rro_wii_decoder_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_wii_decoder_state(
    decoder: *const WiiDecoderHandle,
) -> *const WiiStateMessage {
    &unsafe { &*decoder }.state
}

/// Rapports bruts d'une étape de calibration.
pub struct WiiCalibrator {
    reports: Vec<RawTurntable>,
    report: [u8; WII_REPORT_CAPACITY as usize],
}

/// Crée un calibreur vide.
#[no_mangle]
pub extern "C" fn rro_wii_calibrator_new() -> *mut WiiCalibrator {
    Box::into_raw(Box::new(WiiCalibrator {
        reports: Vec::new(),
        report: [0; WII_REPORT_CAPACITY as usize],
    }))
}

/// Libère un calibreur créé par [`rro_wii_calibrator_new`].
///
/// # Safety
/// `calibrator` vient de [`rro_wii_calibrator_new`] et n'est plus utilisé ensuite.
#[no_mangle]
pub unsafe extern "C" fn rro_wii_calibrator_free(calibrator: *mut WiiCalibrator) {
    if !calibrator.is_null() {
        drop(unsafe { Box::from_raw(calibrator) });
    }
}

/// Tampon du prochain rapport, comme [`rro_wii_decoder_report`].
///
/// # Safety
/// `calibrator` vient de [`rro_wii_calibrator_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_wii_calibrator_report(calibrator: *mut WiiCalibrator) -> *mut u8 {
    unsafe { &mut *calibrator }.report.as_mut_ptr()
}

/// Garde le rapport des `len` premiers octets du tampon s'il porte l'extension (1), sinon 0.
///
/// # Safety
/// `calibrator` vient de [`rro_wii_calibrator_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_wii_calibrator_push(calibrator: *mut WiiCalibrator, len: u32) -> u32 {
    let handle = unsafe { &mut *calibrator };
    match written(&handle.report, len).and_then(extension) {
        Some(ext) => {
            handle.reports.push(decode(ext));
            1
        }
        None => 0,
    }
}

/// Oublie les rapports gardés : une nouvelle étape commence.
///
/// # Safety
/// `calibrator` vient de [`rro_wii_calibrator_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_wii_calibrator_clear(calibrator: *mut WiiCalibrator) {
    unsafe { &mut *calibrator }.reports.clear();
}

fn reports<'a>(calibrator: *const WiiCalibrator) -> &'a [RawTurntable] {
    &unsafe { &*calibrator }.reports
}

/// Côté de la platine qui a tourné ([`WII_SIDE_LEFT`], [`WII_SIDE_RIGHT`]), ou −1 si aucune n'a
/// vraiment bougé.
///
/// # Safety
/// `calibrator` vient de [`rro_wii_calibrator_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_wii_calibrator_side(calibrator: *const WiiCalibrator) -> i32 {
    calibration::detect_side(reports(calibrator)).map_or(-1, |s| side_code(s) as i32)
}

/// Bornes du Crossfader observées, ou `None` s'il n'a pas bougé.
fn crossfader_bounds(calibrator: *const WiiCalibrator) -> Option<(u8, u8)> {
    calibration::crossfader_bounds(reports(calibrator)).filter(|(min, max)| max > min)
}

/// Plus petite position du Crossfader observée, ou −1 s'il n'a pas bougé.
///
/// # Safety
/// `calibrator` vient de [`rro_wii_calibrator_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_wii_calibrator_crossfader_min(
    calibrator: *const WiiCalibrator,
) -> i32 {
    crossfader_bounds(calibrator).map_or(-1, |(min, _)| i32::from(min))
}

/// Plus grande position du Crossfader observée, ou −1 s'il n'a pas bougé.
///
/// # Safety
/// `calibrator` vient de [`rro_wii_calibrator_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_wii_calibrator_crossfader_max(
    calibrator: *const WiiCalibrator,
) -> i32 {
    crossfader_bounds(calibrator).map_or(-1, |(_, max)| i32::from(max))
}

/// Tours par tick de la platine du côté `side_code`, pour `turns` tours faits pendant l'étape.
/// NaN si le côté est inconnu ou si la platine n'a donné aucun tick.
///
/// # Safety
/// `calibrator` vient de [`rro_wii_calibrator_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_wii_calibrator_turns_per_tick(
    calibrator: *const WiiCalibrator,
    side_code: u32,
    turns: f32,
) -> f32 {
    side(side_code)
        .and_then(|s| {
            calibration::turns_per_tick(turns, calibration::platter_ticks(reports(calibrator), s))
        })
        .unwrap_or(f32::NAN)
}
