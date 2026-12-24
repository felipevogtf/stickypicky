//! Remembers which app had the focus before the panel opened, and gives it back.

use std::sync::{Mutex, PoisonError};
use std::thread::sleep;
use std::time::{Duration, Instant};

use windows::Win32::Foundation::{CloseHandle, HANDLE, HWND};
use windows::Win32::Security::{
    GetSidSubAuthority, GetSidSubAuthorityCount, GetTokenInformation, TokenIntegrityLevel,
    TOKEN_MANDATORY_LABEL, TOKEN_QUERY,
};
use windows::Win32::System::Threading::{
    GetCurrentProcessId, OpenProcess, OpenProcessToken, PROCESS_QUERY_LIMITED_INFORMATION,
};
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

/// One opening of the panel.
#[derive(Debug, Clone, Copy, Default)]
pub struct Opening {
    /// Grows every time the panel is opened.
    pub number: u64,
    /// The app to return to. A number, because `HWND` cannot cross threads.
    pub target: Option<isize>,
}

#[derive(Default)]
pub struct FocusTarget(Mutex<Opening>);

impl FocusTarget {
    /// Call before showing the panel: it starts a new opening.
    pub fn remember(&self, panel: HWND) {
        let foreground = unsafe { GetForegroundWindow() };
        let mut opening = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        opening.number += 1;
        if foreground != panel {
            // Opened from the tray there is no app to return to: forget the old one rather than paste into it.
            opening.target = is_app_window(foreground).then_some(foreground.0 as isize);
        }
    }

    pub fn current(&self) -> Opening {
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

/// Privilege level of a process: medium for normal apps, high for "Run as administrator".
fn integrity_level(process: u32) -> Option<u32> {
    let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, process) }.ok()?;
    let mut token = HANDLE::default();
    let opened = unsafe { OpenProcessToken(handle, TOKEN_QUERY, &mut token) };
    let _ = unsafe { CloseHandle(handle) };
    opened.ok()?;
    // `u64` for the alignment of the pointer inside the label.
    let mut buffer = [0u64; 16];
    let mut length = 0;
    let read = unsafe {
        GetTokenInformation(
            token,
            TokenIntegrityLevel,
            Some(buffer.as_mut_ptr().cast()),
            size_of_val(&buffer) as u32,
            &mut length,
        )
    };
    let _ = unsafe { CloseHandle(token) };
    read.ok()?;
    // The level is the last part of the SID inside the label, which points into `buffer`.
    unsafe {
        let sid = (*buffer.as_ptr().cast::<TOKEN_MANDATORY_LABEL>()).Label.Sid;
        let count = *GetSidSubAuthorityCount(sid);
        Some(*GetSidSubAuthority(sid, u32::from(count.checked_sub(1)?)))
    }
}

/// Windows silently drops our keystrokes when the target has more privileges than we do.
/// A target that cannot be inspected counts as such.
pub fn accepts_input(target: isize) -> bool {
    let mut process = 0;
    unsafe { GetWindowThreadProcessId(HWND(target as *mut _), Some(&mut process)) };
    let own = integrity_level(unsafe { GetCurrentProcessId() });
    matches!((integrity_level(process), own), (Some(target), Some(own)) if target <= own)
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_integrity_level_of_a_process() {
        assert!(integrity_level(unsafe { GetCurrentProcessId() }).is_some());
        // Process 0 cannot be opened: it must count as out of reach, not as harmless.
        assert!(integrity_level(0).is_none());
    }
}
