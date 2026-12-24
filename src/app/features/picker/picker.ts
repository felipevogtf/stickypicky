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
import { AppError, Favorites, Sticker, UseMode } from '../../core/models';
import { SettingsStore } from '../../core/settings-store';
import { StickerApi } from '../../core/sticker-api';
import { ArrowKey, moveActive, toRows } from './grid-navigation';
import { KlipyFeed, klipyQuery } from './klipy-feed';
import { LOCAL_DEBOUNCE_MS, LocalSearch } from './local-search';
import { COLUMNS, GRID_ID, Section, StickerGrid, cellId } from './sticker-grid';

type Tab = 'mine' | 'explore' | 'favorites';

/** What fills the area instead of (or above) the grid. */
interface Status {
  text: string;
  action?: { label: string; run: () => void };
}

const NOTICE_MS = 6000;
export const PREPARING_MS = 300;

/** Same folding as the local search in Rust: no accents, no case. */
const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function matches(sticker: Sticker, words: string[]): boolean {
  const subfolder = sticker.id.slice(0, Math.max(sticker.id.lastIndexOf('/'), 0));
  const text = fold(`${sticker.title} ${subfolder}`);
  return words.every((word) => text.includes(word));
}

@Component({
  selector: 'app-picker',
  imports: [StickerGrid],
  providers: [LocalSearch, KlipyFeed],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './picker.html',
  styleUrl: './picker.scss',
  host: { '(keydown)': 'onKeydown($event)' },
})
export class Picker {
  private readonly api = inject(StickerApi);
  private readonly store = inject(SettingsStore);
  private readonly local = inject(LocalSearch);
  protected readonly feed = inject(KlipyFeed);

  readonly settingsRequested = output<void>();

  private readonly searchBox = viewChild.required<ElementRef<HTMLInputElement>>('search');
  private readonly grid = viewChild(StickerGrid);

  protected readonly tabs: { id: Tab; label: string; placeholder: string }[] = [
    { id: 'mine', label: 'Míos', placeholder: 'Buscar en tus stickers' },
    { id: 'explore', label: 'Explorar', placeholder: 'Buscar en KLIPY' },
    { id: 'favorites', label: 'Favoritos', placeholder: 'Filtrar tus favoritos' },
  ];
  protected readonly gridId = GRID_ID;
  protected readonly tab = signal<Tab>('mine');
  protected readonly query = signal('');
  private readonly selected = signal(-1);
  protected readonly notice = signal('');
  private readonly favorites = signal<Favorites | null>(null);
  private noticeTimer?: ReturnType<typeof setTimeout>;
  private favoritesRequest = 0;
  private useRequest = 0;
  private preparingTimer?: ReturnType<typeof setTimeout>;
  protected readonly preparing = signal(false);

  protected readonly placeholder = computed(
    () => this.tabs.find((tab) => tab.id === this.tab())!.placeholder,
  );
  private readonly folder = computed(() => this.store.settings()?.folder);
  private readonly hasKey = computed(() => this.store.settings()?.hasKlipyKey);

  protected readonly sections = computed<Section[]>(() => {
    switch (this.tab()) {
      case 'mine':
        return this.folder() ? [{ key: 'local', items: this.local.items() }] : [];
      case 'explore':
        return this.hasKey() ? [{ key: 'klipy', items: this.feed.items() }] : [];
      case 'favorites':
        return this.favoriteSections();
    }
  });

  private readonly stickers = computed(() => this.sections().flatMap((section) => section.items));
  protected readonly active = computed(() => Math.min(this.selected(), this.stickers().length - 1));
  protected readonly activeId = computed(() => (this.active() < 0 ? null : cellId(this.active())));

  /** The grid does not match what is typed yet, so Enter must not use it. */
  private readonly pending = computed(() => {
    switch (this.tab()) {
      case 'mine':
        return this.local.shownQuery() !== this.query().trim();
      case 'explore':
        return this.feed.shownQuery() !== klipyQuery(this.query());
      case 'favorites':
        return false;
    }
  });

  protected readonly loading = computed(() => {
    switch (this.tab()) {
      case 'mine':
        if (!this.store.settings()) return !this.store.error();
        return !!this.folder() && this.local.shownQuery() === null;
      case 'explore':
        if (!this.store.settings()) return !this.store.error();
        return !!this.hasKey() && this.feed.loading() && this.feed.items().length === 0;
      case 'favorites':
        return this.favorites() === null;
    }
  });

