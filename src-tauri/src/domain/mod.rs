//! Types and errors. No Tauri, Windows, network or disk access.

mod error;
mod language;
mod settings;
mod sticker;

pub use error::AppError;
pub use language::{Language, Text};
pub use settings::{provider_in_use, Settings};
pub use sticker::{
    Catalog, Favorites, OnlineFavorites, Provider, ResolvedSticker, Sticker, StickerPage,
    StickerSource, UseMode,
};
