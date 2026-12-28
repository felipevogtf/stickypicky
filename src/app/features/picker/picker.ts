import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { errorText } from '../../core/app-error';
import {
  AppError,
  Favorites,
  KlipySource,
  Sticker,
  StickerSource,
  UseMode,
} from '../../core/models';
import { SettingsStore } from '../../core/settings-store';
import { StickerApi } from '../../core/sticker-api';
import { ArrowKey, moveActive, toRows } from './grid-navigation';
import { KlipyFeed, klipyQuery } from './klipy-feed';
import { LOCAL_DEBOUNCE_MS, LocalSearch } from './local-search';
import { Action, COLUMNS, GRID_ID, Section, StickerGrid, cellId, stickerKey } from './sticker-grid';

type Tab = 'home' | 'mine' | 'stickers' | 'gifs' | 'favorites';

/** What fills the area instead of (or above) the grid, or of one of its sections. */
interface Status {
  text: string;
  action?: Action;
}

const NOTICE_MS = 6000;
export const PREPARING_MS = 300;
const GIF_COLUMNS = 3;
/** Two rows. KLIPY forbids cutting its results, so this is also what home asks it for. */
const HOME_SIZE = 2 * COLUMNS;
const TAB_SIZE = 24;
const FAVORITES_LIST = { local: 'local', klipy: 'klipy', klipyGif: 'klipyGifs' } as const;

/** Same folding as the local search in Rust: no accents, no case. */
const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function matches(sticker: Sticker, words: string[]): boolean {
  const subfolder = sticker.id.slice(0, Math.max(sticker.id.lastIndexOf('/'), 0));
  const text = fold(`${sticker.title} ${subfolder}`);
  return words.every((word) => text.includes(word));
}

const isKeyError = (error: AppError | null) =>
  error?.code === 'noKey' || error?.code === 'invalidKey';

/** Nothing to show yet: an answer is on its way. */
const awaiting = (feed: KlipyFeed) =>
  !feed.items().length && (feed.loading() || feed.shownQuery() === null);

@Component({
  selector: 'app-picker',
  imports: [StickerGrid],
  providers: [LocalSearch],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './picker.html',
  styleUrl: './picker.scss',
  host: { '(keydown)': 'onKeydown($event)' },
})
export class Picker {
  private readonly api = inject(StickerApi);
  private readonly store = inject(SettingsStore);
  private readonly local = inject(LocalSearch);
  private readonly homeStickers = new KlipyFeed('klipy', HOME_SIZE);
  private readonly homeGifs = new KlipyFeed('klipyGif', HOME_SIZE);
  private readonly stickerFeed = new KlipyFeed('klipy', TAB_SIZE);
  private readonly gifFeed = new KlipyFeed('klipyGif', TAB_SIZE);
  private readonly feeds = [this.homeStickers, this.homeGifs, this.stickerFeed, this.gifFeed];

  readonly settingsRequested = output<void>();

  private readonly searchBox = viewChild.required<ElementRef<HTMLInputElement>>('search');
  private readonly grid = viewChild(StickerGrid);
  private readonly results = viewChild.required<ElementRef<HTMLElement>>('results');

  protected readonly tabs: { id: Tab; label: string; icon: string; placeholder: string }[] = [
    {
      id: 'home',
      label: 'Inicio',
      icon: 'M4 11l8-7 8 7v8a1.5 1.5 0 0 1-1.5 1.5H15v-6H9v6H5.5A1.5 1.5 0 0 1 4 19z',
      placeholder: 'Buscar en tus stickers y en KLIPY',
    },
    {
      id: 'mine',
      label: 'Míos',
      icon: 'M3.5 7A1.5 1.5 0 0 1 5 5.5h4.5l2 2.5H19A1.5 1.5 0 0 1 20.5 9.5V17a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 17z',
      placeholder: 'Buscar en tus stickers',
    },
    {
      id: 'stickers',
      label: 'Stickers',
      icon: 'M20 13V7a3 3 0 0 0-3-3H7a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h6zm0 0h-4a3 3 0 0 0-3 3v4M8.5 9.5v.5m7-.5v.5M8.5 13.5c.7 1 1.700 1.5 3 1.5',
      placeholder: 'Buscar stickers en KLIPY',
    },
    {
      id: 'gifs',
      label: 'GIF',
      icon: 'M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm4.5 5.5A2 2 0 1 0 10 13H8.5m4-3.5v5m5-5h-2.5v5m0-2.5h2',
      placeholder: 'Buscar GIF en KLIPY',
    },
    {
      id: 'favorites',
      label: 'Favoritos',
      icon: 'M12 3.500l2.600 5.400 5.900.8-4.300 4.100 1.100 5.900-5.300-2.900-5.300 2.900 1.100-5.900-4.300-4.100 5.900-.8z',
      placeholder: 'Filtrar tus favoritos',
    },
  ];
  protected readonly gridId = GRID_ID;
  protected readonly tab = signal<Tab>('home');
  protected readonly query = signal('');
  /** The highlighted sticker, so that results arriving above it do not move the highlight. */
  private readonly selected = signal<{ key: string; index: number } | null>(null);
  protected readonly notice = signal('');
  private readonly favorites = signal<Favorites | null>(null);
  private noticeTimer?: ReturnType<typeof setTimeout>;
  private favoritesRequest = 0;
  private useRequest = 0;
  private preparingTimer?: ReturnType<typeof setTimeout>;
  protected readonly preparing = signal(false);

