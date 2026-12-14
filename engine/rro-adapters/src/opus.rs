//! En-tête d'un Stem en Opus (PRD M17, ticket 1 ; ADR 0006 amendé), lu sans dépendance :
//! `symphonia` ne lit pas l'Opus. Seules les pages Ogg sont parcourues (RFC 3533) ; l'`OpusHead`
//! (RFC 7845, §5.1) donne les canaux et le pre-skip, la dernière page donne le granule position
//! final. Le PCM n'est pas décodé : c'est le rôle de `decodeAudioData`, qui retire le pre-skip.

use crate::decoder::AudioInfo;

/// Opus décode toujours à 48 kHz, quelle que soit la fréquence de la source.
const OPUS_RATE: u32 = 48_000;
/// Taille de l'en-tête fixe d'une page Ogg, avant sa table des segments.
const ENTETE_PAGE: usize = 27;
/// Drapeau de la première page d'un flux logique.
const BOS: u8 = 0x02;
/// Granule position d'une page où aucun paquet ne finit.
const SANS_GRANULE: i64 = -1;

/// Une page Ogg : ses champs utiles et son contenu.
struct Page<'a> {
    drapeaux: u8,
    granule: i64,
    serial: u32,
    contenu: &'a [u8],
}

/// Lit la page qui commence à `octets[0]` ; renvoie la page et sa taille totale.
fn lire_page(octets: &[u8]) -> Result<(Page<'_>, usize), String> {
    if octets.len() < 4 || &octets[..4] != b"OggS" {
        return Err("pas un flux Ogg (signature OggS absente)".to_owned());
    }
    if octets.len() < ENTETE_PAGE {
        return Err("page Ogg tronquée".to_owned());
    }
    if octets[4] != 0 {
        return Err(format!("version Ogg {} non prise en charge", octets[4]));
    }
    let u32_le =
        |i: usize| u32::from_le_bytes([octets[i], octets[i + 1], octets[i + 2], octets[i + 3]]);
    let granule = i64::from_le_bytes(octets[6..14].try_into().expect("8 octets"));
    let segments = usize::from(octets[26]);
    let table = octets
        .get(ENTETE_PAGE..ENTETE_PAGE + segments)
        .ok_or("page Ogg tronquée")?;
    let debut = ENTETE_PAGE + segments;
    let fin = debut + table.iter().map(|&s| usize::from(s)).sum::<usize>();
    let contenu = octets.get(debut..fin).ok_or("page Ogg tronquée")?;
    Ok((
        Page {
            drapeaux: octets[5],
            granule,
            serial: u32_le(14),
            contenu,
        },
        fin,
    ))
}

/// Canaux et pre-skip d'un paquet `OpusHead`.
fn lire_opus_head(paquet: &[u8]) -> Result<(u16, u64), String> {
    if paquet.len() < 19 || &paquet[..8] != b"OpusHead" {
        return Err("première page sans OpusHead : pas un flux Opus".to_owned());
    }
    // Seule la version majeure 0 est définie (versions 0 à 15).
    if paquet[8] & 0xF0 != 0 {
        return Err(format!(
            "version d'OpusHead {} non prise en charge",
            paquet[8]
        ));
    }
    let pre_skip = u16::from_le_bytes([paquet[10], paquet[11]]);
    Ok((u16::from(paquet[9]), u64::from(pre_skip)))
}

/// Fréquence, canaux et durée d'un flux Ogg/Opus, depuis ses octets bruts. La durée est le
/// granule position de la dernière page moins le pre-skip. Un seul flux logique est accepté.
pub(crate) fn probe_opus(octets: &[u8]) -> Result<AudioInfo, String> {
    let (premiere, mut i) = lire_page(octets)?;
    if premiere.drapeaux & BOS == 0 {
        return Err("la première page Ogg n'ouvre pas de flux".to_owned());
    }
    let (channels, pre_skip) = lire_opus_head(premiere.contenu)?;
    let mut granule = SANS_GRANULE;
    while i < octets.len() {
        let (page, taille) = lire_page(&octets[i..])?;
        if page.serial != premiere.serial {
            return Err("plusieurs flux logiques : un seul flux Opus attendu".to_owned());
        }
        if page.granule != SANS_GRANULE {
            granule = page.granule;
        }
        i += taille;
    }
    let granule = u64::try_from(granule)
        .ok()
        .filter(|&g| g > 0)
        .ok_or("aucun granule position : flux Opus sans audio")?;
    let frames = granule.checked_sub(pre_skip).ok_or_else(|| {
        format!("granule position final {granule} plus petit que le pre-skip {pre_skip}")
    })?;
    Ok(AudioInfo {
        sample_rate: OPUS_RATE,
        channels,
        frames,
    })
}
