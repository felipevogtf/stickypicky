<p align="center">
  <img src="docs/images/social-preview.png" alt="StickyPicky, a sticker and GIF picker for Windows 11 opened with Win + Shift + period" width="820">
</p>

<h1 align="center">StickyPicky: a fast sticker and GIF picker for Windows 11</h1>

<p align="center">
  Press <kbd>Win</kbd> + <kbd>Shift</kbd> + <kbd>.</kbd>, pick a sticker or a GIF, and it lands in the chat you were typing in.<br>
  Like the Windows emoji panel, but for KLIPY, GIPHY and your own sticker folder.
</p>

<p align="center">
  <a href="https://github.com/felipevogtf/stickypicky/actions/workflows/check.yml"><img src="https://github.com/felipevogtf/stickypicky/actions/workflows/check.yml/badge.svg" alt="Build status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/Windows-11-0078D4" alt="Windows 11">
  <img src="https://img.shields.io/badge/built_with-Rust_and_Tauri-b7410e" alt="Built with Rust and Tauri">
</p>

<p align="center">
  <a href="https://apps.microsoft.com/detail/9N45BBS1VML9">Microsoft Store</a> ·
  <a href="https://github.com/felipevogtf/stickypicky/releases">Download</a> ·
  <a href="#set-up">Set up</a> ·
  <a href="#faq">FAQ</a> ·
  <a href="README.es.md">Español</a>
</p>

## Features