  private readonly folder = computed(() => this.store.settings()?.folder);
  protected readonly placeholder = computed(() =>
    this.tab() === 'home' && !this.folder()
      ? 'Buscar en KLIPY'
      : this.tabs.find((tab) => tab.id === this.tab())!.placeholder,
  );
  private readonly hasKey = computed(() => this.store.settings()?.hasKlipyKey);

  protected readonly sections = computed<Section[]>(() => {
    switch (this.tab()) {
      case 'home':
        return this.homeSections();
      case 'mine':
        return this.folder()
          ? [
              {
                key: 'local',
                columns: COLUMNS,
                items: this.local.items(),
                pending: this.localPending(),
              },
            ]
          : [];
      case 'stickers':
        return this.feedSections(this.stickerFeed, 'klipy', COLUMNS);
      case 'gifs':
        return this.feedSections(this.gifFeed, 'klipyGif', GIF_COLUMNS);
      case 'favorites':
        return this.favoriteSections();
    }
  });

  private readonly stickers = computed(() => this.sections().flatMap((section) => section.items));
  protected readonly active = computed(() => {
    const selected = this.selected();
    if (!selected) return -1;
    const stickers = this.stickers();
    const at = stickers[selected.index];
    // The index is tried first: KLIPY pages may repeat a sticker.
    return at && stickerKey(at) === selected.key
      ? selected.index
      : stickers.findIndex((sticker) => stickerKey(sticker) === selected.key);
  });
  protected readonly activeId = computed(() => (this.active() < 0 ? null : cellId(this.active())));

  protected readonly loading = computed(() => {
    const tab = this.tab();
    if (tab === 'favorites') return this.favorites() === null;
    if (!this.store.settings()) return !this.store.error();
    switch (tab) {
      // Each of its sections loads on its own.
      case 'home':
        return false;
      case 'mine':
        return !!this.folder() && this.local.shownQuery() === null;
      case 'stickers':
      case 'gifs': {
        const feed = tab === 'gifs' ? this.gifFeed : this.stickerFeed;
        return !!this.hasKey() && feed.loading() && feed.items().length === 0;
      }
    }
  });

  protected readonly status = computed<Status | null>(() => {
    if (this.loading()) return null;
    if (!this.store.settings() && this.tab() !== 'favorites') {
      return this.failure(this.store.error()!, () => void this.store.load());
    }
    switch (this.tab()) {
      case 'home':
        return null;
      case 'mine':
        return this.mineStatus();
      case 'stickers':
        return this.exploreStatus(this.stickerFeed);
      case 'gifs':
        return this.exploreStatus(this.gifFeed);
      case 'favorites':
        return this.sections().length
          ? null
          : { text: 'Todavía no tienes favoritos. Márcalos con la estrella o con Ctrl + D.' };
    }
  });

  /** A new list starts again from the first rendered page. */
  protected readonly listKey = computed(() => `${this.tab()}|${this.query()}`);

  protected readonly announcement = computed(() => {
    if (this.preparing()) return 'Preparando…';
    if (this.notice()) return this.notice();
    if (this.loading()) return '';
    const status = this.status();
    if (status) return status.text;
    if (this.tab() === 'home') return this.homeAnnouncement();
    const count = this.stickers().length;
    if (this.tab() === 'gifs') return `${count} GIF`;
    return count === 1 ? '1 sticker' : `${count} stickers`;
  });

