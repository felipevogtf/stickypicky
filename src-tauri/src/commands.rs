//! The only surface the panel can see.

use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};

use image::ImageFormat;
use tauri::ipc::Response;
use tauri::path::BaseDirectory;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

use crate::domain::{
    provider_in_use, AppError, Favorites, Language, OnlineFavorites, Provider, ResolvedSticker,
    Settings, Sticker, StickerPage, StickerSource, Text, UseMode,
};
use crate::platform::focus::{self, FocusTarget};
use crate::platform::{
    accent, autostart, clipboard, cutout, hotkey, language, paste, tray, window,
};
use crate::providers::giphy::Giphy;
use crate::providers::klipy::Klipy;
use crate::providers::{local, still, temp};
use crate::storage::favorites::{self, FavoriteList};
use crate::storage::settings::{self, Saved};
use crate::storage::{credentials, JsonStore};

/// State of the running app.
#[derive(Default)]
pub struct AppState {
    pub shortcut_error: Mutex<Option<AppError>>,
    /// The panel must not hide while the folder dialog has the focus.
    pub dialog_open: AtomicBool,
    /// The panel asks to stay when it loses the focus, while a sticker is being made.
    pub keep_open: AtomicBool,
    /// Number of the latest `use_sticker`: it replaces the ones still waiting.
    requests: AtomicU64,
    /// One delivery at a time: they share the clipboard and the focus.
    pasting: Mutex<()>,
}

/// The stickers and what is remembered about them.
pub struct Library {
    settings: Mutex<JsonStore<Saved>>,
    favorites: Mutex<JsonStore<FavoriteList>>,
    klipy: Klipy,
    giphy: Giphy,
}

pub fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Library {
    /// `temp` belongs to the app: it is emptied here.
    pub fn open(config: &Path, temp: PathBuf) -> Result<Self, Box<dyn std::error::Error>> {
        temp::clear(&temp);
        Ok(Self {
            settings: Mutex::new(settings::open(config)),
            favorites: Mutex::new(favorites::open(config)),
            klipy: Klipy::new(temp.clone())?,
            giphy: Giphy::new(temp)?,
        })
    }

    /// True only the first time the app runs.
    pub fn first_run(&self) -> bool {
        lock(&self.settings).create()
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

    /// The chosen language, or the one of Windows.
    pub fn language(&self) -> Language {
        let chosen = lock(&self.settings).get().language;
        chosen.unwrap_or_else(language::system)
    }

    fn save_settings(&self, change: impl FnOnce(&mut Saved)) -> Result<(), AppError> {
        lock(&self.settings).update(change).map_err(|error| {
            unexpected(
                Text::new(
                    "No se pudieron guardar los ajustes.",
                    "The settings could not be saved.",
                ),
                error,
            )
        })
    }

    fn favorites(&self) -> FavoriteList {
        lock(&self.favorites).get().clone()
    }
}

/// Keeps the technical cause in the log and gives the user a readable message.
fn unexpected(message: Text, cause: impl std::fmt::Display) -> AppError {
    eprintln!("{} {cause}", message.in_language(Language::En));
    AppError::Unexpected(message)
}

/// Runs disk and clipboard work away from the threads that answer the panel.
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, AppError> + Send + 'static,
) -> Result<T, AppError> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| unexpected(Text::new("Algo salió mal.", "Something went wrong."), error))?
}

fn key_name(provider: Provider) -> &'static str {
    match provider {
        Provider::Klipy => credentials::KLIPY_KEY,
        Provider::Giphy => credentials::GIPHY_KEY,
    }
}

/// The published app carries a KLIPY key; a build without it needs the user's own.
const INCLUDED_KLIPY_KEY: Option<&str> = option_env!("STICKYPICKY_KLIPY_KEY");

fn own_key(provider: Provider) -> Result<Option<String>, AppError> {
    credentials::read(key_name(provider)).map_err(|error| {
        unexpected(
            Text::new(
                "No se pudo leer la clave guardada.",
                "The saved key could not be read.",
            ),
            error,
        )
    })
}

/// The user's own key wins over the included one.
fn choose_key(provider: Provider, own: Option<String>, included: Option<&str>) -> Option<String> {
    own.or_else(|| match provider {
        Provider::Klipy => included
            .map(str::trim)
            .filter(|key| !key.is_empty())
            .map(Into::into),
        Provider::Giphy => None,
    })
}

