import { TestBed } from '@angular/core/testing';
import { StickerPage } from '../../core/models';
import { StickerApi } from '../../core/sticker-api';
import {
  KLIPY_CACHE_LIMIT,
  KLIPY_CACHE_TTL_MS,
  KLIPY_DEBOUNCE_MS,
  KlipyFeed,
  klipyQuery,
} from './klipy-feed';

const page = (id: string, hasNext = false): StickerPage => ({
  items: [{ source: 'klipy', id, title: id, preview: id, favorite: false }],
  hasNext,
});

describe('KlipyFeed', () => {
  const searchKlipy = vi.fn<StickerApi['searchKlipy']>();
  let feed: KlipyFeed;
  const ids = () => feed.items().map((item) => item.id);
  const wait = () => vi.advanceTimersByTimeAsync(KLIPY_DEBOUNCE_MS);

  beforeEach(() => {
    vi.useFakeTimers();
    searchKlipy
      .mockReset()
      .mockImplementation(async (_source, query, number) => page(`${query}${number}`));
    TestBed.configureTestingModule({
      providers: [{ provide: StickerApi, useValue: { searchKlipy } }],
    });
    feed = TestBed.runInInjectionContext(() => new KlipyFeed('klipy', 24));
  });
  afterEach(() => vi.useRealTimers());

  it('treats fewer than two characters as trending', () => {
    expect(klipyQuery(' a ')).toBe('');
    expect(klipyQuery(' ab ')).toBe('ab');
  });

  it('debounces typing into one call', async () => {
    feed.search('ca');
    await vi.advanceTimersByTimeAsync(KLIPY_DEBOUNCE_MS - 1);
    feed.search('cat');
    await wait();
    expect(searchKlipy.mock.calls).toEqual([['klipy', 'cat', 1, 24]]);
    expect(ids()).toEqual(['cat1']);
  });

  it('never lets a late answer overwrite a newer one', async () => {
    const resolve: Record<string, (value: StickerPage) => void> = {};
    searchKlipy.mockImplementation(
      (_source, query) => new Promise((done) => (resolve[query] = done)),
    );
    feed.search('old');
    await wait();
    feed.search('new');
    await wait();
    resolve['new'](page('new'));
    resolve['old'](page('old'));
    await wait();
    expect(ids()).toEqual(['new']);
    expect(feed.loading()).toBe(false);
  });

  it('reuses cached queries, including their extra pages', async () => {
    searchKlipy.mockImplementation(async (_source, query, number) =>
      page(`${query}${number}`, true),
    );
    feed.search('');
    await wait();
    feed.loadMore();
    await wait();
    feed.search('cat');
    await wait();
    feed.search('');
    expect(ids()).toEqual(['1', '2']);
    feed.search('');
    expect(searchKlipy).toHaveBeenCalledTimes(3);
  });

  it('bounds the cache', async () => {
    for (let i = 0; i <= KLIPY_CACHE_LIMIT; i++) {
      feed.search(`q${i}`);
      await wait();
    }
    feed.search('q0');
    await wait();
    expect(searchKlipy).toHaveBeenCalledTimes(KLIPY_CACHE_LIMIT + 2);
  });

  it('asks for a pending page only once and appends it once', async () => {
    searchKlipy.mockImplementation(async (_source, query, number) =>
      page(`${query}${number}`, true),
    );
    feed.search('');
    await wait();
    let answer!: (value: StickerPage) => void;
    searchKlipy.mockImplementationOnce(() => new Promise((done) => (answer = done)));
    feed.loadMore();
    feed.search('cat');
    await wait();
    feed.search('');
    feed.loadMore();
    answer(page('2'));
    await wait();
    expect(ids()).toEqual(['1', '2']);
    expect(searchKlipy).toHaveBeenCalledTimes(3);
  });

  it('asks again once an entry is an hour old', async () => {
    feed.search('');
    await wait();
    await vi.advanceTimersByTimeAsync(KLIPY_CACHE_TTL_MS);
    feed.search('');
    await wait();
    expect(searchKlipy).toHaveBeenCalledTimes(2);
    expect(ids()).toEqual(['1']);
  });

  it('retries after an error', async () => {
    searchKlipy.mockRejectedValueOnce({ code: 'offline', message: '' });
    feed.search('');
    await wait();
    expect(feed.error()?.code).toBe('offline');
    feed.retry();
    await wait();
    expect(feed.error()).toBeNull();
    expect(ids()).toEqual(['1']);
  });
});