- **Opens anywhere** with a global shortcut you can change, right next to the cursor.
- **Pastes for you** into the app you were using. It never presses `Enter`, so nothing is sent without you.
- **Stickers and GIFs** from KLIPY as soon as you install it, with trending and search. GIPHY is optional.
- **Your own stickers:** point it to a folder with PNG, WebP, GIF or JPG files, subfolders included.
- **Sticker maker:** drop or paste a picture, remove its background with one click or cut it by hand, and save it to your folder. It all happens on your PC.
- **Favorites**, keyboard control for searching and pasting, and the light or dark mode and accent color of Windows.
- **English and Spanish,** following the language of Windows, or the one you choose.
- **Light on your PC:** about 11 ms to show the window, and about 0.4 % of one CPU core while hidden. See [the measurements](docs/compatibility.md#performance).

<table>
  <tr>
    <td align="center">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/home-dark.png">
        <img src="docs/images/home-light.png" alt="StickyPicky home with your own stickers and online stickers" width="260">
      </picture><br>Home
    </td>
    <td align="center">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/gifs-dark.png">
        <img src="docs/images/gifs-light.png" alt="GIF search tab with the KLIPY and GIPHY selector" width="260">
      </picture><br>GIFs
    </td>
  </tr>
  <tr>
    <td align="center">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/maker-dark.png">
        <img src="docs/images/maker-light.png" alt="Sticker maker with the background of a cat photo removed" width="260">
      </picture><br>Sticker maker
    </td>
    <td align="center">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/settings-dark.png">
        <img src="docs/images/settings-light.png" alt="Settings with the shortcut, sticker folder and start with Windows" width="260">
      </picture><br>Settings
    </td>
  </tr>
</table>

<sub>Screenshots use sample images: [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) by Microsoft (MIT), CC0 photos from [Wikimedia Commons](https://commons.wikimedia.org) and the author's cat. They show the app in Spanish.</sub>

## Install

**From [Microsoft Store](https://apps.microsoft.com/detail/9N45BBS1VML9):** Microsoft signs it and Windows keeps it up to date.

**From GitHub:**

1. Open [Releases](https://github.com/felipevogtf/stickypicky/releases) and download `StickyPicky_x.y.z_x64-setup.exe`.
2. Run it. It installs for your user only, without administrator rights.
3. The installer is not code-signed, so Windows may show "Windows protected your PC". If you trust this project, choose **More info**, then **Run anyway**.
   You can also [build it yourself](#build-from-source).
4. The panel opens the first time. After that, StickyPicky stays in the system tray. Press <kbd>Win</kbd> + <kbd>Shift</kbd> + <kbd>.</kbd> to open it.

Install only one of the two. If both are there, only one can be open at a time and each has its own settings.

To uninstall it, first delete any key you added in **Settings > Search keys** (**Delete key**), because Windows keeps them otherwise. Then use **Settings > Apps > Installed apps**
and, if you installed it from GitHub, tick the option to delete the app data. The Microsoft Store version deletes it by itself.

## Set up

The installer works right away with KLIPY. Everything here is optional.

### Make your own stickers

1. In **Settings**, choose your folder under **Your sticker folder**.
2. Open the **Mine** tab and choose **Create**, or press <kbd>Ctrl</kbd> + <kbd>V</kbd> in the panel with a picture copied.
3. Drop, paste or choose the picture. While you are here, the panel stays open when you click elsewhere.
4. Cut it with **Automatic** (removes the background), **Pencil** (draw around it) or **Frame** (a rectangle).
5. Give it a name and choose **Save**. It is saved as a transparent PNG of up to 512 pixels per side.

**Automatic** works best with one clear subject. For fine hair or a background of a similar color, use **Pencil**. Animated pictures become still.

### Use your own keys

A key of your own adds GIPHY, or replaces the KLIPY one that the app includes.

| | KLIPY | GIPHY |
|---|---|---|
| Get a key | [partner.klipy.com](https://partner.klipy.com) | [developers.giphy.com](https://developers.giphy.com) |
| Free limit of a new key | 100 calls per hour | 100 calls per hour |
| Reuses results for an hour | Yes | No, its rules forbid it: about 50 openings per hour |

1. Create an account on the provider's site and create an app there. On GIPHY, choose **API**, not SDK.
2. Copy the key.
3. In StickyPicky, open the gear icon (**Settings**), then **Search keys**, paste it under **KLIPY key** or **GIPHY key**, and choose **Save**.

With a GIPHY key saved, a KLIPY / GIPHY selector appears in the Stickers and GIFs tabs.

### Other settings

| Setting | What it does |
|---|---|
| Shortcut to open | Choose **Change** and press the new keys. It needs `Win` or `Alt`, or `Ctrl` with `Shift` |
| Your sticker folder | Shows your images in **Mine** and on the home tab, when there are any |
| Start with Windows | Opens StickyPicky in the tray when you sign in |
| Language | **Automatic** follows Windows: Spanish if Windows is in Spanish, English for any other language. You can also pick one |

The version you have is at the end of Settings.

## Keyboard shortcuts

| Key | Action |
|---|---|
| <kbd>Win</kbd> + <kbd>Shift</kbd> + <kbd>.</kbd> | Open the panel |
| Arrow keys | Move the selection |
| <kbd>Enter</kbd> or click | Paste |
| <kbd>Ctrl</kbd> + <kbd>Enter</kbd> | Copy only |
| <kbd>Ctrl</kbd> + <kbd>D</kbd> | Add or remove a favorite |
| <kbd>Ctrl</kbd> + <kbd>Tab</kbd> | Next tab |
| <kbd>Esc</kbd> | Clear the search, or close the panel |

## Does it work with WhatsApp, Slack and Discord?

Apps offer no official way to paste a native sticker, so each one receives an image or a file.

| App | Still sticker | Animated sticker or GIF |
|---|---|---|
| WhatsApp desktop | Arrives as an image | **Arrives as a still image**, not animated |
| Slack desktop | Attached as an image | Attached as a GIF file, and it moves after sending |
| Discord | Not tested yet | Not tested yet |

Seen in the message box, before sending, except the Slack animation; animations were tested only with GIF files. Other apps that accept pasted images should work too. Details in [docs/compatibility.md](docs/compatibility.md).

## Privacy

- No account, no telemetry and no server of ours. This is the summary of the [privacy policy](PRIVACY.md).
- **From the first start**, the app asks KLIPY, or GIPHY if you chose it, for what is trending: when it starts and when you open the panel. Your searches go straight to that provider from your PC.
  Previews load from its servers and are not kept on disk.
- **What you type on the home tab is also sent to that provider.** To search only your own folder, use the **Mine** tab.
- The favorites tab asks each provider you have favorites from.
- The pictures you turn into stickers never leave your PC: the background is removed by a small model that comes with the app.
- The keys you add are stored in Windows Credential Manager, never in a text file.
- Settings and favorites stay on your PC. A favorite from KLIPY or GIPHY saves only its identifier.
- To paste an animated sticker from KLIPY or GIPHY, a temporary file is created and removed after about 5 minutes, or the next time the app starts if you close it
  before.

## FAQ

**The shortcut does nothing.** Another app may be using it. Open StickyPicky from the tray icon and choose a different one in **Settings**.

**The sticker was copied but not pasted.** Windows does not let a normal app type into one running as administrator. Press <kbd>Ctrl</kbd> + <kbd>V</kbd> yourself.

**Why is my GIF not moving in WhatsApp?** WhatsApp for Windows turns a pasted GIF into a still image. StickyPicky cannot change that.

**It says the key is not valid or the limit was reached.** If you added a key, check it on the provider's site. The limit resets with time. If the included key stops working, look for a new version.

**How do I close it completely?** Right-click the tray icon and choose **Quit**.

**Does it replace my clipboard?** Yes. Pasting a sticker replaces what you had copied.

**Which language does the search use?** You can type in any language. GIPHY is told that the search is in the language of the app.

**Does it work on Windows 10, macOS or Linux?** It is made for and tested on Windows 11 only.

## Build from source

You need Node 22, stable Rust and the Visual Studio C++ Build Tools. npm 10 fails to resolve the dependencies, so install with npm 11:

```powershell
git clone https://github.com/felipevogtf/stickypicky.git
cd stickypicky
npx npm@11 ci
npx tauri dev
```

The repository has no KLIPY key: add your own in the app, or set `STICKYPICKY_KLIPY_KEY` before building to include it.

| Command | Purpose |
|---|---|
| `npm start` | Only the panel, in a browser with sample data. Accepts `?state=nokey`, `onekey`, `offline`, `empty` and `nofolder` |
| `scripts\check.ps1` | Format, lint, tests and build. Needs PowerShell 7 |
| `node scripts\licenses.mjs` | Third-party notices for the installer. Run it when dependencies change |
| `npx tauri build` | Installer in `src-tauri\target\release\bundle\nsis` |
| `scripts\msix.ps1` | After the build, the package for Microsoft Store in `src-tauri\target\release\bundle\msix` (needs PowerShell 7.4 and the Windows SDK) |

StickyPicky is built with Rust, Tauri 2 and Angular 21. The background is removed with [U²-Net](https://github.com/xuebinqin/U-2-Net) (Apache 2.0). The structure and the reasons behind it are in [docs/architecture.md](docs/architecture.md).

Bug reports and pull requests are welcome. Please run `scripts\check.ps1` first.

## License

[MIT](LICENSE) © Felipe Vogt.

StickyPicky is an independent project, not affiliated with KLIPY, GIPHY, WhatsApp, Slack, Discord or Microsoft. Stickers and GIFs belong to their owners, and
each provider's terms apply.
