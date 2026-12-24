use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use super::AppError;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum StickerSource {
    Local,
    Klipy,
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
    pub animated: bool,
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
    /// Set when KLIPY favorites could not be loaded; local ones are still returned.
    pub klipy_error: Option<AppError>,
}

/// A sticker that is on disk and ready to be put on the clipboard.
#[derive(Debug, Clone)]
pub struct ResolvedSticker {
    pub path: PathBuf,
    pub animated: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PasteFormat {
    Image,
    File,
}

impl PasteFormat {
    /// A bitmap cannot hold frames, so animated stickers travel as files.
    pub fn for_sticker(animated: bool) -> Self {
        if animated {
            Self::File
        } else {
            Self::Image
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn animated_goes_as_file_and_still_as_image() {
        assert_eq!(PasteFormat::for_sticker(true), PasteFormat::File);
        assert_eq!(PasteFormat::for_sticker(false), PasteFormat::Image);
    }

    #[test]
    fn serializes_like_the_panel_model() -> serde_json::Result<()> {
        let page = StickerPage {
            items: vec![Sticker {
                source: StickerSource::Klipy,
                id: "1".into(),
                title: "Hi".into(),
                preview: "https://static.klipy.com/a.webp".into(),
                animated: true,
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
                    "animated": true,
                    "favorite": false
                }],
                "hasNext": true
            })
        );
        assert_eq!(
            serde_json::to_value(Favorites::default())?,
            json!({ "local": [], "klipy": [], "klipyError": null })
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
