import { inject, signal } from '@angular/core';
import { AppError, OnlineSource, Sticker, StickerPage } from '../../core/models';
import { StickerApi } from '../../core/sticker-api';

export const ONLINE_DEBOUNCE_MS = 400;
export const ONLINE_CACHE_LIMIT = 50;
export const ONLINE_CACHE_TTL_MS = 60 * 60 * 1000;

/** Fewer than two characters means trending. */
export function onlineQuery(raw: string): string {
  const query = raw.trim();
  return query.length < 2 ? '' : query;
}

type Cached = StickerPage & { pages: number; at: number };

/**
 * Results of one online source, in the order it gives them. The session cache holds data only and
 * saves calls: KLIPY's test key allows 100 per hour. GIPHY forbids caching, so the picker resets its
 * feeds on every opening. One per view, each with its own cache; create it in an injection context.
 */
export class OnlineFeed {
  private readonly api = inject(StickerApi);
  private readonly cache = new Map<string, Cached>();
  private timer?: ReturnType<typeof setTimeout>;
  private wanted: string | null = null;
  private readonly inFlight = new Set<string>();
  /** Changes on reset, so answers from before it are dropped. */
  private epoch = 0;

  readonly items = signal<Sticker[]>([]);
  readonly hasNext = signal(false);
  readonly loading = signal(false);
  readonly error = signal<AppError | null>(null);
  readonly shownQuery = signal<string | null>(null);

  constructor(
    readonly source: OnlineSource,
    private readonly perPage: number,
  ) {}

  search(raw: string): void {
    const query = onlineQuery(raw);
    const cached = this.cache.get(query);
    const expired = !!cached && !this.isFresh(cached);
    if (query === this.wanted && !this.error() && !expired) return;
    this.wanted = query;
    clearTimeout(this.timer);
    this.error.set(null);

    if (cached && !expired) {
      this.remember(query, cached);
      this.show(query, cached);
      return;
    }
    this.cache.delete(query);
    this.items.set([]);
    this.hasNext.set(false);
    this.shownQuery.set(null);
    this.loading.set(true);
    this.timer = setTimeout(
      () => {
        // An earlier request for this query may have answered during the debounce.
        if (!this.cache.has(query)) void this.fetch(query, 1);
      },
      query ? ONLINE_DEBOUNCE_MS : 0,
    );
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
    this.epoch++;
    this.inFlight.clear();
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
    const request = `${page}:${query}`;
    // Already asked: that answer is applied when it arrives.
    if (this.inFlight.has(request)) return;
    this.inFlight.add(request);
    const epoch = this.epoch;
    try {
      const result = await this.api.searchOnline(this.source, query, page, this.perPage);
      if (epoch !== this.epoch) return;
      const previous = this.cache.get(query);
      if (page > 1 && previous?.pages !== page - 1) {
        if (query === this.wanted) this.loading.set(false);
        return;
      }
      const before = page > 1 ? previous : undefined;
      const entry = {
        items: [...(before?.items ?? []), ...result.items],
        hasNext: result.hasNext,
        pages: page,
        at: before?.at ?? Date.now(),
      };
      // Cached even when no longer wanted: the call was already spent.
      this.remember(query, entry);
      if (query === this.wanted) this.show(query, entry);
    } catch (error) {
      if (epoch !== this.epoch || query !== this.wanted) return;
      this.error.set(error as AppError);
      this.shownQuery.set(query);
      this.loading.set(false);
    } finally {
      if (epoch === this.epoch) this.inFlight.delete(request);
    }
  }

  private isFresh(entry: Cached): boolean {
    return Date.now() - entry.at < ONLINE_CACHE_TTL_MS;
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
    if (this.cache.size > ONLINE_CACHE_LIMIT) this.cache.delete(this.cache.keys().next().value!);
  }
}
