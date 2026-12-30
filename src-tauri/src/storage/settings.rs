use std::path::Path;

use serde::{Deserialize, Serialize};

use super::JsonStore;
use crate::domain::{Language, Provider};

/// Only what the app owns; autostart lives in Windows and the keys in the Credential Manager.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Saved {
    /// `None` means the default shortcut.
    pub shortcut: Option<String>,
    pub folder: Option<String>,
    pub provider: Provider,
    /// `None` follows Windows.
    pub language: Option<Language>,
}

pub fn open(dir: &Path) -> JsonStore<Saved> {
    JsonStore::open(dir.join("settings.json"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_from_before_the_languages_keeps_its_choices() -> serde_json::Result<()> {
        let saved: Saved =
            serde_json::from_str(r#"{"shortcut":null,"folder":"C:\\s","provider":"giphy"}"#)?;
        assert_eq!(saved.folder.as_deref(), Some("C:\\s"));
        assert_eq!(saved.provider, Provider::Giphy);
        assert_eq!(saved.language, None);
        Ok(())
    }
}
