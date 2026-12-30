# Compatibility and performance

## Paste results

Tested on Windows 11 on December 24, 28 and 29, 2026. These are the results in the message box, before sending. The exception is a KLIPY GIF pasted from the panel and sent in Slack on December 29.

| App | PNG | GIF |
|---|---|---|
| WhatsApp (desktop) | Opens the image editor and keeps transparency. Arrives as an image, not as a sticker | Opens the image editor and stays **still**, on one frame |
| Slack (desktop) | Attached, with transparency | Attached. It moves after sending |
| Discord | Not tested | Not tested |

- In WhatsApp, both a two-frame test GIF and a real GIPHY GIF chosen in the panel stay still.
- A 3-second MP4 copied as a file reaches WhatsApp with a player, as a video. WhatsApp does not offer to send it as a GIF.
- WhatsApp was tested with the full app. Slack was tested with `cargo run --example paste_probe -- png` (or `gif`) and `Ctrl + V`.

## Known limits

- Pasting replaces the clipboard.
- In programs running as administrator, the sticker is only copied.
- An animated sticker from KLIPY or GIPHY that was copied but not pasted stops being available after 5 minutes.
- With "Animation effects" turned off in Windows, animated stickers still move inside the panel.
- Still images over 40 megapixels and online files over 15 MB are rejected. The folder shows up to 5,000 images.

## Holding Enter

With a test window behind the panel, to make sure a held `Enter` never sends the message:

| `Enter` held for | `Enter` presses that reach the other app | Result |
|---|---|---|
| 80 ms | 0 | Pastes |
| 700 ms | 0 | Pastes on release |
| 1500 ms | 0 | Does not paste; the panel stays open and the sticker is copied |

## Performance

8 openings, from the key press to the visible window. This measures when Windows shows the window, not when every image finishes drawing.

| | Result |
|---|---|
| Opening, median and maximum | 11.1 and 12.7 ms |
| Open, share of one core | 17.3 %, with 16 animations on screen |
| Hidden, share of one core | 0.4 % |
| Hidden, private RAM | 29 MB |

Measured on December 24, 2026 at commit `305486e`, before GIPHY was added, on a PC with 24 threads and for 10 to 15 seconds per state.

Measured again on December 30, 2026, before 1.0.0, after making stickers and hiding the panel: 30 MB of private RAM and 0.8 % of one core over 12 seconds. Removing a background took about 0.4 s in the app.

The Microsoft Store package was checked on the same day, for 1.0.0: search, copying a GIF readable by other programs, the shortcut, the saved key, removing a background, saving to the folder, starting with Windows and uninstalling.
