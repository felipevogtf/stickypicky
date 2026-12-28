//! Tray icon and its menu.

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Wry};

const OPEN: &str = "open";
const SETTINGS: &str = "settings";
const AUTOSTART: &str = "autostart";
const QUIT: &str = "quit";

#[derive(Debug, Clone, Copy)]
pub enum TrayAction {
    Open,
    Settings,
    /// Carries the state the checkbox has after the click.
    Autostart(bool),
    Quit,
}

struct AutostartItem(CheckMenuItem<Wry>);

pub fn set_autostart_checked(app: &AppHandle, checked: bool) {
    if let Some(item) = app.try_state::<AutostartItem>() {
        if let Err(error) = item.0.set_checked(checked) {
            eprintln!("could not update the tray menu: {error}");
        }
    }
}

pub fn create(
    app: &AppHandle,
    autostart: bool,
    on_action: impl Fn(&AppHandle, TrayAction) + Send + Sync + Clone + 'static,
) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, OPEN, "Abrir panel", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, SETTINGS, "Ajustes", true, None::<&str>)?;
    let start = CheckMenuItem::with_id(
        app,
        AUTOSTART,
        "Iniciar con Windows",
        true,
        autostart,
        None::<&str>,
    )?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, QUIT, "Salir", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &settings, &start, &separator, &quit])?;
    app.manage(AutostartItem(start));

    let on_click = on_action.clone();
    let mut tray = TrayIconBuilder::new()
        .tooltip("StickyPicky")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| {
            let action = match event.id().as_ref() {
                OPEN => TrayAction::Open,
                SETTINGS => TrayAction::Settings,
                AUTOSTART => TrayAction::Autostart(
                    app.try_state::<AutostartItem>()
                        .is_some_and(|item| item.0.is_checked().unwrap_or(false)),
                ),
                QUIT => TrayAction::Quit,
                _ => return,
            };
            on_action(app, action);
        })
        .on_tray_icon_event(move |tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                on_click(tray.app_handle(), TrayAction::Open);
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}
