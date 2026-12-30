use std::sync::atomic::{AtomicBool, Ordering};

use serde::{Deserialize, Serialize};

/// The one in use, for the texts that are born in Rust.
static ENGLISH: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Language {
    Es,
    En,
}

impl Language {
    pub fn current() -> Self {
        if ENGLISH.load(Ordering::Relaxed) {
            Self::En
        } else {
            Self::Es
        }
    }

    pub fn make_current(self) {
        ENGLISH.store(self == Self::En, Ordering::Relaxed);
    }

    pub fn code(self) -> &'static str {
        match self {
            Self::Es => "es",
            Self::En => "en",
        }
    }
}

/// Something the user reads.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Text {
    es: &'static str,
    en: &'static str,
}

impl Text {
    pub const fn new(es: &'static str, en: &'static str) -> Self {
        Self { es, en }
    }

    pub fn in_language(self, language: Language) -> &'static str {
        match language {
            Language::Es => self.es,
            Language::En => self.en,
        }
    }
}
