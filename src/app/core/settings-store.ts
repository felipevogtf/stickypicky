import { Injectable, inject, signal } from '@angular/core';
import { AppError, Provider, Settings } from './models';
import { StickerApi } from './sticker-api';

@Injectable({ providedIn: 'root' })
export class SettingsStore {
  private readonly api = inject(StickerApi);

  readonly settings = signal<Settings | null>(null);
  readonly error = signal<AppError | null>(null);
  /** Bumped whenever a key is saved or deleted, so cached results get dropped. */
  readonly keyVersion = signal(0);

  async load(): Promise<void> {
    try {
      this.apply(await this.api.getSettings());
    } catch (error) {
      this.error.set(error as AppError);
    }
  }

  apply(settings: Settings): void {
    this.settings.set(settings);
    this.error.set(null);
  }

  async chooseFolder(): Promise<void> {
    this.apply(await this.api.chooseFolder());
  }

  async setKey(provider: Provider, key: string): Promise<void> {
    this.apply(await this.api.setKey(provider, key));
    this.keyVersion.update((version) => version + 1);
  }

  async setProvider(provider: Provider): Promise<void> {
    this.apply(await this.api.setProvider(provider));
  }
}
