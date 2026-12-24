//! The only surface the panel can see.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};

use tauri::{AppHandle, Manager, State};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_dialog::DialogExt;

use crate::domain::{
    AppError, Favorites, PasteFormat, ResolvedSticker, Settings, Sticker, StickerPage,
    StickerSource, UseMode,
};
use crate::platform::focus::{self, FocusTarget};
use crate::platform::{clipboard, hotkey, paste, tray, window};

pub struct Preferences {
    pub shortcut: String,
    pub shortcut_error: Option<AppError>,
    pub folder: Option<String>,
}

pub struct AppState {
    preferences: Mutex<Preferences>,
    /// The panel must not hide while the folder dialog has the focus.
    pub dialog_open: AtomicBool,
    /// A double click must not paste twice.
    pasting: Mutex<()>,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            preferences: Mutex::new(Preferences {
                shortcut: hotkey::DEFAULT.into(),
                shortcut_error: None,
                folder: None,
            }),
            dialog_open: AtomicBool::new(false),
            pasting: Mutex::new(()),
        }
    }
}

impl AppState {
    pub fn preferences(&self) -> MutexGuard<'_, Preferences> {
        self.preferences
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }
}

/// Keeps the technical cause in the log and gives the user a readable message.
fn unexpected(message: &'static str, cause: impl std::fmt::Display) -> AppError {
    eprintln!("{message} {cause}");
    AppError::Unexpected(message)
}

fn resolve_sticker(_source: StickerSource, _id: &str) -> Result<ResolvedSticker, AppError> {
    Err(AppError::NotFound)
}

fn copy_to_clipboard(app: &AppHandle, sticker: &ResolvedSticker) -> Result<(), AppError> {
    const FAILED: &str = "No se pudo copiar el sticker.";
    let owner =
        window::handle(app).ok_or_else(|| unexpected(FAILED, "the panel window is gone"))?;
    match PasteFormat::for_sticker(sticker.animated) {
        PasteFormat::File => clipboard::copy_file(owner, &sticker.path),
        PasteFormat::Image => {
            let image = image::ImageReader::open(&sticker.path)
                .and_then(|reader| reader.with_guessed_format())
                .map_err(|error| unexpected(FAILED, error))?
                .decode()
                .map_err(|error| unexpected(FAILED, error))?;
            clipboard::copy_image(owner, &image.into_rgba8())
        }
    }
    .map_err(|error| unexpected(FAILED, error))
}

/// Copy, hide, give the focus back, check it and only then paste. Blocks.
fn deliver(app: &AppHandle, sticker: &ResolvedSticker, mode: UseMode) -> Result<(), AppError> {
    let state = app.state::<AppState>();
    let Ok(_pasting) = state.pasting.try_lock() else {
        return Ok(());
    };
    copy_to_clipboard(app, sticker)?;
    if mode == UseMode::Copy {
        window::hide(app);
        return Ok(());
    }
    let Some(target) = app.state::<FocusTarget>().get() else {
        return Err(AppError::CopiedOnly);
    };
    window::hide(app);
    if focus::restore(target) && paste::send_paste() {
        return Ok(());
    }
    window::reveal(app);
    Err(AppError::CopiedOnly)
}

#[tauri::command]
pub async fn use_sticker(
    app: AppHandle,
    source: StickerSource,
    id: String,
    mode: UseMode,
) -> Result<(), AppError> {
    let sticker = resolve_sticker(source, &id)?;
    tauri::async_runtime::spawn_blocking(move || deliver(&app, &sticker, mode))
        .await
        .map_err(|error| unexpected("No se pudo pegar el sticker.", error))?
}

#[tauri::command]
pub fn list_local(query: String) -> Vec<Sticker> {
    let _ = query;
    Vec::new()
}

#[tauri::command]
pub fn search_klipy(query: String, page: u32) -> StickerPage {
    let _ = (query, page);
    StickerPage::default()
}

#[tauri::command]
pub fn list_favorites() -> Favorites {
    Favorites::default()
}

#[tauri::command]
pub fn set_favorite(source: StickerSource, id: String, favorite: bool) -> Result<(), AppError> {
    let _ = (source, id, favorite);
    Err(AppError::NotFound)
}

fn autostart_enabled(app: &AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or_else(|error| {
        eprintln!("could not read the autostart entry: {error}");
        false
    })
}

#[tauri::command]
pub fn get_settings(app: AppHandle, state: State<'_, AppState>) -> Settings {
    let autostart = autostart_enabled(&app);
    let preferences = state.preferences();
    Settings {
        shortcut: preferences.shortcut.clone(),
        shortcut_error: preferences.shortcut_error.clone(),
        folder: preferences.folder.clone(),
        autostart,
        has_klipy_key: false,
    }
}

#[tauri::command]
pub fn set_shortcut(
    app: AppHandle,
    state: State<'_, AppState>,
    shortcut: String,
) -> Result<Settings, AppError> {
    // Not held while registering: that round trips to the main thread.
    let current = state.preferences().shortcut.clone();
    hotkey::replace(&app, &current, &shortcut)?;
    {
        let mut preferences = state.preferences();
        preferences.shortcut = shortcut;
        preferences.shortcut_error = None;
    }
    Ok(get_settings(app, state))
}

/// Async so that the blocking dialog runs off the main thread.
#[tauri::command]
pub async fn choose_folder(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Settings, AppError> {
    const FAILED: &str = "No se pudo abrir la carpeta.";
    let mut dialog = app.dialog().file().set_title("Carpeta de stickers");
    let panel = window::panel(&app);
    if let Some(panel) = &panel {
        dialog = dialog.set_parent(panel);
    }
    state.dialog_open.store(true, Ordering::SeqCst);
    let picked = dialog.blocking_pick_folder();
    state.dialog_open.store(false, Ordering::SeqCst);
    if let Some(panel) = &panel {
        let _ = panel.set_focus();
    }
    if let Some(folder) = picked {
        let folder = folder
            .into_path()
            .map_err(|error| unexpected(FAILED, error))?;
        state.preferences().folder = Some(folder.to_string_lossy().into_owned());
    }
    Ok(get_settings(app.clone(), state))
}

pub fn apply_autostart(app: &AppHandle, enabled: bool) -> Result<(), AppError> {
    let autolaunch = app.autolaunch();
    let result = if enabled {
        autolaunch.enable()
    } else if autostart_enabled(app) {
        // Disabling a missing entry is an error.
        autolaunch.disable()
    } else {
        Ok(())
    };
    tray::set_autostart_checked(app, autostart_enabled(app));
    result.map_err(|error| unexpected("No se pudo cambiar el inicio con Windows.", error))
}

#[tauri::command]
pub fn set_autostart(
    app: AppHandle,
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<Settings, AppError> {
    apply_autostart(&app, enabled)?;
    Ok(get_settings(app, state))
}

#[tauri::command]
pub fn set_klipy_key(key: String) -> Result<Settings, AppError> {
    let _ = key;
    Err(AppError::Unexpected(
        "Todavía no se puede guardar la clave de KLIPY.",
    ))
}

#[tauri::command]
pub fn hide_panel(app: AppHandle) {
    window::hide(&app);
}
