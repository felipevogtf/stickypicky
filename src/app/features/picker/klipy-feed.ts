import { Injectable, inject, signal } from '@angular/core';
import { AppError, Sticker, StickerPage } from '../../core/models';
import { StickerApi } from '../../core/sticker-api';

export const KLIPY_DEBOUNCE_MS = 400;
export const KLIPY_CACHE_LIMIT = 50;

/** Fewer than two characters means trending. */
export function klipyQuery(raw: string): string {
  const query = raw.trim();
  return query.length < 2 ? '' : query;
}

type Cached = StickerPage & { pages: number };

/**
 * KLIPY results, in the order KLIPY gives them. The session cache holds data only and saves calls:
 * the test key allows 100 per hour.
 */
@Injectable()
export class KlipyFeed {
  private readonly api = inject(StickerApi);
  private readonly cache = new Map<string, Cached>();
  private timer?: ReturnType<typeof setTimeout>;
  private wanted: string | null = null;
  /** Changes with every new query, so late answers are not applied. */
  private generation = 0;

  readonly items = signal<Sticker[]>([]);
  readonly hasNext = signal(false);
  readonly loading = signal(false);
  readonly error = signal<AppError | null>(null);
  readonly shownQuery = signal<string | null>(null);

  search(raw: string): void {
    const query = klipyQuery(raw);
    if (query === this.wanted && !this.error()) return;
    this.wanted = query;
    this.generation++;
    clearTimeout(this.timer);
    this.error.set(null);

    const cached = this.cache.get(query);
    if (cached) {
      this.remember(query, cached);
      this.show(query, cached);
      return;
    }
    this.items.set([]);
    this.hasNext.set(false);
    this.shownQuery.set(null);
    this.loading.set(true);
    this.timer = setTimeout(() => this.fetch(query, 1), query ? KLIPY_DEBOUNCE_MS : 0);
  }

  loadMore(): void {
    if (!this.loading() && this.hasNext() && !this.error()) this.fetchNext();
  }

  retry(): void {
    if (this.wanted === null || this.loading()) return;
    this.error.set(null);
    this.fetchNext();
  }

  setFavorite(id: string, favorite: boolean): void {
    const patch = (items: Sticker[]) =>
      items.map((item) => (item.id === id ? { ...item, favorite } : item));
    for (const entry of this.cache.values()) entry.items = patch(entry.items);
    this.items.update(patch);
  }

  reset(): void {
    this.generation++;
    clearTimeout(this.timer);
    this.cache.clear();
    this.wanted = null;
    this.items.set([]);
    this.hasNext.set(false);
    this.loading.set(false);
    this.error.set(null);
    this.shownQuery.set(null);
  }

  private fetchNext(): void {
    const query = this.wanted!;
    this.loading.set(true);
    void this.fetch(query, (this.cache.get(query)?.pages ?? 0) + 1);
  }

  private async fetch(query: string, page: number): Promise<void> {
    const generation = this.generation;
    try {
      const result = await this.api.searchKlipy(query, page);
      const previous = page > 1 ? (this.cache.get(query)?.items ?? []) : [];
      const entry = {
        items: [...previous, ...result.items],
        hasNext: result.hasNext,
        pages: page,
      };
      // Cached even when stale: the call was already spent.
      this.remember(query, entry);
      if (generation === this.generation) this.show(query, entry);
    } catch (error) {
      if (generation !== this.generation) return;
      this.error.set(error as AppError);
      this.shownQuery.set(query);
      this.loading.set(false);
    }
  }

  private show(query: string, entry: Cached): void {
    this.items.set(entry.items);
    this.hasNext.set(entry.hasNext);
    this.shownQuery.set(query);
    this.loading.set(false);
  }

  private remember(query: string, entry: Cached): void {
    this.cache.delete(query);
    this.cache.set(query, entry);
    if (this.cache.size > KLIPY_CACHE_LIMIT) this.cache.delete(this.cache.keys().next().value!);
  }
}
