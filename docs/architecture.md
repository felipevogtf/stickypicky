# Architecture

Tauri 2. Rust does everything that touches the system; Angular draws the panel. The panel never touches the disk, the network or the clipboard: it asks through
the commands in `src-tauri/src/commands.rs`. The one exception is previews: the panel loads them from the provider's image servers allowed by the content security policy, or from your folder through Tauri's asset
protocol.

| Folder | Responsibility | Must not use |
|---|---|---|
| `src-tauri/src/domain` | Types, errors and paste rules | Tauri, Windows, network, disk |
| `src-tauri/src/providers` | Where stickers come from: local folder, KLIPY and GIPHY. `web.rs` is what the last two share | Tauri, window, clipboard |
| `src-tauri/src/storage` | Settings, favorites and keys | Tauri |
| `src-tauri/src/platform` | Shortcut, window, focus, clipboard, pasting, tray, start with Windows, accent color, language of Windows and background removal | `providers`, `storage` |
| `src-tauri/src/commands.rs` | Joins everything; the only part the panel can see | |
| `src/app/core` | Command client, types and the texts in both languages | `features` |
| `src/app/features/*` | Screens | Another `feature`, `@tauri-apps/api` directly |

## Contract

Types live in `src/app/core/models.ts` and are serialized in camelCase. Commands fail with `AppError { code, message }`.

| Command | Arguments | Returns |
|---|---|---|
| `list_local` | `query` | `Sticker[]` |
| `search_online` | `source`: `klipy` or `giphy` (stickers), `klipyGif` or `giphyGif`; `query` (empty = trending); `page` from 1; `perPage` from 8 (KLIPY) or 1 (GIPHY) to 50 | `StickerPage` |
| `list_favorites` | | `Favorites`: the local ones and, for each online source with favorites, its items or its error |
| `set_favorite` | `source`, `id`, `favorite` | |
| `use_sticker` | `source`, `id`, `mode`: `paste` or `copy` | |
| `get_settings` | | `Settings` |
| `set_shortcut` | `shortcut` | `Settings` |
| `choose_folder` | | `Settings` (unchanged if cancelled) |
| `set_autostart` | `enabled` | `Settings` |
| `set_language` | `language`: `es`, `en` or null (automatic) | `Settings` |
| `set_key` | `provider`: `klipy` or `giphy`, `key` (empty = delete it) | `Settings` |
| `set_provider` | `provider` | `Settings` |
| `save_sticker` | `name`, `png` | The new `Sticker` |
| `cut_out` | `png`: the picture shrunk to 320 x 320, opaque | A PNG of the same size with the background transparent |
| `keep_open` | `open` | |
| `hide_panel` | | |

Events from Rust to the panel: `panel-shown` (go back to a home without a search, focus the search box and reload) and `open-settings`.

## Decisions

- **`use_sticker` takes an identifier, not a URL or a path.** The panel cannot make Rust download or open anything it wants.
- **Paste order:** copy, hide the panel, give focus back, check it, and only then send `Ctrl + V`. If focus did not return, the panel comes back with the
  `copiedOnly` error, without emitting `panel-shown`, to avoid reloading. The same happens if the target app runs as administrator, because Windows drops the
  keys silently. `Enter` is never sent.
- **A sticker is only delivered in the same panel opening where it was chosen.** If the panel is closed, opened again or another sticker is chosen during the
  download, nothing is copied or pasted. The last choice always wins.
- **Focus does not leave the panel while `Enter` or the mouse button is held:** a repeated `Enter` would reach the chat and send the message. It waits up to 1 s;
  if still held, `copiedOnly` with the panel in view.
- **The global shortcut needs `Win` or `Alt`, or `Ctrl` with `Shift`.** `Ctrl` with a single key would break the shortcuts of every app, including paste.
- **Still images over 40 megapixels are rejected** before decoding, and EXIF orientation is respected.
- **Settings and favorites** are `settings.json` and `favorites.json` in the app's configuration folder. They are written atomically; a damaged file is renamed to
  `.bak`. If saving fails, the command fails and memory keeps what is on disk.
- **Still image:** copied as `PNG` and `CF_DIBV5`. **Animated:** as a file (`CF_HDROP`), because a bitmap has no frames.
- **KLIPY forbids storing copies, and reordering, filtering or mixing its results.** Favorites save only the identifier, its grids are separate, and the
  temporary file used to paste an animation is removed on its own. On the home tab each catalog has its section and is requested with `perPage` 8, exactly what is
  shown, so nothing KLIPY returns is cut. Rules: https://docs.klipy.com/integration-requirements
- **GIPHY also forbids storing its responses.** The panel forgets them at every opening, and Rust only knows the last list of each catalog, to paste without another
  call. Its favorites are requested every time. Rules: https://developers.giphy.com/docs/api/#best-practices
- **The WebView is private (`incognito`),** so previews stay in memory and are not kept in a disk cache.
- **One provider at a time, except in favorites,** where each one has its own section. Both forbid mixing results in the same grid, and asking both would spend twice the calls. `Settings.provider` is the one in use: the
  chosen one, unless only the other has a key.
- **The published app carries a KLIPY key,** set when it is built with `STICKYPICKY_KLIPY_KEY` (a GitHub Actions secret). Anyone can extract it from the program, as from any app without a
  server. The user's own key wins over it. `hasKlipyKey` means there is one to use, and `ownKlipyKey` that the user saved it.
- **The background is removed with Windows ML,** which comes with Windows, and U2NetP, a 4.4 MB model. It is loaded for each picture, about 0.3 s, and released. The panel sends a small copy and uses
  the answer as a mask, so the picture keeps its detail.
- **A saved sticker never replaces a file.** Rust cleans the name and checks the PNG, because the panel is not trusted. A repeated name gets a number.
- **The panel stays open while a sticker is being made** (`keep_open`), because dragging a picture takes the focus away. The shortcut still hides and shows it, with the picture kept.
- **The accent color comes from Rust** (`Settings.accent`, read at each opening), because the WebView always answers blue to CSS `AccentColor`. Light and dark need nothing: `prefers-color-scheme` follows the
  app mode of Windows.
- **Two packages, one program.** The installer goes to GitHub Releases. `scripts/msix.ps1` packs the same program for Microsoft Store, which signs it and only takes versions from 1.0.0. There, starting with
  Windows is a startup task of `src-tauri/msix/AppxManifest.xml`, because Windows ignores the registry entry of a packaged app; once the user turns it off in Windows, only the user can turn it on again. Its
  settings live in a folder of the package, deleted when it is uninstalled. The temporary folder is the normal one, so other apps can read the animations.
- **Two languages, chosen while running.** Rust decides: the saved one or, in automatic, Spanish if Windows is in Spanish and English otherwise. It writes its errors, the tray menu and the folder
  dialog; the panel has its texts in `src/app/core/texts.ts`. Changing it asks the providers again, because GIPHY answers by language.
- **`dragDropEnabled` is off** because Windows otherwise keeps dropped files from the page. The panel refuses files dropped outside the maker.
- **The user's keys** live in Windows Credential Manager. Keys travel in each API's URL, so no error or log may include the URL.
- **While the panel is hidden, WebView2 is suspended** and set to low memory use (`platform/window.rs`). Otherwise animations would keep using the CPU.

With `STICKYPICKY_TRACE=1`, the development version prints how long the panel took to open.
