/** `klipy` is a KLIPY sticker. */
export type StickerSource = 'local' | 'klipy' | 'klipyGif';
export type KlipySource = Exclude<StickerSource, 'local'>;
export type UseMode = 'paste' | 'copy';

export interface Sticker {
  source: StickerSource;
  id: string;
  title: string;
  /** Absolute path for local stickers, https URL for KLIPY ones. */
  preview: string;
  favorite: boolean;
}

export interface StickerPage {
  items: Sticker[];
  hasNext: boolean;
}

export interface Favorites {
  local: Sticker[];
  klipy: Sticker[];
  klipyGifs: Sticker[];
  /** Set when those favorites could not be loaded; the others are still returned. */
  klipyError: AppError | null;
  klipyGifsError: AppError | null;
}

export interface Settings {
  shortcut: string;
  /** Set when the saved shortcut could not be registered. */
  shortcutError: AppError | null;
  folder: string | null;
  autostart: boolean;
  hasKlipyKey: boolean;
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
