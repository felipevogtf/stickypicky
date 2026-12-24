//! Sends Ctrl + V to the focused window. Never sends Enter.

use std::thread::sleep;
use std::time::{Duration, Instant};

use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS,
    KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_CONTROL, VK_LBUTTON, VK_LMENU,
    VK_LSHIFT, VK_LWIN, VK_RBUTTON, VK_RETURN, VK_RMENU, VK_RSHIFT, VK_RWIN, VK_V,
};

/// Held modifiers would turn Ctrl + V into another shortcut.
const MODIFIERS: [VIRTUAL_KEY; 6] = [VK_LSHIFT, VK_RSHIFT, VK_LMENU, VK_RMENU, VK_LWIN, VK_RWIN];

/// What picks a sticker: Enter or a click (either button, in case they are swapped).
const TRIGGERS: [VIRTUAL_KEY; 3] = [VK_RETURN, VK_LBUTTON, VK_RBUTTON];
const RELEASE_TIMEOUT: Duration = Duration::from_secs(1);
const RELEASE_POLL: Duration = Duration::from_millis(10);

fn is_down(key: VIRTUAL_KEY) -> bool {
    (unsafe { GetAsyncKeyState(i32::from(key.0)) }) < 0
}

/// A held Enter repeats: if the focus moved now, the chat would get it and send the message.
pub fn triggers_released() -> bool {
    !TRIGGERS.into_iter().any(is_down)
}

/// False if they are still held after a second. Blocks.
pub fn wait_for_release() -> bool {
    wait_until(triggers_released, RELEASE_TIMEOUT)
}

fn wait_until(mut done: impl FnMut() -> bool, timeout: Duration) -> bool {
    let start = Instant::now();
    while !done() {
        if start.elapsed() >= timeout {
            return false;
        }
        sleep(RELEASE_POLL);
    }
    true
}

/// `(key, released)`. Ctrl goes down before the modifiers are released, so that releasing
/// Win or Alt on its own does not open the Start menu or the app's menu bar.
fn key_sequence(held: &[VIRTUAL_KEY]) -> Vec<(VIRTUAL_KEY, bool)> {
    let mut keys = vec![(VK_CONTROL, false)];
    keys.extend(held.iter().map(|&key| (key, true)));
    keys.extend([(VK_V, false), (VK_V, true), (VK_CONTROL, true)]);
    keys
}

fn input(key: VIRTUAL_KEY, released: bool) -> INPUT {
    let mut flags = KEYBD_EVENT_FLAGS(0);
    if released {
        flags |= KEYEVENTF_KEYUP;
    }
    if [VK_RMENU, VK_LWIN, VK_RWIN].contains(&key) {
        flags |= KEYEVENTF_EXTENDEDKEY;
    }
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: key,
                dwFlags: flags,
                ..Default::default()
            },
        },
    }
}

fn send(inputs: &[INPUT]) -> bool {
    let sent = unsafe { SendInput(inputs, size_of::<INPUT>() as i32) };
    sent as usize == inputs.len()
}

/// False if Windows did not accept every key. An elevated target is ruled out before, by `focus::accepts_input`.
pub fn send_paste() -> bool {
    let held: Vec<_> = MODIFIERS.into_iter().filter(|&key| is_down(key)).collect();
    let inputs: Vec<_> = key_sequence(&held)
        .into_iter()
        .map(|(key, released)| input(key, released))
        .collect();
    let complete = send(&inputs);
    if !complete {
        send(&[input(VK_V, true), input(VK_CONTROL, true)]);
    }
    complete
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn waits_for_the_release_but_not_forever() {
        let mut polls = 0;
        assert!(wait_until(
            || {
                polls += 1;
                polls > 3
            },
            RELEASE_TIMEOUT
        ));
        assert_eq!(polls, 4);
        assert!(!wait_until(|| false, Duration::from_millis(30)));
    }

    #[test]
    fn releases_held_modifiers_before_v_and_never_sends_enter() {
        let keys = key_sequence(&[VK_LWIN, VK_LSHIFT]);
        assert_eq!(
            keys,
            [
                (VK_CONTROL, false),
                (VK_LWIN, true),
                (VK_LSHIFT, true),
                (VK_V, false),
                (VK_V, true),
                (VK_CONTROL, true),
            ]
        );
        assert!(keys.iter().all(|&(key, _)| key != VK_RETURN));
    }
}
