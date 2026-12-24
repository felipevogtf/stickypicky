//! The global shortcut.

use tauri::plugin::TauriPlugin;
use tauri::{AppHandle, Wry};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

use crate::domain::AppError;

pub const DEFAULT: &str = "Super+Shift+Period";

/// Only one shortcut is ever registered, so the handler does not check which one fired.
pub fn plugin(on_press: impl Fn(&AppHandle) + Send + Sync + 'static) -> TauriPlugin<Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(move |app, _, event| {
            if event.state == ShortcutState::Pressed {
                on_press(app);
            }
        })
        .build()
}

/// Shift alone would steal ordinary typing from every app, and Ctrl alone its usual shortcuts:
/// Ctrl + V as ours would break pasting everywhere, including the paste we send.
fn parse(text: &str) -> Result<Shortcut, AppError> {
    let shortcut: Shortcut = text.parse().map_err(|_| AppError::InvalidShortcut)?;
    let mods = shortcut.mods;
    if mods.intersects(Modifiers::CONTROL | Modifiers::ALT | Modifiers::SUPER)
        && mods != Modifiers::CONTROL
    {
        Ok(shortcut)
    } else {
        Err(AppError::InvalidShortcut)
    }
}

pub fn register(app: &AppHandle, text: &str) -> Result<(), AppError> {
    let shortcut = parse(text)?;
    let shortcuts = app.global_shortcut();
    if shortcuts.is_registered(shortcut) {
        return Ok(());
    }
    shortcuts.register(shortcut).map_err(|error| {
        eprintln!("could not register {text}: {error}");
        AppError::ShortcutTaken
    })
}

/// The new shortcut is registered first: if that fails, the old one stays.
pub fn replace(app: &AppHandle, old: &str, new: &str) -> Result<(), AppError> {
    register(app, new)?;
    if let Ok(old) = parse(old) {
        if old != parse(new)? && app.global_shortcut().is_registered(old) {
            if let Err(error) = app.global_shortcut().unregister(old) {
                eprintln!("could not release the previous shortcut: {error}");
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_the_default_and_rejects_shortcuts_that_would_steal_typing_or_pasting() {
        for text in [
            DEFAULT,
            "Ctrl+Alt+KeyS",
            "Ctrl+Shift+KeyV",
            "Ctrl+Super+KeyS",
            "Alt+KeyS",
            "Super+Period",
        ] {
            assert!(parse(text).is_ok(), "{text}");
        }
        for text in [
            "A",
            "Shift+A",
            "Ctrl+KeyV",
            "Control+KeyS",
            "CmdOrCtrl+KeyC",
            "Super+Shift",
            "nonsense",
            "",
        ] {
            assert_eq!(parse(text), Err(AppError::InvalidShortcut), "{text}");
        }
    }
}
