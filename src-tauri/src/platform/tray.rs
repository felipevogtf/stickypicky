//! Tray icon and its menu.

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Wry};

use crate::domain::{Language, Text};

const OPEN: &str = "open";
const SETTINGS: &str = "settings";
const AUTOSTART: &str = "autostart";
const QUIT: &str = "quit";

const OPEN_TEXT: Text = Text::new("Abrir panel", "Open panel");
const SETTINGS_TEXT: Text = Text::new("Ajustes", "Settings");
const AUTOSTART_TEXT: Text = Text::new("Iniciar con Windows", "Start with Windows");
const QUIT_TEXT: Text = Text::new("Salir", "Quit");

#[derive(Debug, Clone, Copy)]
pub enum TrayAction {
    Open,
    Settings,
    /// Carries the state the checkbox has after the click.
    Autostart(bool),
    Quit,
}

struct Items {
    open: MenuItem<Wry>,
    settings: MenuItem<Wry>,
    autostart: CheckMenuItem<Wry>,
    quit: MenuItem<Wry>,
}

/// Puts the menu in the language in use.
pub fn translate(app: &AppHandle) {
    let Some(items) = app.try_state::<Items>() else {
        return;
    };
    let language = Language::current();
    let done = items
        .open
        .set_text(OPEN_TEXT.in_language(language))
        .and_then(|()| items.settings.set_text(SETTINGS_TEXT.in_language(language)))
        .and_then(|()| {
            items
                .autostart
                .set_text(AUTOSTART_TEXT.in_language(language))
        })
        .and_then(|()| items.quit.set_text(QUIT_TEXT.in_language(language)));
    if let Err(error) = done {
        eprintln!("could not translate the tray menu: {error}");
    }
}

pub fn set_autostart_checked(app: &AppHandle, checked: bool) {
    if let Some(items) = app.try_state::<Items>() {
        if let Err(error) = items.autostart.set_checked(checked) {
            eprintln!("could not update the tray menu: {error}");
        }
    }
}

pub fn create(
    app: &AppHandle,
    autostart: bool,
    on_action: impl Fn(&AppHandle, TrayAction) + Send + Sync + Clone + 'static,
) -> tauri::Result<()> {
    let language = Language::current();
    let open = MenuItem::with_id(
        app,
        OPEN,
        OPEN_TEXT.in_language(language),
        true,
        None::<&str>,
    )?;
    let settings = MenuItem::with_id(
        app,
        SETTINGS,
        SETTINGS_TEXT.in_language(language),
        true,
        None::<&str>,
    )?;
    let start = CheckMenuItem::with_id(
        app,
        AUTOSTART,
        AUTOSTART_TEXT.in_language(language),
        true,
        autostart,
        None::<&str>,
    )?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(
        app,
        QUIT,
        QUIT_TEXT.in_language(language),
        true,
        None::<&str>,
    )?;
    let menu = Menu::with_items(app, &[&open, &settings, &start, &separator, &quit])?;
    app.manage(Items {
        open,
        settings,
        autostart: start,
        quit,
    });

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
                    app.try_state::<Items>()
                        .is_some_and(|items| items.autostart.is_checked().unwrap_or(false)),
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
