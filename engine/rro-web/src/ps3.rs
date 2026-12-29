//! Platine PS3 par WebHID (ADR 0018) : le JS transporte les octets des rapports, le [`Ps3Decoder`]
//! les décode. Même convention que la platine Wii :
//! 1. [`rro_ps3_decoder_new`] avec la calibration ;
//! 2. à chaque `inputreport` : ses `data` (le dongle n'a pas d'identifiant de rapport) dans le tampon
//!    de [`rro_ps3_decoder_report`], puis [`rro_ps3_decoder_push`] ; s'il renvoie 1, le Turntable
//!    State est dans [`rro_ps3_decoder_state`] ;
//! 3. [`rro_ps3_decoder_is_on`] dit si la platine est allumée : éteinte, elle laisse le dongle
//!    envoyer des rapports neutres, qui ne donnent aucun état.
//!
//! Ces handles vivent sur le thread principal, pas dans le worklet : ils peuvent allouer.

use rro_adapters::ps3::{Ps3Calibration, Ps3Decoder, REPORT_LEN};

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
