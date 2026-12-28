use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use super::AppError;

/// Where stickers can be searched online.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Provider {
    #[default]
    Klipy,
    Giphy,
}

impl std::fmt::Display for Provider {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Self::Klipy => "KLIPY",
            Self::Giphy => "GIPHY",
        })
    }
}

/// What both providers offer, under the same path name.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Catalog {
    Stickers,
    Gifs,
}

impl Catalog {
    pub fn path(self) -> &'static str {
        match self {
            Self::Stickers => "stickers",
            Self::Gifs => "gifs",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum StickerSource {
    Local,
    /// A KLIPY sticker.
    Klipy,
    KlipyGif,
    /// A GIPHY sticker.
    Giphy,
    GiphyGif,
}

impl StickerSource {
    /// In the order favorites are shown.
    pub const ONLINE: [Self; 4] = [Self::Klipy, Self::KlipyGif, Self::Giphy, Self::GiphyGif];

    pub fn of(provider: Provider, catalog: Catalog) -> Self {
        match (provider, catalog) {
            (Provider::Klipy, Catalog::Stickers) => Self::Klipy,
            (Provider::Klipy, Catalog::Gifs) => Self::KlipyGif,
            (Provider::Giphy, Catalog::Stickers) => Self::Giphy,
            (Provider::Giphy, Catalog::Gifs) => Self::GiphyGif,
        }
    }

    pub fn online(self) -> Option<(Provider, Catalog)> {
        match self {
            Self::Local => None,
            Self::Klipy => Some((Provider::Klipy, Catalog::Stickers)),
            Self::KlipyGif => Some((Provider::Klipy, Catalog::Gifs)),
            Self::Giphy => Some((Provider::Giphy, Catalog::Stickers)),
            Self::GiphyGif => Some((Provider::Giphy, Catalog::Gifs)),
        }
    }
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
    /// Absolute path for local stickers, https URL for online ones.
    pub preview: String,
    pub favorite: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StickerPage {
    pub items: Vec<Sticker>,
    pub has_next: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OnlineFavorites {
    pub source: StickerSource,
    pub items: Vec<Sticker>,
    /// Set when some could not be loaded; the others are still returned.
    pub error: Option<AppError>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Favorites {
    pub local: Vec<Sticker>,
    /// Only the sources with favorites.
    pub online: Vec<OnlineFavorites>,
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
            serde_json::to_value(Favorites {
                local: Vec::new(),
                online: vec![OnlineFavorites {
                    source: StickerSource::GiphyGif,
                    items: Vec::new(),
                    error: Some(AppError::Offline),
                }]
            })?,
            json!({
                "local": [],
                "online": [{
                    "source": "giphyGif",
                    "items": [],
                    "error": { "code": "offline", "message": "No hay conexión a internet." }
                }]
            })
        );
        Ok(())
    }

    #[test]
    fn every_online_source_is_one_catalog_of_one_provider() {
        for source in StickerSource::ONLINE {
            let of = source.online().map(|(p, c)| StickerSource::of(p, c));
            assert_eq!(of, Some(source));
        }
        assert_eq!(StickerSource::Local.online(), None);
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
