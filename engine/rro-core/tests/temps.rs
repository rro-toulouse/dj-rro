//! Seam : conversion µs → frames à 48 kHz, utilisée aux frontières (script, FFI).

use rro_core::frames_from_us;

#[test]
fn les_microsecondes_multiples_d_une_frame_se_convertissent_exactement() {
    assert_eq!(frames_from_us(0), 0);
    assert_eq!(frames_from_us(1_000_000), 48_000);
    assert_eq!(frames_from_us(-2_000_000), -96_000);
    assert_eq!(frames_from_us(500_000), 24_000);
}

#[test]
fn les_microsecondes_sont_arrondies_a_la_frame_la_plus_proche() {
    // 1 frame = 20,833 µs.
    assert_eq!(frames_from_us(10), 0); // 0,48 frame
    assert_eq!(frames_from_us(11), 1); // 0,528 frame
    assert_eq!(frames_from_us(-10), 0);
    assert_eq!(frames_from_us(-11), -1);
}

#[test]
fn les_frames_se_convertissent_en_microsecondes_arrondies() {
    use rro_core::us_from_frames;
    assert_eq!(us_from_frames(48_000), 1_000_000);
    assert_eq!(us_from_frames(-96_000), -2_000_000);
    // 1 frame = 20,833 µs ; 3 frames = 62,5 µs, demi arrondie loin de zéro.
    assert_eq!(us_from_frames(1), 21);
    assert_eq!(us_from_frames(3), 63);
    assert_eq!(us_from_frames(-1), -21);
}
