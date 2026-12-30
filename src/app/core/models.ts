export type Provider = 'klipy' | 'giphy';
export type Language = 'es' | 'en';
/** `klipy` is a KLIPY sticker, `giphy` a GIPHY one. */
export type StickerSource = 'local' | 'klipy' | 'klipyGif' | 'giphy' | 'giphyGif';
export type OnlineSource = Exclude<StickerSource, 'local'>;
export type UseMode = 'paste' | 'copy';

export interface Sticker {
  source: StickerSource;
  id: string;
  title: string;
  /** Absolute path for local stickers, https URL for online ones. */
  preview: string;
  favorite: boolean;
}

export interface StickerPage {
  items: Sticker[];
  hasNext: boolean;
}

export interface Favorites {
  local: Sticker[];
  /** In display order, only the sources that have favorites or an error. */
  online: OnlineFavorites[];
}

export interface OnlineFavorites {
  source: OnlineSource;
  items: Sticker[];
  /** Set when these favorites could not be loaded; the others are still returned. */
  error: AppError | null;
}

export interface Settings {
  shortcut: string;
  /** Set when the saved shortcut could not be registered. */
  shortcutError: AppError | null;
  folder: string | null;
  autostart: boolean;
  /** The user's own or the included one. */
  hasKlipyKey: boolean;
  hasGiphyKey: boolean;
  ownKlipyKey: boolean;
  /** The accent color of Windows, as `#rrggbb`. */
  accent: string;
  /** The one to use: the saved choice if it has a key, else the other one with a key. */
  provider: Provider;
  /** The one in use. */
  language: Language;
  /** `null` follows Windows. */
  languageChoice: Language | null;
  version: string;
}

export type AppErrorCode =
  | 'noKey'
  | 'invalidKey'
  | 'rateLimited'
  | 'offline'
  | 'notFound'
  | 'folderMissing'
  | 'copiedOnly'
  | 'shortcutTaken'
  | 'invalidShortcut'
  | 'unexpected';

export interface AppError {
  code: AppErrorCode;
  message: string;
}
