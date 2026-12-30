//! The panel window: where it appears and how it is shown and hidden.

use tauri::{AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, WebviewWindow};
use webview2_com::Microsoft::Web::WebView2::Win32::{
    ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
};
use windows::core::{Interface, HSTRING};
use windows::Win32::Foundation::HWND;
use windows::Win32::UI::WindowsAndMessaging::{FindWindowW, IsWindowVisible, ShowWindow, SW_HIDE};

use super::focus::FocusTarget;

pub const PANEL: &str = "panel";
/// Keep in step with `tauri.conf.json`.
const SIZE: LogicalSize<f64> = LogicalSize {
    width: 420.0,
    height: 440.0,
};

/// Physical pixels.
#[derive(Debug, Clone, Copy)]
struct Area {
    x: i32,
    y: i32,
    width: i32,
    height: i32,
}

/// The panel shrinks on a screen too low for it: its last row must stay reachable.
fn fit(area: Area, scale: f64) -> LogicalSize<f64> {
    LogicalSize {
        height: SIZE.height.min(f64::from(area.height) / scale),
        ..SIZE
    }
}

/// Top-left corner for a window that opens at the cursor without leaving the work area.
fn clamp_to(area: Area, cursor: (i32, i32), size: (i32, i32)) -> (i32, i32) {
    // `max` last: a window larger than the area stays aligned to its top-left.
    let x = cursor.0.min(area.x + area.width - size.0).max(area.x);
    let y = cursor.1.min(area.y + area.height - size.1).max(area.y);
    (x, y)
}

/// `tauri-plugin-single-instance` leaves its message window visible, so apps that share the screen
/// offer it as an empty window. Hidden, it still gets its messages.
pub fn hide_instance_window(app: &AppHandle) {
    let id = &app.config().identifier;
    let class = HSTRING::from(format!("{id}-sic"));
    let name = HSTRING::from(format!("{id}-siw"));
    // SAFETY: both strings outlive the call, and the window belongs to this process.
    match unsafe { FindWindowW(&class, &name) } {
        Ok(window) => {
            let _ = unsafe { ShowWindow(window, SW_HIDE) };
        }
        Err(error) => eprintln!("could not hide the single-instance window: {error}"),
    }
}

pub fn panel(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(PANEL)
}

pub fn handle(app: &AppHandle) -> Option<HWND> {
    panel(app)?.hwnd().ok()
}

fn move_to_cursor(app: &AppHandle, window: &WebviewWindow) -> tauri::Result<()> {
    let cursor = app.cursor_position()?;
    let monitor = match app.monitor_from_point(cursor.x, cursor.y)? {
        Some(monitor) => Some(monitor),
        None => app.primary_monitor()?,
    };
    let Some(monitor) = monitor else {
        return Ok(());
    };
    let work = monitor.work_area();
    let area = Area {
        x: work.position.x,
        y: work.position.y,
        width: work.size.width as i32,
        height: work.size.height as i32,
    };
    // Go to the target monitor first, so that the size is computed with its DPI.
    window.set_position(PhysicalPosition::new(area.x, area.y))?;
    window.set_size(fit(area, monitor.scale_factor()))?;
    let size = window.outer_size()?;
    let (x, y) = clamp_to(
        area,
        (cursor.x as i32, cursor.y as i32),
        (size.width as i32, size.height as i32),
    );
    window.set_position(PhysicalPosition::new(x, y))
}

/// The panel is hidden almost all day, and hiding the window alone does not tell WebView2:
/// this stops its rendering and lets it give memory back, or undoes both.
///
/// It looks at the window when it runs, so calls that cross each other end in the right state.
pub fn sync_webview(window: &WebviewWindow) {
    let Ok(handle) = window.hwnd() else { return };
    let handle = handle.0 as isize;
    let result = window.with_webview(move |webview| {
        // SAFETY: runs on the thread that owns the window and the webview.
        let result = unsafe {
            let visible = IsWindowVisible(HWND(handle as *mut _)).as_bool();
            let controller = webview.controller();
            // Only a hint, so a runtime too old for it changes nothing.
            if let Ok(core) = controller
                .CoreWebView2()
                .and_then(|core| core.cast::<ICoreWebView2_19>())
            {
                let _ = core.SetMemoryUsageTargetLevel(if visible {
                    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
                } else {
                    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
                });
            }
            controller.SetIsVisible(visible)
        };
        if let Err(error) = result {
            eprintln!("could not pause or resume the panel: {error}");
        }
    });
    if let Err(error) = result {
        eprintln!("could not reach the panel: {error}");
    }
}

/// Opens the panel near the cursor. Call from the main thread.
pub fn show(app: &AppHandle) {
    let Some(window) = panel(app) else { return };
    if let Ok(own) = window.hwnd() {
        app.state::<FocusTarget>().remember(own);
    }
    if let Err(error) = move_to_cursor(app, &window) {
        eprintln!("could not move the panel: {error}");
    }
    reveal(app);
    let _ = app.emit("panel-shown", ());
}

/// Shows the panel where it already is, without telling it to reload.
pub fn reveal(app: &AppHandle) {
    let Some(window) = panel(app) else { return };
    let shown = window.show().and_then(|()| {
        sync_webview(&window);
        window.set_focus()
    });
    if let Err(error) = shown {
        eprintln!("could not show the panel: {error}");
    }
}

pub fn hide(app: &AppHandle) {
    let Some(window) = panel(app) else { return };
    if let Err(error) = window.hide() {
        eprintln!("could not hide the panel: {error}");
    }
    // Round trip through the event loop: off the main thread, `hide` is only queued.
    let _ = window.is_visible();
    sync_webview(&window);
}

pub fn is_visible(app: &AppHandle) -> bool {
    panel(app).is_some_and(|window| window.is_visible().unwrap_or(false))
}

pub fn toggle(app: &AppHandle) {
    if is_visible(app) {
        hide(app);
    } else {
        show(app);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SECOND_MONITOR: Area = Area {
        x: -1920,
        y: -200,
        width: 1920,
        height: 1040,
    };

    #[test]
    fn shrinks_only_when_the_screen_is_too_low() {
        assert_eq!(fit(SECOND_MONITOR, 1.0), SIZE);
        let low = Area {
            height: 600,
            ..SECOND_MONITOR
        };
        assert!((fit(low, 1.5).height - 400.0).abs() < 0.01);
    }

    #[test]
    fn opens_at_the_cursor_when_it_fits() {
        assert_eq!(clamp_to(SECOND_MONITOR, (-1000, 0), (420, 520)), (-1000, 0));
    }

    #[test]
    fn stays_inside_the_work_area_of_a_monitor_with_negative_origin() {
        assert_eq!(clamp_to(SECOND_MONITOR, (-1, 839), (420, 520)), (-420, 320));
        assert_eq!(
            clamp_to(SECOND_MONITOR, (-2000, -300), (420, 520)),
            (-1920, -200)
        );
    }

    #[test]
    fn keeps_the_top_left_visible_when_the_window_is_larger_than_the_area() {
        let tiny = Area {
            x: 0,
            y: 0,
            width: 400,
            height: 300,
        };
        assert_eq!(clamp_to(tiny, (200, 200), (420, 520)), (0, 0));
    }
}
