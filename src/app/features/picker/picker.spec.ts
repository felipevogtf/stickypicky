import { ComponentFixture, TestBed } from '@angular/core/testing';
import { OnlineFavorites, OnlineSource, Settings, Sticker, StickerSource } from '../../core/models';
import { StickerApi } from '../../core/sticker-api';
import { SettingsStore } from '../../core/settings-store';
import { Picker } from './picker';

const sticker = (id: string, source: StickerSource = 'local'): Sticker => ({
  source,
  id,
  title: id,
  preview: id,
  favorite: false,
});

const settings: Settings = {
  shortcut: 'Super+Shift+Period',
  shortcutError: null,
  folder: 'C:\\s',
  autostart: false,
  hasKlipyKey: true,
  hasGiphyKey: false,
  ownKlipyKey: false,
  accent: '#0078d4',
  provider: 'klipy',
  language: 'es',
  languageChoice: null,
  version: '1.1.0',
};
const bothKeys: Settings = { ...settings, hasGiphyKey: true };
const onGiphy: Settings = { ...bothKeys, provider: 'giphy' };

const results = (source: OnlineSource, ...ids: string[]) => ({
  items: ids.map((id) => sticker(id, source)),
  hasNext: false,
});
const ids = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, i) => `${prefix}${i}`);

