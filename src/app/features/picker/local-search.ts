import { Injectable, inject, signal } from '@angular/core';
import { AppError, Sticker } from '../../core/models';
import { StickerApi } from '../../core/sticker-api';

export const LOCAL_DEBOUNCE_MS = 100;

/** Debounced search over the local folder; only the latest request is applied. */
@Injectable()
export class LocalSearch {
  private readonly api = inject(StickerApi);
  private timer?: ReturnType<typeof setTimeout>;
  private latest = 0;

  readonly items = signal<Sticker[]>([]);
  readonly error = signal<AppError | null>(null);
  /** Query that `items` / `error` belong to; null until the first answer. */
  readonly shownQuery = signal<string | null>(null);

  load(query: string, delay = 0): void {
    const request = ++this.latest;
    clearTimeout(this.timer);
    this.timer = setTimeout(async () => {
      try {
        const items = await this.api.listLocal(query);
        if (request !== this.latest) return;
        this.items.set(items);
        this.error.set(null);
      } catch (error) {
        if (request !== this.latest) return;
        this.items.set([]);
        this.error.set(error as AppError);
      }
      this.shownQuery.set(query);
    }, delay);
  }
}
