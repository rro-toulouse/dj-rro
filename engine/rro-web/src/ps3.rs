//! Platine PS3 par WebHID (ADR 0018) : le JS transporte les octets des rapports, le [`Ps3Decoder`]
//! les décode. Même convention que la platine Wii :
//! 1. [`rro_ps3_decoder_new`] avec la calibration ;
//! 2. à chaque `inputreport` : ses `data` (le dongle n'a pas d'identifiant de rapport) dans le tampon
//!    de [`rro_ps3_decoder_report`], puis [`rro_ps3_decoder_push`] ; s'il renvoie 1, le Turntable
//!    State est dans [`rro_ps3_decoder_state`] ;
//! 3. [`rro_ps3_decoder_is_on`] dit si la platine est allumée : éteinte, elle laisse le dongle
//!    envoyer des rapports neutres, qui ne donnent aucun état.
//!
//! La calibration guidée passe par un [`Ps3CalibratorHandle`] : [`rro_ps3_calibrator_start`] à chaque
//! étape, puis ses rapports, comme au décodeur, et ce qu'ils mesurent dans
//! [`rro_ps3_calibrator_measure`]. Le JS en tire la calibration.
//!
//! Ces handles vivent sur le thread principal, pas dans le worklet : ils peuvent allouer.

use rro_adapters::ps3::{Ps3Calibration, Ps3Calibrator, Ps3Decoder, Ps3Measure, REPORT_LEN};

use crate::decoder::{DecoderHandle, TurntableStateMessage};

/// Taille du tampon d'un rapport.
pub const PS3_REPORT_CAPACITY: u32 = REPORT_LEN as u32;
/// Position maximale du Crossfader.
const CROSSFADER_MAX: u32 = 1023;

/// Décodeur de la platine PS3 et son tampon de rapport.
pub type Ps3DecoderHandle = DecoderHandle<Ps3Decoder, REPORT_LEN>;

/// Crée un décodeur. Échelles du plateau en tours/s par unité, positives ; bornes du Crossfader de 0
/// à 1023, la première sous la seconde ; zone morte de 0 à 255. Sinon, pointeur nul.
#[no_mangle]
pub extern "C" fn rro_ps3_decoder_new(
    turns_per_unit_clockwise: f32,
    turns_per_unit_anticlockwise: f32,
    crossfader_min: u32,
    crossfader_max: u32,
    dead_zone: u32,
) -> *mut Ps3DecoderHandle {
    let scale = |s: f32| s.is_finite() && s > 0.0;
    let valid = scale(turns_per_unit_clockwise)
        && scale(turns_per_unit_anticlockwise)
        && crossfader_min < crossfader_max
        && crossfader_max <= CROSSFADER_MAX
        && dead_zone <= u32::from(u8::MAX);
    if !valid {
        return std::ptr::null_mut();
    }
    DecoderHandle::into_raw(Ps3Decoder::new(Ps3Calibration {
        turns_per_unit_clockwise,
        turns_per_unit_anticlockwise,
        crossfader_min: crossfader_min as u16,
        crossfader_max: crossfader_max as u16,
        dead_zone: dead_zone as u8,
    }))
}

/// Libère un décodeur créé par [`rro_ps3_decoder_new`].
///
/// # Safety
/// `decoder` vient de [`rro_ps3_decoder_new`] et n'est plus utilisé ensuite.
#[no_mangle]
pub unsafe extern "C" fn rro_ps3_decoder_free(decoder: *mut Ps3DecoderHandle) {
    if !decoder.is_null() {
        drop(unsafe { Box::from_raw(decoder) });
    }
}

/// Tampon de [`PS3_REPORT_CAPACITY`] octets où écrire les données du prochain rapport.
///
/// # Safety
/// `decoder` vient de [`rro_ps3_decoder_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_ps3_decoder_report(decoder: *mut Ps3DecoderHandle) -> *mut u8 {
    unsafe { &mut *decoder }.report.as_mut_ptr()
}