const listed = (source: OnlineSource, items: Sticker[] = []): OnlineFavorites => ({
  source,
  items,
  error: null,
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

describe('Picker', () => {
  const api = {
    listLocal: vi.fn(),
    searchOnline: vi.fn(),
    useSticker: vi.fn(),
    hidePanel: vi.fn(),
    chooseFolder: vi.fn(),
    listFavorites: vi.fn(),
    setFavorite: vi.fn(),
    getSettings: vi.fn(),
    setProvider: vi.fn(),
    setLanguage: vi.fn(),
    onPanelShown: vi.fn(),
    previewSrc: (item: Sticker) => item.preview,
  };
  let fixture: ComponentFixture<Picker>;
  let input: HTMLInputElement;
  let showPanel: () => void;

  const settle = async () => {
    await vi.advanceTimersByTimeAsync(500);
    await fixture.whenStable();
  };
  const press = (key: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    input.dispatchEvent(event);
    return event;
  };
  const type = (value: string) => {
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };
  const find = <T extends HTMLElement = HTMLElement>(selector: string) =>
    fixture.nativeElement.querySelector(selector) as T | null;
  const openTab = async (id: string) => {
    find(`#tab-${id}`)!.click();
    await settle();
  };
  const options = () =>
    Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('[role="option"]')).map(
      (option) => option.getAttribute('aria-label'),
    );
  const activeId = () => input.getAttribute('aria-activedescendant');
  const announced = () => find('[aria-live]')!.textContent!.trim();
  /** KLIPY answers with these ids for each source. */
  const klipy = (stickers: string[], gifs: string[] = []) =>
    api.searchOnline.mockImplementation(async (source: OnlineSource) =>
      results(source, ...(source === 'klipy' ? stickers : gifs)),
    );

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.resetAllMocks();
    api.listLocal.mockResolvedValue([sticker('a'), sticker('b')]);
    klipy([]);
    api.getSettings.mockResolvedValue(settings);
    api.setFavorite.mockResolvedValue(undefined);
    api.useSticker.mockResolvedValue(undefined);
    api.hidePanel.mockResolvedValue(undefined);
    api.onPanelShown.mockImplementation(async (handler: () => void) => {
      showPanel = handler;
      return () => undefined;
    });
    TestBed.configureTestingModule({ providers: [{ provide: StickerApi, useValue: api }] });
    TestBed.inject(SettingsStore).apply(settings);
    fixture = TestBed.createComponent(Picker);
    input = fixture.nativeElement.querySelector('input');
    await settle();
  });
  afterEach(() => vi.useRealTimers());

  it('pastes the first result on Enter, or the active one', async () => {
    press('Enter');
    expect(api.useSticker).toHaveBeenLastCalledWith('local', 'a', 'paste');
    await settle();
    press('ArrowDown');
    press('ArrowRight');
    await settle();
    expect(input.getAttribute('aria-activedescendant')).toBe('sticker-1');
    press('Enter', { ctrlKey: true });
    expect(api.useSticker).toHaveBeenLastCalledWith('local', 'b', 'copy');
    await settle();
    expect(announced()).toBe('Copiado');
  });

  it('speaks the new language and searches again when it changes', async () => {
    klipy(['x']);
    api.setLanguage.mockResolvedValue({ ...settings, language: 'en', languageChoice: 'en' });
    api.searchOnline.mockClear();
    await TestBed.inject(SettingsStore).setLanguage('en');
    await settle();
    expect(api.searchOnline).toHaveBeenCalled();
    expect(input.placeholder).toBe('Search your stickers and KLIPY');
    expect(find('#tab-home')!.textContent!.trim()).toBe('Home');
    expect(find('h2')!.textContent).toBe('Mine');
    expect(announced()).toBe('3 results. GIFs: No results.');
  });

  it('ignores Enter while results are behind the typed text', async () => {
    type('zz');
    press('Enter');
    expect(api.useSticker).not.toHaveBeenCalled();
  });

  it('leaves the caret keys alone while typing with nothing active', async () => {
    type('a');
    await settle();
    expect(press('ArrowLeft').defaultPrevented).toBe(false);
  });

  it('clears the search on the first Escape and hides on the second', async () => {
    type('a');
    await settle();
    press('Escape');
    await settle();
    expect(input.value).toBe('');
    expect(api.hidePanel).not.toHaveBeenCalled();
    press('Escape');
    expect(api.hidePanel).toHaveBeenCalledTimes(1);
  });

  it('says so when the sticker was only copied', async () => {
    api.useSticker.mockRejectedValue({ code: 'copiedOnly', message: '' });
    press('Enter');
    await settle();
    expect(fixture.nativeElement.querySelector('.notice').textContent).toContain(
      'Quedó copiado: pégalo con Ctrl + V',
    );
  });

  it('opens on home with one KLIPY call per source, and none when shown again', async () => {
    const calls = [
      ['klipy', '', 1, 8],
      ['klipyGif', '', 1, 8],
    ];
    expect(find('#tab-home')!.getAttribute('aria-selected')).toBe('true');
    expect(api.searchOnline.mock.calls).toEqual(calls);
    showPanel();
    await settle();
    await openTab('mine');
    await openTab('home');
    expect(api.searchOnline.mock.calls).toEqual(calls);
  });

  it('starts clean on home every time it is opened', async () => {
    await openTab('gifs');
    type('cat');
    await settle();
    showPanel();
    await settle();
    expect(find('#tab-home')!.getAttribute('aria-selected')).toBe('true');
    expect(input.value).toBe('');
  });

  it('does not ask KLIPY for more just because the tab changed', async () => {
    api.searchOnline.mockImplementation(async (source: OnlineSource) => ({
      ...results(source, 'x'),
      hasNext: true,
    }));
    await openTab('gifs');
    await openTab('stickers');
    const area = find('#results')!;
    area.scrollTop = 300;
    const calls = api.searchOnline.mock.calls.length;
    await openTab('gifs');
    expect(area.scrollTop).toBe(0);
    area.dispatchEvent(new Event('scroll'));
    await settle();
    expect(api.searchOnline.mock.calls.length).toBe(calls);
    area.scrollTop = 10;
    area.dispatchEvent(new Event('scroll'));
    await settle();
    expect(api.searchOnline.mock.calls.length).toBe(calls + 1);
  });

  it('says nothing in a new opening about a copy asked for in the previous one', async () => {
    const slow = deferred<void>();
    api.useSticker.mockReturnValue(slow.promise);
    press('Enter', { ctrlKey: true });
    showPanel();
    slow.resolve();
    await settle();
    expect(find('.notice')).toBeNull();
  });

  it('shows the error under the favorites that failed', async () => {
    api.listFavorites.mockResolvedValue({
      local: [],
      online: [
        { source: 'klipy', items: [], error: { code: 'offline', message: '' } },
        listed('klipyGif', [sticker('g', 'klipyGif')]),
      ],
    });
    await openTab('favorites');
    const failed = find('.message')!.closest('.section')!;
    expect(failed.querySelector('h2')!.textContent).toBe('Stickers');
    expect(options()).toEqual(['g']);
  });

  it('keeps the query and switches tab on "Ver más"', async () => {
    document.body.append(fixture.nativeElement);
    klipy(['s'], ['g']);
    type('cat');
    await settle();
    const more = find<HTMLButtonElement>('[aria-label="Ver más de Stickers"]')!;
    expect(more.closest('[role="listbox"], [role="group"]')).toBeNull();
    expect(more.tabIndex).toBe(0);
    more.focus();
    more.click();
    await settle();
    expect(find('#tab-stickers')!.getAttribute('aria-selected')).toBe('true');
    expect(input.value).toBe('cat');
    expect(document.activeElement).toBe(input);
    expect(api.searchOnline).toHaveBeenLastCalledWith('klipy', 'cat', 1, 24);
    expect(api.useSticker).not.toHaveBeenCalled();
    fixture.nativeElement.remove();
  });

  it('lets the listbox own the options of every section', async () => {
    klipy(['s'], ['g']);
    type('cat');
    await settle();
    const owned = find('[role="listbox"]')!.getAttribute('aria-owns')!.split(' ');
    const inOwned = owned.flatMap((id) =>
      Array.from(fixture.nativeElement.querySelectorAll(`#${id} [role="option"]`)),
    );
    expect(owned.length).toBe(3);
    expect(inOwned.length).toBe(options().length);
  });

  it('moves with the arrows across sections', async () => {
    klipy(ids('s', 8), ids('g', 8));
    type('cat');
    await settle();
    for (const [key, expected] of [
      ['ArrowDown', 0],
      ['ArrowDown', 2],
      ['ArrowDown', 6],
      ['ArrowDown', 10],
      ['ArrowUp', 6],
    ] as const) {
      press(key);
      await settle();
      expect(activeId()).toBe(`sticker-${expected}`);
    }
    press('Enter');
    expect(api.useSticker).toHaveBeenLastCalledWith('klipy', 's4', 'paste');
  });

  it('moves between sections with different column counts', async () => {
    api.listFavorites.mockResolvedValue({
      local: ['a', 'b', 'c', 'd'].map((id) => sticker(id)),
      online: [listed('klipyGif', results('klipyGif', ...ids('g', 5)).items)],
    });
    await openTab('favorites');
    for (const key of ['ArrowDown', 'End', 'Home', 'ArrowRight', 'ArrowRight', 'ArrowRight']) {
      press(key);
      await settle();
    }
    expect(activeId()).toBe('sticker-3');
    press('ArrowDown');
    await settle();
    expect(activeId()).toBe('sticker-6');
    press('ArrowDown');
    await settle();
    expect(activeId()).toBe('sticker-8');
  });

  it('keeps the other sections when one fails, and retries only that one', async () => {
    document.body.append(fixture.nativeElement);
    api.searchOnline.mockImplementation(async (source: OnlineSource) => {
      if (source === 'klipy') throw { code: 'offline', message: '' };
      return results(source, 'g');
    });
    type('cat');
    await settle();
    expect(options()).toEqual(['a', 'b', 'g']);
    expect(announced()).toBe('3 resultados. Stickers: No hay conexión.');
    klipy(['s'], ['g']);
    const calls = api.searchOnline.mock.calls.length;
    const retry = find<HTMLButtonElement>('.message button')!;
    retry.focus();
    retry.click();
    await settle();
    expect(document.activeElement).toBe(input);
    expect(options()).toEqual(['a', 'b', 's', 'g']);
    expect(api.searchOnline.mock.calls.length).toBe(calls + 1);
    fixture.nativeElement.remove();
  });

  it('asks for a missing key once, without a GIF section', async () => {
    TestBed.inject(SettingsStore).apply({ ...settings, hasKlipyKey: false });
    await settle();
    const buttons = fixture.nativeElement.querySelectorAll('.message button');
    expect(buttons.length).toBe(1);
    expect(buttons[0].textContent.trim()).toBe('Ir a ajustes');
    expect(fixture.nativeElement.textContent).not.toContain('Ver más de GIF');
    expect(
      Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('h2')).map(
        (heading) => heading.textContent,
      ),
    ).toEqual(['Míos', 'Stickers']);
  });

  it('never takes a stale result on Enter', async () => {
    api.listLocal.mockResolvedValue([]);
    const answer = deferred<unknown>();
    api.searchOnline.mockImplementation((source: OnlineSource) =>
      source === 'klipy' ? answer.promise : Promise.resolve(results(source, 'g')),
    );
    type('cat');
    await settle();
    // Mine is empty and Stickers has not answered: GIF must not be used yet.
    press('Enter');
    expect(api.useSticker).not.toHaveBeenCalled();
    expect(announced()).toBe('');
    answer.resolve(results('klipy', 's'));
    await settle();
    press('Enter');
    expect(api.useSticker).toHaveBeenLastCalledWith('klipy', 's', 'paste');
  });

  it('keeps the highlight on its sticker when a section above arrives late', async () => {
    api.listLocal.mockResolvedValue([]);
    type('none');
    await settle();
    const mine = deferred<Sticker[]>();
    api.listLocal.mockReturnValue(mine.promise);
    klipy(['s']);
    type('cat');
    await settle();
    press('ArrowDown');
    await settle();
    expect(activeId()).toBe('sticker-0');
    mine.resolve([sticker('a'), sticker('b')]);
    await settle();
    expect(activeId()).toBe('sticker-2');
    press('Enter');
    expect(api.useSticker).toHaveBeenLastCalledWith('klipy', 's', 'paste');
  });

  it('tells apart a sticker and a GIF that share the id', async () => {
    api.listLocal.mockResolvedValue([]);
    klipy(['1'], ['1']);
    type('cat');
    await settle();
    press('ArrowDown');
    press('d', { ctrlKey: true });
    await settle();
    expect(api.setFavorite).toHaveBeenLastCalledWith('klipy', '1', true);
    expect(options()).toEqual(['1, favorito', '1']);

    const favorite = (source: OnlineSource) => ({ ...sticker('1', source), favorite: true });
    api.listFavorites.mockResolvedValue({
      local: [],
      online: [listed('klipy', [favorite('klipy')]), listed('klipyGif', [favorite('klipyGif')])],
    });
    type('');
    await openTab('favorites');
    press('ArrowDown');
    press('ArrowDown');
    press('d', { ctrlKey: true });
    await settle();
    expect(api.setFavorite).toHaveBeenLastCalledWith('klipyGif', '1', false);
    expect(options()).toEqual(['1, favorito']);
    expect(find('h2')!.textContent).toBe('Stickers');
    // The highlight moves to the neighbour of the removed one.
    expect(activeId()).toBe('sticker-0');
  });

  it('returns focus to the search box when a status button disappears', async () => {
    document.body.append(fixture.nativeElement);
    api.chooseFolder.mockResolvedValue(settings);
    await openTab('mine');
    TestBed.inject(SettingsStore).apply({ ...settings, folder: null });
    await settle();
    const button = find<HTMLButtonElement>('.status button')!;
    button.focus();
    button.click();
    await settle();
    expect(document.activeElement).toBe(input);
    fixture.nativeElement.remove();
  });

  it('leaves the own stickers out of home until there is a folder', async () => {
    klipy(['s'], ['g']);
    TestBed.inject(SettingsStore).apply({ ...settings, folder: null });
    type('cat');
    await settle();
    const headings = Array.from(fixture.nativeElement.querySelectorAll('h2'), (h) =>
      (h as HTMLElement).textContent!.trim(),
    );
    expect(headings).toEqual(['Stickers', 'GIF']);
    expect(find('.message button')).toBeNull();
    expect(input.placeholder).toBe('Buscar en KLIPY');
    press('Enter');
    await settle();
    expect(api.useSticker.mock.lastCall!.slice(0, 2)).toEqual(['klipy', 's']);
  });

  it('leaves the own stickers out of home when there is nothing to show from them', async () => {
    klipy(['s'], ['g']);
    api.listLocal.mockResolvedValue([]);
    type('cat');
    // Until the folder answers, Enter must not skip it.
    press('Enter');
    expect(api.useSticker).not.toHaveBeenCalled();
    await settle();
    const headings = () =>
      Array.from(fixture.nativeElement.querySelectorAll('h2') as NodeListOf<HTMLElement>, (h) =>
        h.textContent!.trim(),
      );
    expect(headings()).toEqual(['Stickers', 'GIF']);
    api.listLocal.mockRejectedValue({ code: 'folderMissing', message: '' });
    type('dog');
    await settle();
    expect(headings()).toEqual(['Míos', 'Stickers', 'GIF']);
  });

  it('lets a newer choice replace a slow one, showing that it is preparing', async () => {
    const notice = () => fixture.nativeElement.querySelector('.notice')?.textContent.trim();
    const finish: (() => void)[] = [];
    api.useSticker.mockImplementation(() => new Promise<void>((done) => finish.push(done)));
    press('Enter', { ctrlKey: true });
    await settle();
    expect(notice()).toBe('Preparando…');
    press('ArrowDown');
    press('ArrowRight');
    await settle();
    press('Enter');
    expect(api.useSticker).toHaveBeenLastCalledWith('local', 'b', 'paste');
    await settle();
    finish[0]();
    await settle();
    expect(notice()).toBe('Preparando…');
    finish[1]();
    await settle();
    expect(notice()).toBeUndefined();
  });

  it('renders a huge folder by pages', async () => {
    api.listLocal.mockResolvedValue(Array.from({ length: 500 }, (_, i) => sticker(`s${i}`)));
    await openTab('mine');
    type('s');
    await settle();
    const rendered = () => fixture.nativeElement.querySelectorAll('[role="option"]').length;
    expect(rendered()).toBe(200);
    press('ArrowDown');
    await settle();
    press('End');
    await settle();
    expect(rendered()).toBe(500);
  });

  it('offers to create a sticker first in Míos, even with the folder empty', async () => {
    const create = () => find('[aria-label="Crear sticker"]');
    const made = vi.fn<(image: Blob | null) => void>();
    fixture.componentInstance.makerRequested.subscribe(made);
    expect(create()).toBeNull();
    await openTab('mine');
    expect(create()!.closest('[role="listbox"], [role="group"]')).toBeNull();
    expect(find('.cells')!.firstElementChild).toBe(create());
    create()!.click();
    expect(made).toHaveBeenCalledWith(null);
    type('a');
    await settle();
    expect(create()).toBeNull();
    api.listLocal.mockResolvedValue([]);
    type('');
    await settle();
    expect(create()).not.toBeNull();
    expect(find('.status')!.textContent!.trim()).toBe(
      'Tu carpeta está vacía. Crea un sticker o agrega imágenes.',
    );
    api.listLocal.mockRejectedValue({ code: 'folderMissing', message: '' });
    await openTab('home');
    await openTab('mine');
    showPanel();
    await settle();
    await openTab('mine');
    expect(create()).toBeNull();
  });

  it('moves with the arrows next to the create button', async () => {
    api.listLocal.mockResolvedValue(ids('s', 8).map((id) => sticker(id)));
    await openTab('mine');
    // Rows: create + 0 1 2, then 3 4 5 6, then 7.
    for (const [key, expected] of [
      ['ArrowDown', 0],
      ['ArrowDown', 4],
      ['ArrowLeft', 3],
      ['ArrowUp', 0],
      ['ArrowRight', 1],
      ['ArrowDown', 5],
      ['ArrowDown', 7],
    ] as const) {
      press(key);
      await settle();
      expect(activeId()).toBe(`sticker-${expected}`);
    }
  });

  it('takes a pasted picture to the maker, and leaves pasted text alone', async () => {
    const made = vi.fn<(image: Blob | null) => void>();
    fixture.componentInstance.makerRequested.subscribe(made);
    const image = new File(['x'], 'image.png', { type: 'image/png' });
    const paste = (files: File[], text = '') => {
      const event = new Event('paste', { bubbles: true, cancelable: true });
      Object.assign(event, { clipboardData: { files, getData: () => text } });
      input.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(paste([], 'cat')).toBe(false);
    expect(paste([image], 'cat')).toBe(false);
    expect(made).not.toHaveBeenCalled();
    expect(paste([image])).toBe(true);
    expect(made).toHaveBeenCalledWith(image);

    TestBed.inject(SettingsStore).apply({ ...settings, folder: null });
    await settle();
    expect(paste([image])).toBe(true);
    await settle();
    expect(announced()).toBe('Elige una carpeta para crear stickers.');
    expect(made).toHaveBeenCalledTimes(1);
  });

  it('filters local favorites by every word, ignoring accents', async () => {
    api.listFavorites.mockResolvedValue({
      local: [{ ...sticker('gatos/a'), title: 'Canción feliz' }, sticker('b')],
      online: [],
    });
    press('Tab', { ctrlKey: true, shiftKey: true });
    type('gatos CANCION');
    await settle();
    expect(fixture.nativeElement.querySelectorAll('[role="option"]').length).toBe(1);
  });

  describe('with two providers', () => {
    const answer = async (source: OnlineSource) =>
      results(source, source.startsWith('giphy') ? `${source}-g` : `${source}-k`);
    const apply = async (next: Settings) => {
      TestBed.inject(SettingsStore).apply(next);
      await settle();
    };
    const selector = () => find('[role="group"][aria-label="Buscador"]');
    const choose = async (name: string) => {
      Array.from(selector()!.querySelectorAll('button'))
        .find((button) => button.textContent!.trim() === name)!
        .click();
      await settle();
    };

    beforeEach(() => {
      api.searchOnline.mockImplementation(answer);
      api.setProvider.mockResolvedValue(onGiphy);
    });

    it('shows the selector only when both keys exist', async () => {
      await openTab('stickers');
      expect(selector()).toBeNull();
      expect(find('.attribution')!.textContent).toBe('Con tecnología de KLIPY');
      await apply(bothKeys);
      expect(selector()!.querySelectorAll('button').length).toBe(2);
      await openTab('gifs');
      expect(selector()).not.toBeNull();
    });

    it('keeps the selector when the search fails, to switch back', async () => {
      api.searchOnline.mockRejectedValue({ code: 'offline', message: '' });
      await apply(onGiphy);
      await openTab('gifs');
      expect(find('.status')).not.toBeNull();
      expect(selector()).not.toBeNull();
    });

    it('shows only the new provider, even when the old one answers late', async () => {
      const slow = deferred<unknown>();
      api.searchOnline.mockImplementation((source: OnlineSource) =>
        source === 'klipy' ? slow.promise : answer(source),
      );
      await apply(bothKeys);
      await openTab('stickers');
      await choose('GIPHY');
      expect(api.setProvider).toHaveBeenLastCalledWith('giphy');
      expect(options()).toEqual(['giphy-g']);
      slow.resolve(results('klipy', 'late'));
      await settle();
      expect(options()).toEqual(['giphy-g']);
      expect(find('.attribution')!.textContent).toBe('Powered By GIPHY');
      press('Enter');
      expect(api.useSticker).toHaveBeenLastCalledWith('giphy', 'giphy-g', 'paste');
    });

    it('drops the highlight and goes back to the top on switching', async () => {
      await apply(bothKeys);
      await openTab('stickers');
      press('ArrowDown');
      await settle();
      expect(activeId()).toBe('sticker-0');
      find('#results')!.scrollTop = 40;
      await choose('GIPHY');
      expect(activeId()).toBeNull();
      expect(find('#results')!.scrollTop).toBe(0);
      api.setProvider.mockResolvedValue(bothKeys);
      await choose('KLIPY');
      expect(activeId()).toBeNull();
    });

    it('asks GIPHY again on each opening, but not KLIPY', async () => {
      const calls = (prefix: string) =>
        api.searchOnline.mock.calls.filter(([source]) => String(source).startsWith(prefix)).length;
      api.getSettings.mockResolvedValue(onGiphy);
      await apply(onGiphy);
      expect([calls('klipy'), calls('giphy')]).toEqual([2, 2]);
      showPanel();
      await settle();
      expect([calls('klipy'), calls('giphy')]).toEqual([2, 4]);
      api.getSettings.mockResolvedValue(bothKeys);
      await apply(bothKeys);
      showPanel();
      await settle();
      expect([calls('klipy'), calls('giphy')]).toEqual([2, 4]);
    });

    it('waits for the favorites of each opening instead of saying there are none', async () => {
      const favorites = (id: string) => ({
        local: [],
        online: [listed('giphy', [sticker(id, 'giphy')])],
      });
      api.listFavorites.mockResolvedValueOnce(favorites('old'));
      await openTab('favorites');
      expect(options()).toEqual(['old']);
      const [late, slow] = [deferred<unknown>(), deferred<unknown>()];
      api.listFavorites.mockReturnValueOnce(late.promise).mockReturnValueOnce(slow.promise);
      await openTab('home');
      await openTab('favorites');
      showPanel();
      await settle();
      late.resolve(favorites('late'));
      await openTab('favorites');
      expect(options()).toEqual([]);
      expect(find('#results')!.getAttribute('aria-busy')).toBe('true');
      expect(find('.status')).toBeNull();
      slow.resolve(favorites('new'));
      await settle();
      expect(options()).toEqual(['new']);
    });

    it('focuses the search box once it names the chosen provider', async () => {
      document.body.append(fixture.nativeElement);
      await apply(bothKeys);
      await openTab('stickers');
      const named: string[] = [];
      input.addEventListener('focus', () => named.push(input.getAttribute('aria-label')!));
      find('[aria-label="Buscador"] button')!.focus();
      await choose('GIPHY');
      expect(named).toEqual(['Buscar stickers en GIPHY']);
      find('[aria-label="Buscador"] button')!.focus();
      await choose('GIPHY');
      expect(named.length).toBe(2);
      fixture.nativeElement.remove();
    });

    it('names the provider in the placeholder', async () => {
      const expected = async (name: string) => {
        for (const [tab, text] of [
          ['home', `Buscar en tus stickers y en ${name}`],
          ['mine', 'Buscar en tus stickers'],
          ['stickers', `Buscar stickers en ${name}`],
          ['gifs', `Buscar GIF en ${name}`],
          ['favorites', 'Filtrar tus favoritos'],
        ]) {
          await openTab(tab);
          expect(input.placeholder).toBe(text);
        }
      };
      api.listFavorites.mockResolvedValue({ local: [], online: [] });
      await expected('KLIPY');
      await apply(onGiphy);
      await expected('GIPHY');
      await apply({ ...onGiphy, folder: null });
      await openTab('home');
      expect(input.placeholder).toBe('Buscar en GIPHY');
    });

    it('lists the favorites of the four sources apart, removing from one only', async () => {
      const sources = ['klipy', 'klipyGif', 'giphy', 'giphyGif'] as const;
      api.listFavorites.mockResolvedValue({
        local: [],
        online: sources.map((source) =>
          listed(source, [{ ...sticker('1', source), title: source, favorite: true }]),
        ),
      });
      await apply(bothKeys);
      await openTab('favorites');
      const texts = (selector: string) =>
        Array.from(fixture.nativeElement.querySelectorAll(selector) as NodeListOf<HTMLElement>).map(
          (element) => element.textContent!.trim(),
        );
      expect(texts('h2')).toEqual(['Stickers', 'GIF', 'Stickers', 'GIF']);
      expect(texts('.attribution')).toEqual([
        'Con tecnología de KLIPY',
        'Con tecnología de KLIPY',
        'Powered By GIPHY',
        'Powered By GIPHY',
      ]);
      for (let i = 0; i < 3; i++) press('ArrowDown');
      press('d', { ctrlKey: true });
      await settle();
      expect(api.setFavorite).toHaveBeenLastCalledWith('giphy', '1', false);
      expect(options()).toEqual(['klipy, favorito', 'klipyGif, favorito', 'giphyGif, favorito']);
    });
  });
});
