//! Starting with Windows: a startup task for the copy from Microsoft Store, a registry entry for the others.

use std::fmt::Display;

use tauri::AppHandle;
use tauri_plugin_autostart::ManagerExt;
use windows::core::h;
use windows::ApplicationModel::{StartupTask, StartupTaskState};

use crate::domain::{AppError, Text};

/// `None` when the app does not come from a package that declares it in its manifest.
fn task() -> Option<StartupTask> {
    StartupTask::GetAsync(h!("StickyPicky")).ok()?.join().ok()
}

fn is_on(state: StartupTaskState) -> bool {
    matches!(
        state,
        StartupTaskState::Enabled | StartupTaskState::EnabledByPolicy
    )
}

fn failed(error: impl Display) -> AppError {
    eprintln!("could not read or change the start with Windows: {error}");
    AppError::Unexpected(Text::new(
        "No se pudo cambiar el inicio con Windows.",
        "Starting with Windows could not be changed.",
    ))
}

pub fn enabled(app: &AppHandle) -> bool {
    let state = match task() {
        Some(task) => task.State().map(is_on).map_err(failed),
        None => app.autolaunch().is_enabled().map_err(failed),
    };
    state.unwrap_or(false)
}

pub fn set(app: &AppHandle, on: bool) -> Result<(), AppError> {
    let Some(task) = task() else {
        let autolaunch = app.autolaunch();
        return if on {
            autolaunch.enable().map_err(failed)
        } else if enabled(app) {
            // Disabling a missing entry is an error.
            autolaunch.disable().map_err(failed)
        } else {
            Ok(())
        };
    };
    if !on {
        return task.Disable().map_err(failed);
    }
    let state = task
        .RequestEnableAsync()
        .and_then(|request| request.join())
        .map_err(failed)?;
    if is_on(state) {
        Ok(())
    } else {
        // Once turned off there, only the user can turn it on again.
        eprintln!("the start with Windows is turned off in Windows");
        Err(AppError::Unexpected(Text::new(
            "Windows lo tiene apagado. Actívalo en Configuración > Aplicaciones > Inicio.",
            "It is turned off in Windows. Turn it on in Settings > Apps > Startup.",
        )))
    }
}
