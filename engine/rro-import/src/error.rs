//! L'erreur d'un Import qui écrit dans un Mix.

use std::fmt;

/// Échec de l'Import : rien n'est écrit à la place de la sortie.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ImportError(pub String);

impl fmt::Display for ImportError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for ImportError {}