/// Décode les `len` premiers octets du tampon, reçus à `t_us` (µs, monotone). Renvoie 1 si un
/// nouveau Turntable State est dans [`rro_ps3_decoder_state`], 0 sinon (platine éteinte, ou rapport
/// d'une autre taille).
///
/// # Safety
/// `decoder` vient de [`rro_ps3_decoder_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_ps3_decoder_push(
    decoder: *mut Ps3DecoderHandle,
    len: u32,
    t_us: f64,
) -> u32 {
    unsafe { &mut *decoder }.push(len, t_us)
}

/// Dernier Turntable State décodé.
///
/// # Safety
/// `decoder` vient de [`rro_ps3_decoder_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_ps3_decoder_state(
    decoder: *const Ps3DecoderHandle,
) -> *const TurntableStateMessage {
    &unsafe { &*decoder }.state
}

/// 1 si la platine est allumée d'après les derniers rapports, 0 sinon.
///
/// # Safety
/// `decoder` vient de [`rro_ps3_decoder_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_ps3_decoder_is_on(decoder: *const Ps3DecoderHandle) -> u32 {
    unsafe { &*decoder }.decoder.is_on().into()
}

/// Calibreur de la platine PS3, son tampon de rapport et sa dernière mesure.
pub struct Ps3CalibratorHandle {
    calibrator: Ps3Calibrator,
    report: [u8; REPORT_LEN],
    measure: Ps3Measure,
}

/// Crée un calibreur vide.
#[no_mangle]
pub extern "C" fn rro_ps3_calibrator_new() -> *mut Ps3CalibratorHandle {
    Box::into_raw(Box::new(Ps3CalibratorHandle {
        calibrator: Ps3Calibrator::default(),
        report: [0; REPORT_LEN],
        measure: Ps3Measure::default(),
    }))
}

/// Libère un calibreur créé par [`rro_ps3_calibrator_new`].
///
/// # Safety
/// `calibrator` vient de [`rro_ps3_calibrator_new`] et n'est plus utilisé ensuite.
#[no_mangle]
pub unsafe extern "C" fn rro_ps3_calibrator_free(calibrator: *mut Ps3CalibratorHandle) {
    if !calibrator.is_null() {
        drop(unsafe { Box::from_raw(calibrator) });
    }
}

/// Commence une étape, avec la zone morte du plateau déjà mesurée (0 avant).
///
/// # Safety
/// `calibrator` vient de [`rro_ps3_calibrator_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_ps3_calibrator_start(
    calibrator: *mut Ps3CalibratorHandle,
    dead_zone: u32,
) {
    let handle = unsafe { &mut *calibrator };
    handle
        .calibrator
        .start(dead_zone.min(u32::from(u8::MAX)) as u8);
}

/// Tampon de [`PS3_REPORT_CAPACITY`] octets où écrire les données du prochain rapport.
///
/// # Safety
/// `calibrator` vient de [`rro_ps3_calibrator_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_ps3_calibrator_report(
    calibrator: *mut Ps3CalibratorHandle,
) -> *mut u8 {
    unsafe { &mut *calibrator }.report.as_mut_ptr()
}

/// Mesure le rapport du tampon, reçu à `t_us` (µs, monotone).
///
/// # Safety
/// `calibrator` vient de [`rro_ps3_calibrator_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_ps3_calibrator_push(calibrator: *mut Ps3CalibratorHandle, t_us: f64) {
    let handle = unsafe { &mut *calibrator };
    handle.calibrator.push(&handle.report, t_us.max(0.0) as u64);
}

/// Ce que l'étape a mesuré jusqu'ici.
///
/// # Safety
/// `calibrator` vient de [`rro_ps3_calibrator_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_ps3_calibrator_measure(
    calibrator: *mut Ps3CalibratorHandle,
) -> *const Ps3Measure {
    let handle = unsafe { &mut *calibrator };
    handle.measure = handle.calibrator.measure();
    &handle.measure
}