  constructor() {
    effect(() => {
      this.store.keyVersion();
      untracked(() => this.feeds.forEach((feed) => feed.reset()));
    });
    effect(() => {
      this.tab();
      this.query();
      this.folder();
      this.hasKey();
      this.store.keyVersion();
      untracked(() => this.refresh(LOCAL_DEBOUNCE_MS));
    });
    effect(() => {
      if (this.tab() === 'favorites') {
        this.store.keyVersion();
        untracked(() => void this.loadFavorites());
      }
    });

    afterNextRender(() => this.focusSearch());
    // Every opening starts clean on home; what was already loaded is reused.
    const unlisten = this.api.onPanelShown(() => {
      // Rust dropped whatever was still being prepared: its answer says nothing about this opening.
      this.useRequest++;
      this.selectTab('home');
      this.query.set('');
      this.stopPreparing();
      this.grid()?.retryImages();
      void this.store.load();
      this.refresh();
    });
    inject(DestroyRef).onDestroy(() => void unlisten.then((stop) => stop()));
  }

  focusSearch(): void {
    const box = this.searchBox().nativeElement;
    box.focus();
    box.select();
  }

  protected onInput(value: string): void {
    this.query.set(value);
    this.selected.set(null);
    this.notice.set('');
  }

  protected selectTab(tab: Tab): void {
    this.tab.set(tab);
    this.results().nativeElement.scrollTop = 0;
    this.selected.set(null);
    this.notice.set('');
  }

  protected openSettings(): void {
    this.settingsRequested.emit();
  }