fn key_for(provider: Provider) -> Result<Option<String>, AppError> {
    own_key(provider).map(|own| choose_key(provider, own, INCLUDED_KLIPY_KEY))
}

async fn resolve_sticker(
    app: &AppHandle,
    source: StickerSource,
    id: String,
) -> Result<ResolvedSticker, AppError> {
    let library = app.state::<Library>();
    if let Some((provider, catalog)) = source.online() {
        let key = key_for(provider)?;
        let key = key.as_deref();
        return match provider {
            Provider::Klipy => library.klipy.resolve(key, catalog, &id).await,
            Provider::Giphy => library.giphy.resolve(key, catalog, &id).await,
        };
    }
    let app = app.clone();
    blocking(move || {
        let library = app.state::<Library>();
        local::resolve(library.folder().as_deref(), &id)
    })
    .await
}

fn copy_to_clipboard(app: &AppHandle, sticker: &ResolvedSticker) -> Result<(), AppError> {
    const FAILED: Text = Text::new(
        "No se pudo copiar el sticker.",
        "The sticker could not be copied.",
    );
    let owner =
        window::handle(app).ok_or_else(|| unexpected(FAILED, "the panel window is gone"))?;
    match sticker {
        ResolvedSticker::AsFile(path) => clipboard::copy_file(owner, path),
        ResolvedSticker::AsImage(bytes) => clipboard::copy_image(owner, &still::decode(bytes)?),
    }
    .map_err(|error| unexpected(FAILED, error))
}

/// What a `use_sticker` was asked for: an opening of the panel and a request number.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Ticket {
    opening: u64,
    request: u64,
}

impl Ticket {
    fn latest(app: &AppHandle) -> Self {
        Self {
            opening: app.state::<FocusTarget>().current().number,
            request: app.state::<AppState>().requests.load(Ordering::SeqCst),
        }
    }
}

/// False once the user dismissed the panel, opened it again or picked another sticker:
/// delivering then would paste into an app they did not choose it for.
fn still_wanted(asked: Ticket, latest: Ticket, panel_visible: bool) -> bool {
    panel_visible && asked == latest
}

