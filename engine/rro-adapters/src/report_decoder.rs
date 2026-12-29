use rro_core::TurntableState;

/// Décodeur pur d'un type de platine (ADR 0018) : des rapports bruts entrent, des Turntable States
/// normalisés sortent. Le transport (hidapi ou WebHID) reste dehors, et le temps ne vient que de
/// `t_us` : aucune horloge, donc rien qui panique en wasm32.
pub trait ReportDecoder {
    /// Traite un rapport reçu à `t_us` (µs, monotone) ; `None` s'il ne donne aucun état.
    fn push(&mut self, report: &[u8], t_us: u64) -> Option<TurntableState>;
}
