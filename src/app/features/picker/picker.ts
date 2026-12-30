import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  linkedSignal,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { errorText } from '../../core/app-error';
import {
  AppError,
  Favorites,
  OnlineSource,
  Provider,
  Sticker,
  StickerSource,
  UseMode,
} from '../../core/models';
import { SettingsStore } from '../../core/settings-store';
import { StickerApi } from '../../core/sticker-api';
import { ArrowKey, moveActive, toRows } from './grid-navigation';
import { OnlineFeed, onlineQuery } from './online-feed';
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
/** Two rows. Online results may not be cut, so this is also what home asks for. */
const HOME_SIZE = 2 * COLUMNS;
const TAB_SIZE = 24;
const ATTRIBUTION: Record<Provider, string> = {
  klipy: 'Con tecnología de KLIPY',
  giphy: 'Powered By GIPHY',
};
const providerOf = (source: OnlineSource): Provider =>
  source.startsWith('giphy') ? 'giphy' : 'klipy';
const isGif = (source: StickerSource) => source.endsWith('Gif');

/** One provider's feeds; create them in an injection context. */
const feedSet = (stickers: OnlineSource, gifs: OnlineSource) => ({
  homeStickers: new OnlineFeed(stickers, HOME_SIZE),
  homeGifs: new OnlineFeed(gifs, HOME_SIZE),
  stickers: new OnlineFeed(stickers, TAB_SIZE),
  gifs: new OnlineFeed(gifs, TAB_SIZE),
});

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
const awaiting = (feed: OnlineFeed) =>
  !feed.items().length && (feed.loading() || feed.shownQuery() === null);

@Component({
  selector: 'app-picker',
  imports: [StickerGrid],
  providers: [LocalSearch],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './picker.html',
  styleUrl: './picker.scss',
  // Paste lands on the body when nothing has the focus, so it is heard on the document.
  host: { '(keydown)': 'onKeydown($event)', '(document:paste)': 'onPaste($event)' },
})
export class Picker {
  private readonly api = inject(StickerApi);
  private readonly injector = inject(Injector);
  private readonly changes = inject(ChangeDetectorRef);
  private readonly store = inject(SettingsStore);
  private readonly local = inject(LocalSearch);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly sets = {
    klipy: feedSet('klipy', 'klipyGif'),
    giphy: feedSet('giphy', 'giphyGif'),
  };
  private readonly feeds = Object.values(this.sets).flatMap((set) => Object.values(set));
  protected readonly provider = computed(() => this.store.settings()?.provider ?? 'klipy');
  private readonly current = computed(() => this.sets[this.provider()]);
  protected readonly providers = (['klipy', 'giphy'] as const).map((id) => ({
    id,
    name: id.toUpperCase(),
  }));
  protected readonly bothKeys = computed(() => {
    const settings = this.store.settings();
    return !!settings?.hasKlipyKey && settings.hasGiphyKey;
  });
  protected readonly attribution = computed(() => ATTRIBUTION[this.provider()]);

  readonly settingsRequested = output<void>();
  /** With the pasted picture, or `null` to start from nothing. */
  readonly makerRequested = output<Blob | null>();

  private readonly searchBox = viewChild.required<ElementRef<HTMLInputElement>>('search');
  private readonly grid = viewChild(StickerGrid);
  private readonly results = viewChild.required<ElementRef<HTMLElement>>('results');

