//! Sends Ctrl + V to the focused window. Never sends Enter.

use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS,
    KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_CONTROL, VK_LMENU, VK_LSHIFT, VK_LWIN,
    VK_RMENU, VK_RSHIFT, VK_RWIN, VK_V,
};

/// Held modifiers would turn Ctrl + V into another shortcut.
const MODIFIERS: [VIRTUAL_KEY; 6] = [VK_LSHIFT, VK_RSHIFT, VK_LMENU, VK_RMENU, VK_LWIN, VK_RWIN];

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
    let held: Vec<_> = MODIFIERS
        .into_iter()
        .filter(|key| unsafe { GetAsyncKeyState(i32::from(key.0)) } < 0)
        .collect();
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
    use windows::Win32::UI::Input::KeyboardAndMouse::VK_RETURN;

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
