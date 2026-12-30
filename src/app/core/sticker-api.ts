import { Injectable } from '@angular/core';
import { convertFileSrc, invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { toAppError } from './app-error';
import { Backend } from './backend';
import { devBackend } from './dev-backend';
import {
  Favorites,
  Language,
  OnlineSource,
  Provider,
  Settings,
  Sticker,
  StickerPage,
  StickerSource,
  UseMode,
} from './models';

const tauriBackend: Backend = {
  invoke: (command, args) => invoke(command, args),
  listen: (event, handler) => listen(event, () => handler()),
  fileSrc: (path) => convertFileSrc(path),
};

/** Only door to the backend. Every failure is thrown as an `AppError`. */
@Injectable({ providedIn: 'root' })
export class StickerApi {
  private readonly backend = !isTauri() && devBackend ? devBackend : tauriBackend;

  listLocal(query: string) {
    return this.call<Sticker[]>('list_local', { query });
  }
  searchOnline(source: OnlineSource, query: string, page: number, perPage: number) {
    return this.call<StickerPage>('search_online', { source, query, page, perPage });
  }
  listFavorites() {
    return this.call<Favorites>('list_favorites');
  }
  setFavorite(source: StickerSource, id: string, favorite: boolean) {
    return this.call<void>('set_favorite', { source, id, favorite });
  }
  useSticker(source: StickerSource, id: string, mode: UseMode) {
    return this.call<void>('use_sticker', { source, id, mode });
  }
  getSettings() {
    return this.call<Settings>('get_settings');
  }
  setShortcut(shortcut: string) {
    return this.call<Settings>('set_shortcut', { shortcut });
  }
  chooseFolder() {
    return this.call<Settings>('choose_folder');
  }
  setAutostart(enabled: boolean) {
    return this.call<Settings>('set_autostart', { enabled });
  }
  /** An empty key deletes it. */
  setKey(provider: Provider, key: string) {
    return this.call<Settings>('set_key', { provider, key });
  }
  setProvider(provider: Provider) {
    return this.call<Settings>('set_provider', { provider });
  }
  /** `null` follows Windows. */
  setLanguage(language: Language | null) {
    return this.call<Settings>('set_language', { language });
  }
  /** `png` is at most 512 px a side, so it can travel as a plain list. */
  saveSticker(name: string, png: Uint8Array) {
    return this.call<Sticker>('save_sticker', { name, png: Array.from(png) });
  }
  /** The picture without its background, as a PNG of the same size. Send it small. */
  cutOut(png: Uint8Array) {
    return this.call<ArrayBuffer>('cut_out', { png: Array.from(png) });
  }
  /** While true, the panel does not hide when it loses the focus. */
  keepOpen(open: boolean) {
    return this.call<void>('keep_open', { open });
  }
  hidePanel() {
    return this.call<void>('hide_panel');
  }

  onPanelShown(handler: () => void) {
    return this.backend.listen('panel-shown', handler);
  }
  onOpenSettings(handler: () => void) {
    return this.backend.listen('open-settings', handler);
  }

  previewSrc(sticker: Sticker): string {
    return sticker.source === 'local' ? this.backend.fileSrc(sticker.preview) : sticker.preview;
  }

  private async call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    try {
      return (await this.backend.invoke(command, args)) as T;
    } catch (thrown) {
      throw toAppError(thrown);
    }
  }
}