  protected readonly tabs: { id: Tab; label: string; icon: string; placeholder: string }[] = [
    {
      id: 'home',
      label: 'Inicio',
      icon: 'M4 11l8-7 8 7v8a1.5 1.5 0 0 1-1.5 1.5H15v-6H9v6H5.5A1.5 1.5 0 0 1 4 19z',
      placeholder: 'Buscar en tus stickers y en %',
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
      placeholder: 'Buscar stickers en %',
    },
    {
      id: 'gifs',
      label: 'GIF',
      icon: 'M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm4.5 5.5A2 2 0 1 0 10 13H8.5m4-3.5v5m5-5h-2.5v5m0-2.5h2',
      placeholder: 'Buscar GIF en %',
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
  private readonly selected = linkedSignal<Provider, { key: string; index: number } | null>({
    source: this.provider,
    computation: () => null,
  });
  protected readonly notice = signal('');
  protected readonly noticeFailed = signal(false);
  private readonly favorites = signal<Favorites | null>(null);
  private noticeTimer?: ReturnType<typeof setTimeout>;
  private favoritesRequest = 0;
  private useRequest = 0;
  private preparingTimer?: ReturnType<typeof setTimeout>;
  protected readonly preparing = signal(false);

  private readonly folder = computed(() => this.store.settings()?.folder);
  protected readonly creatable = computed(
    () => this.tab() === 'mine' && !!this.folder() && !this.local.error() && !this.query().trim(),
  );
  protected readonly placeholder = computed(() => {
    const text =
      this.tab() === 'home' && !this.folder()
        ? 'Buscar en %'
        : this.tabs.find((tab) => tab.id === this.tab())!.placeholder;
    return text.replace('%', this.provider().toUpperCase());
  });
  private readonly hasKey = computed(() => {
    const settings = this.store.settings();
    return this.provider() === 'giphy' ? settings?.hasGiphyKey : settings?.hasKlipyKey;
  });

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
        return this.feedSections(this.current().stickers, COLUMNS);
      case 'gifs':
        return this.feedSections(this.current().gifs, GIF_COLUMNS);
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
        const feed = this.current()[tab];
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
        return this.exploreStatus(this.current().stickers);
      case 'gifs':
        return this.exploreStatus(this.current().gifs);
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
      this.provider();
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
      // GIPHY forbids caching its responses: nothing of its own outlives an opening.
      for (const feed of Object.values(this.sets.giphy)) feed.reset();
      this.favoritesRequest++;
      this.favorites.set(null);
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

  /** Back from the maker: the new sticker is the first of Míos. */
  showSaved(): void {
    this.selectTab('mine');
    this.query.set('');
    this.loadLocal();
    this.showNotice('Sticker guardado');
    this.focusSearch();
  }

  protected onPaste(event: ClipboardEvent): void {
    // Settings or the maker are in front.
    if (this.host.nativeElement.hidden) return;
    const data = event.clipboardData;
    const image = Array.from(data?.files ?? []).find((file) => file.type.startsWith('image/'));
    // Text goes to the search box, even when a picture comes with it.
    if (!image || data?.getData('text/plain')) return;
    event.preventDefault();
    if (this.folder()) this.makerRequested.emit(image);
    else this.showNotice('Elige una carpeta para crear stickers.', true);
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

  protected async chooseProvider(provider: Provider): Promise<void> {
    try {
      if (provider !== this.provider()) {
        await this.store.setProvider(provider);
        this.results().nativeElement.scrollTop = 0;
      }
    } catch (error) {
      this.report(error);
    }
    // Once the search box names the new provider, so that a screen reader says it.
    afterNextRender(() => this.focusSearch(), { injector: this.injector });
    this.changes.markForCheck();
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
      // The create button takes the first cell, and the arrows skip it.
      const shift = this.creatable() && this.stickers().length ? 1 : 0;
      const rows = this.sections().flatMap((section) =>
        toRows(shift ? [null, ...section.items] : section.items, section.columns).map(
          (row) => row.length,
        ),
      );
      if (shift) rows[0]--;
      this.select(moveActive(rows, active, event.key as ArrowKey, shift));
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
    const tab = this.tab();
    if (tab === 'stickers' || tab === 'gifs') this.current()[tab].loadMore();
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
    const key = stickerKey(sticker);
    // In favorites the highlight stays in place, on the sticker that takes the removed one's spot.
    const index = this.active();
    const highlighted = this.tab() === 'favorites' && this.selected()?.key === key;
    const without = (items: Sticker[]) => items.filter((item) => stickerKey(item) !== key);
    this.favorites.update(
      (all) =>
        all && {
          local: without(all.local),
          online: all.online.map((list) => ({ ...list, items: without(list.items) })),
        },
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

  /** Reloads the sources behind the visible tab, and only those: online calls are limited. */
  private refresh(localDelay = 0): void {
    const tab = this.tab();
    if ((tab === 'home' || tab === 'mine') && this.folder()) this.loadLocal(localDelay);
    if (!this.hasKey()) return;
    const set = this.current();
    const feeds = {
      home: [set.homeStickers, set.homeGifs],
      mine: [],
      stickers: [set.stickers],
      gifs: [set.gifs],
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
      result = { local: [], online: [] };
    }
    if (request === this.favoritesRequest) this.favorites.set(result);
  }

  private favoriteSections(): Section[] {
    const all = this.favorites();
    if (!all) return [];
    const words = fold(this.query()).split(/\s+/).filter(Boolean);
    // Only local favorites are filtered: online results may not be filtered.
    const local = all.local.filter((sticker) => matches(sticker, words));
    const sections: Section[] = [];
    if (local.length) {
      sections.push({ key: 'local', heading: 'Míos', columns: COLUMNS, items: local });
    }
    for (const { source, items, error } of all.online) {
      if (!items.length && !error) continue;
      sections.push({
        key: source,
        heading: isGif(source) ? 'GIF' : 'Stickers',
        attribution: ATTRIBUTION[providerOf(source)],
        columns: isGif(source) ? GIF_COLUMNS : COLUMNS,
        items,
        message: error ? errorText(error) : undefined,
      });
    }
    return sections;
  }

  private homeSections(): Section[] {
    if (!this.store.settings()) return [];
    // Without a folder there is nothing of theirs to show: the Míos tab asks for it.
    const mine = this.folder() ? this.mineHomeSections() : [];
    const set = this.current();
    const stickers = this.onlineHomeSection(set.homeStickers, 'Stickers', 'stickers');
    // A missing or rejected key is asked for once, under Stickers.
    if (!this.hasKey() || isKeyError(set.homeStickers.error())) return [...mine, stickers];
    const gifs = this.onlineHomeSection(set.homeGifs, 'GIF', 'gifs');
    // Next to Stickers is enough: the attribution covers the whole view.
    return [...mine, stickers, { ...gifs, attribution: undefined }];
  }

  /** Nothing at all once the folder answers without stickers. */
  private mineHomeSections(): Section[] {
    const loading = this.local.shownQuery() === null;
    if (!loading && !this.local.items().length && !this.local.error()) {
      // Not drawn, but Enter still waits for it.
      return this.localPending()
        ? [{ key: 'local', columns: COLUMNS, items: [], pending: true }]
        : [];
    }
    const section = this.homeSection(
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
    return [section];
  }

  private onlineHomeSection(feed: OnlineFeed, heading: string, tab: Tab): Section {
    const hasKey = !!this.hasKey();
    const loading = hasKey && awaiting(feed);
    return this.homeSection(
      {
        key: feed.source,
        heading,
        attribution: this.attribution(),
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

  private feedSections(feed: OnlineFeed, columns: number): Section[] {
    return this.hasKey()
      ? [{ key: feed.source, columns, items: feed.items(), pending: this.feedPending(feed) }]
      : [];
  }

  private localPending(): boolean {
    return this.local.shownQuery() !== this.query().trim();
  }

  private feedPending(feed: OnlineFeed): boolean {
    return awaiting(feed) || feed.shownQuery() !== onlineQuery(this.query());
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
      : { text: 'Tu carpeta está vacía. Crea un sticker o agrega imágenes.' };
  }

  private exploreStatus(feed: OnlineFeed): Status | null {
    const toSettings = { label: 'Ir a ajustes', run: () => this.openSettings() };
    if (!this.hasKey()) {
      return {
        text: 'Para buscar stickers y GIF necesitas una clave gratuita de KLIPY o GIPHY. Agrégala en ajustes.',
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

  private report(thrown: unknown): void {
    const error = thrown as AppError;
    // That one is on the clipboard: it only needs one more step.
    this.showNotice(errorText(error), error.code !== 'copiedOnly');
  }

  private showNotice(text: string, failed = false): void {
    clearTimeout(this.noticeTimer);
    this.notice.set(text);
    this.noticeFailed.set(failed);
    this.noticeTimer = setTimeout(() => this.notice.set(''), NOTICE_MS);
  }
}
