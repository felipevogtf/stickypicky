use std::path::Path;

use serde::{Deserialize, Serialize};

use super::JsonStore;
use crate::domain::Provider;

/// Only what the app owns; autostart lives in Windows and the keys in the Credential Manager.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Saved {
    /// `None` means the default shortcut.
    pub shortcut: Option<String>,
    pub folder: Option<String>,
    pub provider: Provider,
}

pub fn open(dir: &Path) -> JsonStore<Saved> {
    JsonStore::open(dir.join("settings.json"))
}
