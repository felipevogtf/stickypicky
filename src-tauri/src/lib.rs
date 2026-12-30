mod commands;
pub mod domain;
pub mod platform;
mod providers;
mod storage;
#[cfg(test)]
mod test_dir;

use std::sync::atomic::Ordering;
use std::time::Instant;

use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Emitter, Manager, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;

use commands::{lock, AppState, Library};
use platform::focus::FocusTarget;
use platform::tray::{self, TrayAction};
use platform::{autostart, hotkey, window};

fn on_hotkey(app: &AppHandle) {
    let start = Instant::now();
    if app.state::<AppState>().dialog_open.load(Ordering::SeqCst) {
        return;
    }
    window::toggle(app);
    let tracing = std::env::var("STICKYPICKY_TRACE").is_ok_and(|value| value == "1");
    if tracing && window::is_visible(app) {
        eprintln!("panel visible in {} ms", start.elapsed().as_millis());
    }
}

fn on_tray(app: &AppHandle, action: TrayAction) {
    match action {
        TrayAction::Open => window::show(app),
        TrayAction::Settings => {
            window::show(app);
            let _ = app.emit("open-settings", ());
        }
        TrayAction::Autostart(enabled) => {
            // The failure is already logged and the checkbox shows the real state.
            let _ = commands::apply_autostart(app, enabled);
        }
        TrayAction::Quit => app.exit(0),
    }
}

fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let app = app.handle();
    window::hide_instance_window(app);
    let temp = std::env::temp_dir().join("stickypicky");
    let library = Library::open(&app.path().app_config_dir()?, temp)?;
    if let Some(folder) = library.folder() {
        commands::allow_folder(app, &folder);
    }
    let shortcut = library.shortcut();
    library.language().make_current();
    app.manage(library);

    tray::create(app, autostart::enabled(app), on_tray)?;
    // A taken shortcut must not stop the app: the tray stays usable and the settings show the error.
    if let Err(error) = hotkey::register(app, &shortcut) {
        *lock(&app.state::<AppState>().shortcut_error) = Some(error);
    }
    if let Some(panel) = window::panel(app) {
        window::sync_webview(&panel);
    }
    Ok(())
}

pub fn run() -> tauri::Result<()> {
    tauri::Builder::default()
        // Must be the first plugin.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            window::show(app)
        }))
        .plugin(hotkey::plugin(on_hotkey))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::default())
        .manage(FocusTarget::default())
        .setup(setup)
        .on_page_load(|panel, load| {
            // Otherwise nothing would tell a new user that the app works. Before the page is ready, the
            // panel loses the focus and hides again.
            let app = panel.app_handle();
            if load.event() == PageLoadEvent::Finished
                && app
                    .try_state::<Library>()
                    .is_some_and(|library| library.first_run())
            {
                window::show(app);
            }
        })
        .on_window_event(|panel, event| match event {
            WindowEvent::Focused(false) => {
                let state = panel.state::<AppState>();
                if !state.dialog_open.load(Ordering::SeqCst)
                    && !state.keep_open.load(Ordering::SeqCst)
                {
                    window::hide(panel.app_handle());
                }
            }
            // Closing only hides; "Quit" in the tray is the way out.
            WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                window::hide(panel.app_handle());
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_local,
            commands::search_online,
            commands::list_favorites,
            commands::set_favorite,
            commands::use_sticker,
            commands::get_settings,
            commands::set_shortcut,
            commands::choose_folder,
            commands::set_autostart,
            commands::set_key,
            commands::set_provider,
            commands::set_language,
            commands::save_sticker,
            commands::cut_out,
            commands::keep_open,
            commands::hide_panel,
        ])
        .run(tauri::generate_context!())
}