  protected readonly status = computed<Status | null>(() => {
    if (this.loading()) return null;
    if (!this.store.settings() && this.tab() !== 'favorites') {
      return this.failure(this.store.error()!, () => void this.store.load());
    }
    switch (this.tab()) {
      case 'mine':
        return this.mineStatus();
      case 'explore':
        return this.exploreStatus();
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
    const count = this.stickers().length;
    return count === 1 ? '1 sticker' : `${count} stickers`;
  });

  constructor() {
    effect(() => {
      this.store.keyVersion();
      untracked(() => this.feed.reset());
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
    const unlisten = this.api.onPanelShown(() => {
      this.selected.set(-1);
      this.stopPreparing();
      this.grid()?.retryImages();
      void this.store.load();
      this.refresh();
      if (this.tab() === 'favorites') void this.loadFavorites();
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
    this.selected.set(-1);
    this.notice.set('');
  }

  protected selectTab(tab: Tab): void {
    this.tab.set(tab);
    this.selected.set(-1);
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
      const sticker = this.stickers()[Math.max(active, 0)];
      if (sticker && !event.repeat && (active >= 0 || !this.pending())) {
        void this.use(sticker, event.ctrlKey ? 'copy' : 'paste');
      }
    } else if (event.ctrlKey && event.key.toLowerCase() === 'd') {
      event.preventDefault();
      const sticker = this.stickers()[active];
      if (sticker && !event.repeat) void this.toggleFavorite(sticker);
    } else if ((event.key === 'Home' || event.key === 'End') && active >= 0) {
      event.preventDefault();
      this.selected.set(event.key === 'Home' ? 0 : this.stickers().length - 1);
    } else if (event.key.startsWith('Arrow')) {
      const horizontal = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
      const modified = event.ctrlKey || event.shiftKey || event.altKey || event.metaKey;
      if (modified || (horizontal && active < 0 && this.query())) return;
      event.preventDefault();
      const rows = this.sections().flatMap((section) =>
        toRows(section.items, COLUMNS).map((row) => row.length),
      );
      this.selected.set(moveActive(rows, active, event.key as ArrowKey));
    }
  }

  protected onScroll(event: Event): void {
    const area = event.target as HTMLElement;
    const nearEnd = area.scrollHeight - area.scrollTop - area.clientHeight < 200;
    if (!nearEnd) return;
    this.grid()?.showMore();
    if (this.tab() === 'explore') this.feed.loadMore();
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
    const patch = (items: Sticker[]) =>
      items.map((item) => (item.id === sticker.id ? { ...item, favorite } : item));
    if (sticker.source === 'local') this.local.items.update(patch);
    else this.feed.setFavorite(sticker.id, favorite);
    if (this.tab() === 'favorites' && !favorite) {
      this.favorites.update(
        (all) =>
          all && {
            ...all,
            [sticker.source]: all[sticker.source].filter((item) => item.id !== sticker.id),
          },
      );
    }
    this.showNotice(favorite ? 'Añadido a favoritos' : 'Quitado de favoritos');
  }

  private stepTab(step: number): void {
    const index = this.tabs.findIndex((tab) => tab.id === this.tab());
    this.selectTab(this.tabs[(index + step + this.tabs.length) % this.tabs.length].id);
  }

  /** Reloads the source behind the visible tab. KLIPY is only touched from its own tab. */
  private refresh(localDelay = 0): void {
    if (this.tab() === 'mine' && this.folder()) {
      const query = this.query().trim();
      this.local.load(query, query === this.local.shownQuery() ? 0 : localDelay);
    } else if (this.tab() === 'explore' && this.hasKey()) {
      this.feed.search(this.query());
    }
  }

  private async loadFavorites(): Promise<void> {
    const request = ++this.favoritesRequest;
    let result: Favorites;
    try {
      result = await this.api.listFavorites();
    } catch (error) {
      this.report(error);
      result = { local: [], klipy: [], klipyError: null };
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
    if (local.length) sections.push({ key: 'local', heading: 'Míos', items: local });
    if (all.klipy.length || all.klipyError) {
      sections.push({
        key: 'klipy',
        heading: 'KLIPY',
        klipy: true,
        items: all.klipy,
        message: all.klipyError ? errorText(all.klipyError) : undefined,
      });
    }
    return sections;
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
    if (error) return this.failure(error, () => this.refresh());
    if (this.local.items().length) return null;
    return this.local.shownQuery()
      ? { text: 'Sin resultados.' }
      : {
          text: 'Tu carpeta está vacía. Agrega imágenes y vuelve a abrir el panel.',
          action: choose,
        };
  }

  private exploreStatus(): Status | null {
    const toSettings = { label: 'Ir a ajustes', run: () => this.openSettings() };
    if (!this.hasKey()) {
      return {
        text: 'Para explorar KLIPY necesitas una clave gratuita. Agrégala en ajustes.',
        action: toSettings,
      };
    }
    const error = this.feed.error();
    if (error?.code === 'noKey' || error?.code === 'invalidKey') {
      return { text: errorText(error), action: toSettings };
    }
    if (error) return this.failure(error, () => this.feed.retry());
    return this.feed.items().length || this.feed.loading() ? null : { text: 'Sin resultados.' };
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