  protected onTabsKeydown(event: KeyboardEvent): void {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    this.stepTab(step);
    const list = event.currentTarget as HTMLElement;
    list.querySelector<HTMLElement>(`#tab-${this.tab()}`)?.focus();
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (this.query()) {
        this.onInput('');
        this.focusSearch();
      } else {
        this.api.hidePanel().catch((error) => this.report(error));
      }
    } else if (event.key === 'Tab' && event.ctrlKey) {
      event.preventDefault();
      this.stepTab(event.shiftKey ? -1 : 1);
      this.focusSearch();
    } else if (event.target === this.searchBox().nativeElement) {
      this.onSearchKeydown(event);
    }
  }

  private onSearchKeydown(event: KeyboardEvent): void {
    const active = this.active();
    if (event.key === 'Enter') {
      event.preventDefault();
      // With nothing highlighted, Enter takes the first result.
      const sticker = active >= 0 ? this.stickers()[active] : this.firstResult();
      if (sticker && !event.repeat) {
        void this.use(sticker, event.ctrlKey ? 'copy' : 'paste');
      }
    } else if (event.ctrlKey && event.key.toLowerCase() === 'd') {
      event.preventDefault();
      const sticker = this.stickers()[active];
      if (sticker && !event.repeat) void this.toggleFavorite(sticker);
    } else if ((event.key === 'Home' || event.key === 'End') && active >= 0) {
      event.preventDefault();
      this.select(event.key === 'Home' ? 0 : this.stickers().length - 1);
    } else if (event.key.startsWith('Arrow')) {
      const horizontal = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
      const modified = event.ctrlKey || event.shiftKey || event.altKey || event.metaKey;
      if (modified || (horizontal && active < 0 && this.query())) return;
      event.preventDefault();
      const rows = this.sections().flatMap((section) =>
        toRows(section.items, section.columns).map((row) => row.length),
      );
      this.select(moveActive(rows, active, event.key as ArrowKey));
    }
  }

  private select(index: number): void {
    const sticker = this.stickers()[index];
    this.selected.set(sticker ? { key: stickerKey(sticker), index } : null);
  }

  /** None while a section before it has yet to answer the typed text. */
  private firstResult(): Sticker | undefined {
    const section = this.sections().find((section) => section.pending || section.items.length);
    return section?.pending ? undefined : section?.items[0];
  }

  protected onScroll(event: Event): void {
    const area = event.target as HTMLElement;
    // Going back to the top on a new tab is not asking for more.
    if (area.scrollTop === 0) return;
    const nearEnd = area.scrollHeight - area.scrollTop - area.clientHeight < 200;
    if (!nearEnd) return;
    this.grid()?.showMore();
    if (this.tab() === 'stickers') this.stickerFeed.loadMore();
    else if (this.tab() === 'gifs') this.gifFeed.loadMore();
  }

  /** A newer choice replaces the pending one, so only the latest call may change the state. */
  protected async use(sticker: Sticker, mode: UseMode): Promise<void> {
    const request = ++this.useRequest;
    this.notice.set('');
    this.stopPreparing();
    this.preparingTimer = setTimeout(() => this.preparing.set(true), PREPARING_MS);
    try {
      await this.api.useSticker(sticker.source, sticker.id, mode);
      if (request === this.useRequest && mode === 'copy') this.showNotice('Copiado');
    } catch (error) {
      if (request === this.useRequest) this.report(error);
    } finally {
      if (request === this.useRequest) this.stopPreparing();
    }
  }

  private stopPreparing(): void {
    clearTimeout(this.preparingTimer);
    this.preparing.set(false);
  }

  protected async toggleFavorite(sticker: Sticker): Promise<void> {
    const favorite = !sticker.favorite;
    try {
      await this.api.setFavorite(sticker.source, sticker.id, favorite);
    } catch (error) {
      this.report(error);
      return;
    }
    const key = stickerKey(sticker);
    if (sticker.source === 'local') {
      this.local.items.update((items) =>
        items.map((item) => (stickerKey(item) === key ? { ...item, favorite } : item)),
      );
    } else {
      // A feed holds one source only, so the id is enough inside it.
      for (const feed of this.feeds) {
        if (feed.source === sticker.source) feed.setFavorite(sticker.id, favorite);
      }
    }
    if (!favorite) this.removeFavorite(sticker);
    this.showNotice(favorite ? 'Añadido a favoritos' : 'Quitado de favoritos');
  }

  private removeFavorite(sticker: Sticker): void {
    const list = FAVORITES_LIST[sticker.source];
    const key = stickerKey(sticker);
    // In favorites the highlight stays in place, on the sticker that takes the removed one's spot.
    const index = this.active();
    const highlighted = this.tab() === 'favorites' && this.selected()?.key === key;
    this.favorites.update(
      (all) => all && { ...all, [list]: all[list].filter((item) => stickerKey(item) !== key) },
    );
    if (highlighted) this.select(Math.min(index, this.stickers().length - 1));
  }

  private stepTab(step: number): void {
    const index = this.tabs.findIndex((tab) => tab.id === this.tab());
    this.selectTab(this.tabs[(index + step + this.tabs.length) % this.tabs.length].id);
  }

  private openFromHome(tab: Tab): void {
    this.selectTab(tab);
    this.focusSearch();
  }

  /** Reloads the sources behind the visible tab, and only those: KLIPY calls are limited. */
  private refresh(localDelay = 0): void {
    const tab = this.tab();
    if ((tab === 'home' || tab === 'mine') && this.folder()) this.loadLocal(localDelay);
    if (!this.hasKey()) return;
    const feeds = {
      home: [this.homeStickers, this.homeGifs],
      mine: [],
      stickers: [this.stickerFeed],
      gifs: [this.gifFeed],
      favorites: [],
    }[tab];
    for (const feed of feeds) feed.search(this.query());
  }

  private loadLocal(delay = 0): void {
    const query = this.query().trim();
    this.local.load(query, query === this.local.shownQuery() ? 0 : delay);
  }

  private async loadFavorites(): Promise<void> {
    const request = ++this.favoritesRequest;
    let result: Favorites;
    try {
      result = await this.api.listFavorites();
    } catch (error) {
      this.report(error);
      result = { local: [], klipy: [], klipyGifs: [], klipyError: null, klipyGifsError: null };
    }
    if (request === this.favoritesRequest) this.favorites.set(result);
  }

  private favoriteSections(): Section[] {
    const all = this.favorites();
    if (!all) return [];
    const words = fold(this.query()).split(/\s+/).filter(Boolean);
    // Only local favorites are filtered: KLIPY forbids filtering its results.
    const local = all.local.filter((sticker) => matches(sticker, words));
    const sections: Section[] = [];
    if (local.length) {
      sections.push({ key: 'local', heading: 'Míos', columns: COLUMNS, items: local });
    }
    if (all.klipy.length || all.klipyError) {
      sections.push({
        key: 'klipy',
        heading: 'Stickers',
        klipy: true,
        columns: COLUMNS,
        items: all.klipy,
        message: all.klipyError ? errorText(all.klipyError) : undefined,
      });
    }
    if (all.klipyGifs.length || all.klipyGifsError) {
      sections.push({
        key: 'klipyGif',
        heading: 'GIF',
        klipy: true,
        columns: GIF_COLUMNS,
        items: all.klipyGifs,
        message: all.klipyGifsError ? errorText(all.klipyGifsError) : undefined,
      });
    }
    return sections;
  }

  private homeSections(): Section[] {
    if (!this.store.settings()) return [];
    // Without a folder there is nothing of theirs to show: the Míos tab asks for it.
    const mine = this.folder() ? [this.mineHomeSection()] : [];
    const stickers = this.klipyHomeSection(this.homeStickers, 'klipy', 'Stickers', 'stickers');
    // A missing or rejected key is asked for once, under Stickers.
    if (!this.hasKey() || isKeyError(this.homeStickers.error())) return [...mine, stickers];
    const gifs = this.klipyHomeSection(this.homeGifs, 'klipyGif', 'GIF', 'gifs');
    // Next to Stickers is enough: the attribution covers the whole view.
    return [...mine, stickers, { ...gifs, klipy: false }];
  }

  private mineHomeSection(): Section {
    const loading = this.local.shownQuery() === null;
    return this.homeSection(
      {
        key: 'local',
        heading: 'Míos',
        items: this.local.items().slice(0, HOME_SIZE),
        loading,
        pending: this.localPending(),
      },
      loading ? null : this.mineStatus(),
      'mine',
    );
  }

  private klipyHomeSection(feed: KlipyFeed, key: KlipySource, heading: string, tab: Tab): Section {
    const hasKey = !!this.hasKey();
    const loading = hasKey && awaiting(feed);
    return this.homeSection(
      {
        key,
        heading,
        klipy: true,
        items: hasKey ? feed.items() : [],
        loading,
        pending: hasKey && this.feedPending(feed),
      },
      loading ? null : this.exploreStatus(feed),
      tab,
    );
  }

  private homeSection(section: Omit<Section, 'columns'>, status: Status | null, tab: Tab): Section {
    const action = status?.action;
    return {
      ...section,
      columns: COLUMNS,
      message: status?.text,
      action: action && {
        label: action.label,
        // The button may go away with its message.
        run: () => {
          this.focusSearch();
          action.run();
        },
      },
      more: section.items.length ? () => this.openFromHome(tab) : undefined,
    };
  }

  private feedSections(feed: KlipyFeed, key: StickerSource, columns: number): Section[] {
    return this.hasKey()
      ? [{ key, columns, items: feed.items(), pending: this.feedPending(feed) }]
      : [];
  }

  private localPending(): boolean {
    return this.local.shownQuery() !== this.query().trim();
  }

  private feedPending(feed: KlipyFeed): boolean {
    return awaiting(feed) || feed.shownQuery() !== klipyQuery(this.query());
  }

  /** One announcement for the whole view, once every section has answered. */
  private homeAnnouncement(): string {
    const sections = this.sections();
    if (sections.some((section) => section.pending)) return '';
    const count = this.stickers().length;
    const messages = sections
      .filter((section) => section.message)
      .map((section) => `${section.heading}: ${section.message}`);
    const total = count === 1 ? '1 resultado.' : count ? `${count} resultados.` : '';
    return [total, ...messages].filter(Boolean).join(' ');
  }

  private mineStatus(): Status | null {
    const choose = {
      label: 'Elegir carpeta',
      run: () => void this.store.chooseFolder().catch((error) => this.report(error)),
    };
    if (!this.folder())
      return { text: 'Elige la carpeta donde guardas tus stickers.', action: choose };
    const error = this.local.error();
    if (error?.code === 'folderMissing') return { text: errorText(error), action: choose };
    if (error) return this.failure(error, () => this.loadLocal());
    if (this.local.items().length) return null;
    return this.local.shownQuery()
      ? { text: 'Sin resultados.' }
      : {
          text: 'Tu carpeta está vacía. Agrega imágenes y vuelve a abrir el panel.',
          action: choose,
        };
  }

  private exploreStatus(feed: KlipyFeed): Status | null {
    const toSettings = { label: 'Ir a ajustes', run: () => this.openSettings() };
    if (!this.hasKey()) {
      return {
        text: 'Para explorar KLIPY necesitas una clave gratuita. Agrégala en ajustes.',
        action: toSettings,
      };
    }
    const error = feed.error();
    if (error && isKeyError(error)) return { text: errorText(error), action: toSettings };
    if (error) return this.failure(error, () => feed.retry());
    return feed.items().length || feed.loading() ? null : { text: 'Sin resultados.' };
  }

  private failure(error: AppError, retry: () => void): Status {
    return { text: errorText(error), action: { label: 'Reintentar', run: retry } };
  }

  private report(error: unknown): void {
    this.showNotice(errorText(error as AppError));
  }

  private showNotice(text: string): void {
    clearTimeout(this.noticeTimer);
    this.notice.set(text);
    this.noticeTimer = setTimeout(() => this.notice.set(''), NOTICE_MS);
  }
}
