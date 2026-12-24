//! The only surface the panel can see.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};

use tauri::{AppHandle, Manager, State};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_dialog::DialogExt;

use crate::domain::{
    AppError, Favorites, ResolvedSticker, Settings, Sticker, StickerPage, StickerSource, UseMode,
};
use crate::platform::focus::{self, FocusTarget};
use crate::platform::{clipboard, hotkey, paste, tray, window};
use crate::providers::klipy::Klipy;
use crate::providers::local::Local;
use crate::storage::favorites::{self, FavoriteList};
use crate::storage::settings::{self, Saved};
use crate::storage::{credentials, JsonStore};

/// State of the running app.
#[derive(Default)]
pub struct AppState {
    pub shortcut_error: Mutex<Option<AppError>>,
    /// The panel must not hide while the folder dialog has the focus.
    pub dialog_open: AtomicBool,
    /// A double click must not paste twice.
    pasting: AtomicBool,
}

/// The stickers and what is remembered about them.
pub struct Library {
    settings: Mutex<JsonStore<Saved>>,
    favorites: Mutex<JsonStore<FavoriteList>>,
    local: Local,
    klipy: Klipy,
}

pub fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Library {
    pub fn open(config: &Path, temp: PathBuf) -> Result<Self, Box<dyn std::error::Error>> {
        Ok(Self {
            settings: Mutex::new(settings::open(config)),
            favorites: Mutex::new(favorites::open(config)),
            local: Local::default(),
            klipy: Klipy::new(temp)?,
        })
    }

    pub fn folder(&self) -> Option<PathBuf> {
        lock(&self.settings)
            .get()
            .folder
            .as_ref()
            .map(PathBuf::from)
    }

    pub fn shortcut(&self) -> String {
        lock(&self.settings)
            .get()
            .shortcut
            .clone()
            .unwrap_or_else(|| hotkey::DEFAULT.into())
    }

    fn save_settings(&self, change: impl FnOnce(&mut Saved)) -> Result<(), AppError> {
        lock(&self.settings)
            .update(change)
            .map_err(|error| unexpected("No se pudieron guardar los ajustes.", error))
    }

    fn favorites(&self) -> FavoriteList {
        lock(&self.favorites).get().clone()
    }
}

/// Keeps the technical cause in the log and gives the user a readable message.
fn unexpected(message: &'static str, cause: impl std::fmt::Display) -> AppError {
    eprintln!("{message} {cause}");
    AppError::Unexpected(message)
}

/// Runs disk and clipboard work away from the threads that answer the panel.
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, AppError> + Send + 'static,
) -> Result<T, AppError> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| unexpected("Algo salió mal.", error))?
}

fn klipy_key() -> Result<Option<String>, AppError> {
    credentials::read(credentials::KLIPY_KEY)
        .map_err(|error| unexpected("No se pudo leer la clave de KLIPY.", error))
}

async fn resolve_sticker(
    app: &AppHandle,
    source: StickerSource,
    id: String,
) -> Result<ResolvedSticker, AppError> {
    let library = app.state::<Library>();
    match source {
        StickerSource::Klipy => library.klipy.resolve(klipy_key()?.as_deref(), &id).await,
        StickerSource::Local => {
            let app = app.clone();
            blocking(move || {
                let library = app.state::<Library>();
                library.local.resolve(library.folder().as_deref(), &id)
            })
            .await
        }
    }
}

fn copy_to_clipboard(app: &AppHandle, sticker: &ResolvedSticker) -> Result<(), AppError> {
    const FAILED: &str = "No se pudo copiar el sticker.";
    let owner =
        window::handle(app).ok_or_else(|| unexpected(FAILED, "the panel window is gone"))?;
    match sticker {
        ResolvedSticker::AsFile(path) => clipboard::copy_file(owner, path),
        ResolvedSticker::AsImage(bytes) => {
            let image =
                image::load_from_memory(bytes).map_err(|error| unexpected(FAILED, error))?;
            clipboard::copy_image(owner, &image.into_rgba8())
        }
    }
    .map_err(|error| unexpected(FAILED, error))
}

/// Copy, hide, give the focus back, check it and only then paste. Blocks.
fn deliver(app: &AppHandle, sticker: &ResolvedSticker, mode: UseMode) -> Result<(), AppError> {
    // Dismissed while the sticker was downloading: leave the user alone.
    if !window::panel(app).is_some_and(|panel| panel.is_visible().unwrap_or(false)) {
        return Ok(());
    }
    copy_to_clipboard(app, sticker)?;
    if mode == UseMode::Copy {
        window::hide(app);
        return Ok(());
    }
    let Some(target) = app
        .state::<FocusTarget>()
        .get()
        .filter(|&target| focus::accepts_input(target))
    else {
        return Err(AppError::CopiedOnly);
    };
    window::hide(app);
    if focus::restore(target) && paste::send_paste() {
        return Ok(());
    }
    window::reveal(app);
    Err(AppError::CopiedOnly)
}

/// Clears the flag however `use_sticker` ends.
struct Busy<'a>(&'a AtomicBool);

impl Drop for Busy<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

#[tauri::command]
pub async fn use_sticker(
    app: AppHandle,
    state: State<'_, AppState>,
    source: StickerSource,
    id: String,
    mode: UseMode,
) -> Result<(), AppError> {
    if state.pasting.swap(true, Ordering::SeqCst) {
        return Ok(());
    }
    let _busy = Busy(&state.pasting);
    let sticker = resolve_sticker(&app, source, id).await?;
    blocking(move || deliver(&app, &sticker, mode)).await
}

