use super::Provider;
use serde::ser::{Serialize, SerializeStruct, Serializer};

/// What the panel receives when a command fails. Messages are shown to the user.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum AppError {
    #[error("Falta la clave de {0}. Agrégala en Ajustes.")]
    NoKey(Provider),
    #[error(
        "{0} rechazó la clave. Busca una versión nueva de StickyPicky o revisa la tuya en Ajustes."
    )]
    InvalidKey(Provider),
    #[error("{0} recibió demasiadas búsquedas. Espera un momento.")]
    RateLimited(Provider),
    #[error("No hay conexión a internet.")]
    Offline,
    #[error("No se encontró el sticker.")]
    NotFound,
    #[error("No se encuentra la carpeta de stickers. Elige otra en Ajustes.")]
    FolderMissing,
    #[error("El sticker quedó copiado. Pégalo con Ctrl + V.")]
    CopiedOnly,
    #[error("Otra aplicación ya usa ese atajo.")]
    ShortcutTaken,
    #[error("Ese atajo no es válido. Agrega Win, Alt o Shift, como Ctrl + Shift + S.")]
    InvalidShortcut,
    #[error("{0}")]
    Unexpected(&'static str),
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
}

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
            serde_json::to_value(AppError::Unexpected("Algo falló."))?,
            json!({ "code": "unexpected", "message": "Algo falló." })
        );
        Ok(())
    }
}
