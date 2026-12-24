use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use super::AppError;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum StickerSource {
    Local,
    /// A KLIPY sticker.
    Klipy,
    KlipyGif,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum UseMode {
    Paste,
    Copy,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sticker {
    pub source: StickerSource,
    pub id: String,
    pub title: String,
    /// Absolute path for local stickers, https URL for KLIPY ones.
    pub preview: String,
    pub favorite: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StickerPage {
    pub items: Vec<Sticker>,
    pub has_next: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Favorites {
    pub local: Vec<Sticker>,
    pub klipy: Vec<Sticker>,
    pub klipy_gifs: Vec<Sticker>,
    /// Set when those favorites could not be loaded; the others are still returned.
    pub klipy_error: Option<AppError>,
    pub klipy_gifs_error: Option<AppError>,
}

/// A sticker ready for the clipboard. A bitmap cannot hold frames, so animated ones travel as files.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ResolvedSticker {
    AsFile(PathBuf),
    /// Encoded bytes of a single picture.
    AsImage(Vec<u8>),
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn serializes_like_the_panel_model() -> serde_json::Result<()> {
        let page = StickerPage {
            items: vec![Sticker {
                source: StickerSource::Klipy,
                id: "1".into(),
                title: "Hi".into(),
                preview: "https://static.klipy.com/a.webp".into(),
                favorite: false,
            }],
            has_next: true,
        };
        assert_eq!(
            serde_json::to_value(page)?,
            json!({
                "items": [{
                    "source": "klipy",
                    "id": "1",
                    "title": "Hi",
                    "preview": "https://static.klipy.com/a.webp",
                    "favorite": false
                }],
                "hasNext": true
            })
        );
        assert_eq!(
            serde_json::to_value(Favorites::default())?,
            json!({ "local": [], "klipy": [], "klipyGifs": [], "klipyError": null, "klipyGifsError": null })
        );
        Ok(())
    }

    #[test]
    fn reads_command_arguments() -> serde_json::Result<()> {
        assert_eq!(
            serde_json::from_value::<StickerSource>(json!("local"))?,
            StickerSource::Local
        );
        assert_eq!(
            serde_json::from_value::<StickerSource>(json!("klipyGif"))?,
            StickerSource::KlipyGif
        );
        assert_eq!(
            serde_json::from_value::<UseMode>(json!("paste"))?,
            UseMode::Paste
        );
        assert_eq!(
            serde_json::from_value::<UseMode>(json!("copy"))?,
            UseMode::Copy
        );
        Ok(())
    }
}