#[tauri::command]
pub async fn list_local(app: AppHandle, query: String) -> Result<Vec<Sticker>, AppError> {
    blocking(move || {
        let library = app.state::<Library>();
        let mut stickers = library.local.list(library.folder().as_deref(), &query)?;
        library.favorites().mark(&mut stickers);
        Ok(stickers)
    })
    .await
}

#[tauri::command]
pub async fn search_klipy(
    library: State<'_, Library>,
    query: String,
    page: u32,
) -> Result<StickerPage, AppError> {
    let key = klipy_key()?.ok_or(AppError::NoKey)?;
    let mut result = library.klipy.search(&key, &query, page).await?;
    library.favorites().mark(&mut result.items);
    Ok(result)
}

#[tauri::command]
pub async fn list_favorites(app: AppHandle) -> Result<Favorites, AppError> {
    let handle = app.clone();
    let mut local = blocking(move || {
        let library = handle.state::<Library>();
        let Some(folder) = library.folder() else {
            return Ok(Vec::new());
        };
        let ids = library.favorites().ids(StickerSource::Local);
        // Files that are gone are not shown, but stay marked in case they come back.
        Ok(ids
            .iter()
            .filter_map(|id| library.local.sticker(&folder, id))
            .collect())
    })
    .await?;
    let library = app.state::<Library>();
    let favorites = library.favorites();
    let slugs = favorites.ids(StickerSource::Klipy);
    let (mut klipy, klipy_error) = if slugs.is_empty() {
        (Vec::new(), None)
    } else {
        match klipy_key() {
            Ok(key) => library.klipy.favorites(key.as_deref(), &slugs).await,
            Err(error) => (Vec::new(), Some(error)),
        }
    };
    favorites.mark(&mut local);
    favorites.mark(&mut klipy);
    Ok(Favorites {
        local,
        klipy,
        klipy_error,
    })
}

#[tauri::command]
pub fn set_favorite(
    library: State<'_, Library>,
    source: StickerSource,
    id: String,
    favorite: bool,
) -> Result<(), AppError> {
    lock(&library.favorites)
        .update(|list| list.set(source, &id, favorite))
        .map_err(|error| unexpected("No se pudo guardar el favorito.", error))
}

fn autostart_enabled(app: &AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or_else(|error| {
        eprintln!("could not read the autostart entry: {error}");
        false
    })
}

#[tauri::command]
pub fn get_settings(app: AppHandle) -> Settings {
    let library = app.state::<Library>();
    let folder = lock(&library.settings).get().folder.clone();
    Settings {
        shortcut: library.shortcut(),
        shortcut_error: lock(&app.state::<AppState>().shortcut_error).clone(),
        folder,
        autostart: autostart_enabled(&app),
        has_klipy_key: klipy_key().is_ok_and(|key| key.is_some()),
    }
}

#[tauri::command]
pub fn set_shortcut(app: AppHandle, shortcut: String) -> Result<Settings, AppError> {
    let library = app.state::<Library>();
    let previous = library.shortcut();
    // No lock is held here: registering round trips to the main thread.
    hotkey::replace(&app, &previous, &shortcut)?;
    if let Err(error) = library.save_settings(|saved| saved.shortcut = Some(shortcut.clone())) {
        // What is active must match what is saved.
        if let Err(undo) = hotkey::replace(&app, &shortcut, &previous) {
            eprintln!("could not restore the previous shortcut: {undo}");
        }
        return Err(error);
    }
    *lock(&app.state::<AppState>().shortcut_error) = None;
    Ok(get_settings(app.clone()))
}

/// Lets the panel load the pictures of the folder, and nothing else.
pub fn allow_folder(app: &AppHandle, folder: &Path) {
    if let Err(error) = app.asset_protocol_scope().allow_directory(folder, true) {
        eprintln!("could not open the folder to the panel: {error}");
    }
}

/// Async so that the blocking dialog runs off the main thread.
#[tauri::command]
pub async fn choose_folder(app: AppHandle) -> Result<Settings, AppError> {
    let mut dialog = app.dialog().file().set_title("Carpeta de stickers");
    let panel = window::panel(&app);
    if let Some(panel) = &panel {
        dialog = dialog.set_parent(panel);
    }
    let state = app.state::<AppState>();
    state.dialog_open.store(true, Ordering::SeqCst);
    let picked = dialog.blocking_pick_folder();
    state.dialog_open.store(false, Ordering::SeqCst);
    if let Some(panel) = &panel {
        let _ = panel.set_focus();
    }
    if let Some(folder) = picked {
        let folder = folder
            .into_path()
            .map_err(|error| unexpected("No se pudo abrir la carpeta.", error))?;
        let text = folder.to_string_lossy().into_owned();
        app.state::<Library>()
            .save_settings(|saved| saved.folder = Some(text))?;
        allow_folder(&app, &folder);
    }
    Ok(get_settings(app.clone()))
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
pub fn set_autostart(app: AppHandle, enabled: bool) -> Result<Settings, AppError> {
    apply_autostart(&app, enabled)?;
    Ok(get_settings(app))
}

#[tauri::command]
pub fn set_klipy_key(app: AppHandle, key: String) -> Result<Settings, AppError> {
    credentials::save(credentials::KLIPY_KEY, &key)
        .map_err(|error| unexpected("No se pudo guardar la clave de KLIPY.", error))?;
    app.state::<Library>().klipy.forget();
    Ok(get_settings(app.clone()))
}

#[tauri::command]
pub fn hide_panel(app: AppHandle) {
    window::hide(&app);
}
