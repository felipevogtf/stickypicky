//! Types and errors. No Tauri, Windows, network or disk access.

mod error;
mod settings;
mod sticker;

pub use error::AppError;
pub use settings::Settings;
pub use sticker::{Favorites, ResolvedSticker, Sticker, StickerPage, StickerSource, UseMode};
