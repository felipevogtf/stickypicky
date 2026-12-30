use std::borrow::Cow;
use std::fmt;

use super::{Language, Provider, Text};
use serde::ser::{Serialize, SerializeStruct, Serializer};

/// What the panel receives when a command fails. Messages are shown to the user.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AppError {
    NoKey(Provider),
    InvalidKey(Provider),
    RateLimited(Provider),
    Offline,
    NotFound,
    FolderMissing,
    CopiedOnly,
    ShortcutTaken,
    InvalidShortcut,
    Unexpected(Text),
}

impl AppError {
    fn code(&self) -> &'static str {
        match self {
            Self::NoKey(_) => "noKey",
            Self::InvalidKey(_) => "invalidKey",
            Self::RateLimited(_) => "rateLimited",
            Self::Offline => "offline",
            Self::NotFound => "notFound",
            Self::FolderMissing => "folderMissing",
            Self::CopiedOnly => "copiedOnly",
            Self::ShortcutTaken => "shortcutTaken",
            Self::InvalidShortcut => "invalidShortcut",
            Self::Unexpected(_) => "unexpected",
        }
    }

    fn message(&self, language: Language) -> Cow<'static, str> {
        let text = match self {
            Self::NoKey(provider) => {
                return match language {
                    Language::Es => format!("Falta la clave de {provider}. Agrégala en Ajustes."),
                    Language::En => format!("The {provider} key is missing. Add it in Settings."),
                }
                .into()
            }
            Self::InvalidKey(provider) => {
                return match language {
                    Language::Es => format!("{provider} rechazó la clave. Busca una versión nueva de StickyPicky o revisa la tuya en Ajustes."),
                    Language::En => format!("{provider} rejected the key. Look for a new version of StickyPicky or check yours in Settings."),
                }
                .into()
            }
            Self::RateLimited(provider) => {
                return match language {
                    Language::Es => format!("{provider} recibió demasiadas búsquedas. Espera un momento."),
                    Language::En => format!("{provider} got too many searches. Wait a moment."),
                }
                .into()
            }
            Self::Offline => Text::new("No hay conexión a internet.", "There is no internet connection."),
            Self::NotFound => Text::new("No se encontró el sticker.", "The sticker was not found."),
            Self::FolderMissing => Text::new(
                "No se encuentra la carpeta de stickers. Elige otra en Ajustes.",
                "The sticker folder was not found. Choose another in Settings.",
            ),
            Self::CopiedOnly => Text::new(
                "El sticker quedó copiado. Pégalo con Ctrl + V.",
                "The sticker was copied. Paste it with Ctrl + V.",
            ),
            Self::ShortcutTaken => Text::new(
                "Otra aplicación ya usa ese atajo.",
                "Another app already uses that shortcut.",
            ),
            Self::InvalidShortcut => Text::new(
                "Ese atajo no es válido. Agrega Win, Alt o Shift, como Ctrl + Shift + S.",
                "That shortcut is not valid. Add Win, Alt or Shift, like Ctrl + Shift + S.",
            ),
            Self::Unexpected(text) => *text,
        };
        text.in_language(language).into()
    }
}

impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message(Language::current()))
    }
}

impl std::error::Error for AppError {}

impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut state = serializer.serialize_struct("AppError", 2)?;
        state.serialize_field("code", self.code())?;
        state.serialize_field("message", &self.to_string())?;
        state.end()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn serializes_as_code_and_message() -> serde_json::Result<()> {
        assert_eq!(
            serde_json::to_value(AppError::CopiedOnly)?,
            json!({ "code": "copiedOnly", "message": "El sticker quedó copiado. Pégalo con Ctrl + V." })
        );
        assert_eq!(
            serde_json::to_value(AppError::NoKey(Provider::Giphy))?,
            json!({ "code": "noKey", "message": "Falta la clave de GIPHY. Agrégala en Ajustes." })
        );
        assert_eq!(
            serde_json::to_value(AppError::Unexpected(Text::new("Algo falló.", "It failed.")))?,
            json!({ "code": "unexpected", "message": "Algo falló." })
        );
        Ok(())
    }

    #[test]
    fn speaks_both_languages() {
        for (error, es, en) in [
            (
                AppError::RateLimited(Provider::Klipy),
                "KLIPY recibió demasiadas búsquedas. Espera un momento.",
                "KLIPY got too many searches. Wait a moment.",
            ),
            (
                AppError::Unexpected(Text::new("Algo falló.", "It failed.")),
                "Algo falló.",
                "It failed.",
            ),
        ] {
            assert_eq!(error.message(Language::Es), es);
            assert_eq!(error.message(Language::En), en);
        }
    }
}