/// Copy, hide, give the focus back, check it and only then paste. Blocks.
fn deliver(
    app: &AppHandle,
    sticker: Result<ResolvedSticker, AppError>,
    mode: UseMode,
    asked: Ticket,
    target: Option<isize>,
) -> Result<(), AppError> {
    let state = app.state::<AppState>();
    let _one_at_a_time = lock(&state.pasting);
    let wanted = || still_wanted(asked, Ticket::latest(app), window::is_visible(app));
    if !wanted() {
        return Ok(());
    }
    copy_to_clipboard(app, &sticker?)?;
    // `None` when only copying.
    let target = match mode {
        UseMode::Copy => None,
        UseMode::Paste => Some(
            target
                .filter(|&target| focus::accepts_input(target))
                .ok_or(AppError::CopiedOnly)?,
        ),
    };
    // Hiding moves the focus, so the key that picked the sticker has to be up by then.
    let released = paste::wait_for_release();
    if !wanted() {
        return Ok(());
    }
    if !released {
        return target.map_or(Ok(()), |_| Err(AppError::CopiedOnly));
    }
    window::hide(app);
    let Some(target) = target else {
        return Ok(());
    };
    if focus::restore(target) && paste::triggers_released() && paste::send_paste() {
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
    // Taken before any waiting: the opening, and its app, that the sticker was picked in.
    let opening = app.state::<FocusTarget>().current();
    let asked = Ticket {
        opening: opening.number,
        request: app
            .state::<AppState>()
            .requests
            .fetch_add(1, Ordering::SeqCst)
            + 1,
    };
    let sticker = resolve_sticker(&app, source, id).await;
    blocking(move || deliver(&app, sticker, mode, asked, opening.target)).await
}

#[tauri::command]
pub async fn list_local(app: AppHandle, query: String) -> Result<Vec<Sticker>, AppError> {
    blocking(move || {
        let library = app.state::<Library>();
        let mut stickers = local::list(library.folder().as_deref(), &query)?;
        library.favorites().mark(&mut stickers);
        Ok(stickers)
    })
    .await
}

#[tauri::command]
pub async fn save_sticker(app: AppHandle, name: String, png: Vec<u8>) -> Result<Sticker, AppError> {
    blocking(move || {
        let library = app.state::<Library>();
        local::save(library.folder().as_deref(), &name, &png)
    })
    .await
}

/// The picture without its background, as a PNG of the same size.
#[tauri::command]
pub async fn cut_out(app: AppHandle, png: Vec<u8>) -> Result<Response, AppError> {
    const FAILED: Text = Text::new(
        "No se pudo quitar el fondo. Usa Lápiz o Marco.",
        "The background could not be removed. Use Pencil or Frame.",
    );
    blocking(move || {
        let model = app
            .path()
            .resolve("models/u2netp.onnx", BaseDirectory::Resource)
            .map_err(|error| unexpected(FAILED, error))?;
        let mut image = still::decode(&png)?;
        cutout::remove_background(&model, &mut image).map_err(|error| unexpected(FAILED, error))?;
        let mut png = Cursor::new(Vec::new());
        image
            .write_to(&mut png, ImageFormat::Png)
            .map_err(|error| unexpected(FAILED, error))?;
        Ok(Response::new(png.into_inner()))
    })
    .await
}

#[tauri::command]
pub async fn search_online(
    library: State<'_, Library>,
    source: StickerSource,
    query: String,
    page: u32,
    per_page: u32,
) -> Result<StickerPage, AppError> {
    let (provider, catalog) = source.online().ok_or(AppError::Unexpected(Text::new(
        "Eso no se busca en internet.",
        "That is not searched online.",
    )))?;
    let key = key_for(provider)?.ok_or(AppError::NoKey(provider))?;
    let mut result = match provider {
        Provider::Klipy => {
            let klipy = &library.klipy;
            klipy.search(&key, catalog, &query, page, per_page).await
        }
        Provider::Giphy => {
            let giphy = &library.giphy;
            giphy.search(&key, catalog, &query, page, per_page).await
        }
    }?;
    library.favorites().mark(&mut result.items);
    Ok(result)
}

/// The favorites of an online source, or why they are missing. `None` without any.
async fn online_favorites(app: AppHandle, source: StickerSource) -> Option<OnlineFavorites> {
    let (provider, catalog) = source.online()?;
    let library = app.state::<Library>();
    let favorites = library.favorites();
    let ids = favorites.ids(source);
    if ids.is_empty() {
        return None;
    }
    let (mut items, error) = match key_for(provider) {
        Ok(key) => {
            let key = key.as_deref();
            match provider {
                Provider::Klipy => library.klipy.favorites(key, catalog, &ids).await,
                Provider::Giphy => library.giphy.favorites(key, catalog, &ids).await,
            }
        }
        Err(error) => (Vec::new(), Some(error)),
    };
    favorites.mark(&mut items);
    Some(OnlineFavorites {
        source,
        items,
        error,
    })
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
            .filter_map(|id| local::sticker(&folder, id))
            .collect())
    })
    .await?;
    app.state::<Library>().favorites().mark(&mut local);
    // All at once: a slow network is waited for only once.
    let requests = StickerSource::ONLINE
        .map(|source| tauri::async_runtime::spawn(online_favorites(app.clone(), source)));
    let mut online = Vec::new();
    for request in requests {
        let answer = request.await;
        online.extend(answer.map_err(|error| {
            unexpected(Text::new("Algo salió mal.", "Something went wrong."), error)
        })?);
    }
    Ok(Favorites { local, online })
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
        .map_err(|error| {
            unexpected(
                Text::new(
                    "No se pudo guardar el favorito.",
                    "The favorite could not be saved.",
                ),
                error,
            )
        })
}

