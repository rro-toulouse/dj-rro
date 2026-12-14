//! Captures de la platine : une ligne JSON par rapport, `{"t_us": …, "ext": "00 00 1E 00 36 BC"}`.
//! Elles servent d'oracle aux tests de décodage (`engine/tests/hardware/wii/`).

use serde::Deserialize;

/// Un rapport capturé : horodatage monotone en µs et les 6 octets d'extension.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CaptureRecord {
    pub t_us: u64,
    pub ext: [u8; 6],
}

impl CaptureRecord {
    /// Ligne JSON, octets en hexadécimal séparés par des espaces pour rester lisibles.
    pub fn to_line(&self) -> String {
        let ext = self
            .ext
            .iter()
            .map(|b| format!("{b:02X}"))
            .collect::<Vec<_>>()
            .join(" ");
        format!(r#"{{"t_us":{},"ext":"{ext}"}}"#, self.t_us)
    }
}

#[derive(Deserialize)]
struct Ligne {
    t_us: u64,
    ext: String,
}

/// Relit une capture ; les lignes vides sont ignorées, une ligne malformée est refusée avec son
/// numéro.
pub fn parse_capture(texte: &str) -> Result<Vec<CaptureRecord>, String> {
    let mut records = Vec::new();
    for (index, ligne) in texte.lines().enumerate() {
        if ligne.trim().is_empty() {
            continue;
        }
        let numero = index + 1;
        let erreur = |detail: String| format!("capture, ligne {numero} : {detail}");
        let lu: Ligne = serde_json::from_str(ligne).map_err(|e| erreur(e.to_string()))?;
        let octets = lu
            .ext
            .split_whitespace()
            .map(|h| u8::from_str_radix(h, 16))
            .collect::<Result<Vec<u8>, _>>()
            .map_err(|e| erreur(format!("octet invalide dans « {} » ({e})", lu.ext)))?;
        let ext: [u8; 6] = octets
            .try_into()
            .map_err(|v: Vec<u8>| erreur(format!("{} octets au lieu de 6", v.len())))?;
        records.push(CaptureRecord { t_us: lu.t_us, ext });
    }
    Ok(records)
}
