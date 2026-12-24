//! What the app remembers between runs. No Tauri: folders and names come from the caller.

pub mod credentials;
pub mod favorites;
mod json;
pub mod settings;

pub use json::JsonStore;
