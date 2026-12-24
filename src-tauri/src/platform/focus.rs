//! Remembers which app had the focus before the panel opened, and gives it back.

use std::sync::{Mutex, PoisonError};
use std::thread::sleep;
use std::time::{Duration, Instant};

use windows::Win32::Foundation::HWND;
use windows::Win32::System::Threading::GetCurrentProcessId;
use windows::Win32::UI::WindowsAndMessaging::{
    GetClassNameW, GetForegroundWindow, GetWindowThreadProcessId, IsWindow, SetForegroundWindow,
};

const TIMEOUT: Duration = Duration::from_millis(300);
const POLL: Duration = Duration::from_millis(10);
/// Time for the app to put the caret back in its text box after being activated.
const SETTLE: Duration = Duration::from_millis(30);

/// Desktop and taskbar: pasting a file there would drop a copy of it on the desktop.
const SHELL_CLASSES: [&str; 6] = [
    "Progman",
    "WorkerW",
    "Shell_TrayWnd",
    "Shell_SecondaryTrayWnd",
    "NotifyIconOverflowWindow",
    "TopLevelWindowForOverflowXamlIsland",
];

/// Window handle kept as a number, because `HWND` cannot cross threads.
#[derive(Default)]
pub struct FocusTarget(Mutex<Option<isize>>);

impl FocusTarget {
    /// Call before showing the panel.
    pub fn remember(&self, panel: HWND) {
        let foreground = unsafe { GetForegroundWindow() };
        if foreground != panel {
            // Opened from the tray there is no app to return to: forget the old one rather than paste into it.
            *self.0.lock().unwrap_or_else(PoisonError::into_inner) =
                is_app_window(foreground).then_some(foreground.0 as isize);
        }
    }

    pub fn get(&self) -> Option<isize> {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

fn is_app_window(window: HWND) -> bool {
    if window.is_invalid() {
        return false;
    }
    let mut process = 0;
    unsafe { GetWindowThreadProcessId(window, Some(&mut process)) };
    if process == unsafe { GetCurrentProcessId() } {
        return false;
    }
    let mut class = [0u16; 64];
    let length = unsafe { GetClassNameW(window, &mut class) };
    let class = String::from_utf16_lossy(&class[..length.max(0) as usize]);
    !SHELL_CLASSES.contains(&class.as_str())
}

/// Returns true only once `target` really is the foreground window. Blocks, so keep it off the main thread.
pub fn restore(target: isize) -> bool {
    let window = HWND(target as *mut _);
    if !unsafe { IsWindow(Some(window)) }.as_bool() {
        return false;
    }
    // Its result is not reliable; only the foreground check below is.
    let _ = unsafe { SetForegroundWindow(window) };
    let start = Instant::now();
    while unsafe { GetForegroundWindow() } != window {
        if start.elapsed() >= TIMEOUT {
            return false;
        }
        sleep(POLL);
    }
    sleep(SETTLE);
    unsafe { GetForegroundWindow() == window }
}