#[tauri::command]
pub fn get_settings(app: AppHandle) -> Settings {
    let library = app.state::<Library>();
    let Saved {
        folder,
        provider: chosen,
        language: language_choice,
        ..
    } = lock(&library.settings).get().clone();
    let has_key = |provider| key_for(provider).is_ok_and(|key| key.is_some());
    let (has_klipy_key, has_giphy_key) = (has_key(Provider::Klipy), has_key(Provider::Giphy));
    Settings {
        shortcut: library.shortcut(),
        shortcut_error: lock(&app.state::<AppState>().shortcut_error).clone(),
        folder,
        autostart: autostart::enabled(&app),
        has_klipy_key,
        has_giphy_key,
        own_klipy_key: own_key(Provider::Klipy).is_ok_and(|key| key.is_some()),
        provider: provider_in_use(chosen, has_klipy_key, has_giphy_key),
        accent: accent::color(),
        language: Language::current(),
        language_choice,
        version: app.package_info().version.to_string(),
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
    let title = Text::new("Carpeta de stickers", "Sticker folder").in_language(Language::current());
    let mut dialog = app.dialog().file().set_title(title);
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
        let folder = folder.into_path().map_err(|error| {
            unexpected(
                Text::new(
                    "No se pudo abrir la carpeta.",
                    "The folder could not be opened.",
                ),
                error,
            )
        })?;
        let text = folder.to_string_lossy().into_owned();
        app.state::<Library>()
            .save_settings(|saved| saved.folder = Some(text))?;
        allow_folder(&app, &folder);
    }
    Ok(get_settings(app.clone()))
}

pub fn apply_autostart(app: &AppHandle, enabled: bool) -> Result<(), AppError> {
    let result = autostart::set(app, enabled);
    tray::set_autostart_checked(app, autostart::enabled(app));
    result
}

#[tauri::command]
pub fn set_autostart(app: AppHandle, enabled: bool) -> Result<Settings, AppError> {
    apply_autostart(&app, enabled)?;
    Ok(get_settings(app))
}

/// An empty key deletes the saved one.
#[tauri::command]
pub fn set_key(app: AppHandle, provider: Provider, key: String) -> Result<Settings, AppError> {
    credentials::save(key_name(provider), &key).map_err(|error| {
        unexpected(
            Text::new(
                "No se pudo guardar la clave.",
                "The key could not be saved.",
            ),
            error,
        )
    })?;
    let library = app.state::<Library>();
    match provider {
        Provider::Klipy => library.klipy.forget(),
        Provider::Giphy => library.giphy.forget(),
    }
    Ok(get_settings(app.clone()))
}

#[tauri::command]
pub fn set_provider(app: AppHandle, provider: Provider) -> Result<Settings, AppError> {
    app.state::<Library>()
        .save_settings(|saved| saved.provider = provider)?;
    Ok(get_settings(app.clone()))
}

/// Without a choice, the one of Windows.
#[tauri::command]
pub fn set_language(app: AppHandle, language: Option<Language>) -> Result<Settings, AppError> {
    let library = app.state::<Library>();
    library.save_settings(|saved| saved.language = language)?;
    library.language().make_current();
    tray::translate(&app);
    Ok(get_settings(app.clone()))
}

#[tauri::command]
pub fn keep_open(state: State<'_, AppState>, open: bool) {
    state.keep_open.store(open, Ordering::SeqCst);
}

#[tauri::command]
pub fn hide_panel(app: AppHandle) {
    window::hide(&app);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_own_key_wins_and_only_klipy_has_an_included_one() {
        let own = || Some("own".to_owned());
        let choose = |provider, own, included| choose_key(provider, own, included);
        assert_eq!(choose(Provider::Klipy, own(), Some("app")), own());
        let included = choose(Provider::Klipy, None, Some("app"));
        assert_eq!(included.as_deref(), Some("app"));
        // An unset secret reaches the build as an empty text.
        assert_eq!(choose(Provider::Klipy, None, Some("")), None);
        assert_eq!(choose(Provider::Giphy, None, Some("app")), None);
    }

    #[test]
    fn delivers_only_the_latest_pick_of_the_opening_still_on_screen() {
        let asked = Ticket {
            opening: 3,
            request: 7,
        };
        assert!(still_wanted(asked, asked, true));
        assert!(!still_wanted(asked, asked, false), "dismissed");
        let reopened = Ticket {
            opening: 4,
            ..asked
        };
        assert!(!still_wanted(asked, reopened, true), "another opening");
        let superseded = Ticket {
            request: 8,
            ..asked
        };
        assert!(!still_wanted(asked, superseded, true), "superseded");
    }
}
