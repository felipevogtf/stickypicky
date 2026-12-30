import { Injectable, inject, signal } from '@angular/core';
import { AppError, Language, Provider, Settings } from './models';
import { StickerApi } from './sticker-api';
import { language } from './texts';

@Injectable({ providedIn: 'root' })
export class SettingsStore {
  private readonly api = inject(StickerApi);

  readonly settings = signal<Settings | null>(null);
  readonly error = signal<AppError | null>(null);
  /** Bumped when a key or the language changes, so cached results get dropped. */
  readonly resultsVersion = signal(0);

  async load(): Promise<void> {
    try {
      this.apply(await this.api.getSettings());
    } catch (error) {
      this.error.set(error as AppError);
    }
  }

  apply(settings: Settings): void {
    this.settings.set(settings);
    language.set(settings.language);
    this.error.set(null);
  }

  async chooseFolder(): Promise<void> {
    this.apply(await this.api.chooseFolder());
  }

  async setKey(provider: Provider, key: string): Promise<void> {
    this.apply(await this.api.setKey(provider, key));
    this.resultsVersion.update((version) => version + 1);
  }

  async setProvider(provider: Provider): Promise<void> {
    this.apply(await this.api.setProvider(provider));
  }

  /** `null` follows Windows. */
  async setLanguage(choice: Language | null): Promise<void> {
    const before = language();
    this.apply(await this.api.setLanguage(choice));
    if (language() !== before) this.resultsVersion.update((version) => version + 1);
  }
}
