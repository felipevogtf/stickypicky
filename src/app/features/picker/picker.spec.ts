import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Settings, Sticker } from '../../core/models';
import { StickerApi } from '../../core/sticker-api';
import { SettingsStore } from '../../core/settings-store';
import { Picker } from './picker';

const sticker = (id: string): Sticker => ({
  source: 'local',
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
};

describe('Picker', () => {
  const api = {
    listLocal: vi.fn(),
    searchKlipy: vi.fn(),
    useSticker: vi.fn(),
    hidePanel: vi.fn(),
    chooseFolder: vi.fn(),
    listFavorites: vi.fn(),
    onPanelShown: vi.fn(),
    previewSrc: (item: Sticker) => item.preview,
  };
  let fixture: ComponentFixture<Picker>;
  let input: HTMLInputElement;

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

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.resetAllMocks();
    api.listLocal.mockResolvedValue([sticker('a'), sticker('b')]);
    api.useSticker.mockResolvedValue(undefined);
    api.hidePanel.mockResolvedValue(undefined);
    api.onPanelShown.mockResolvedValue(() => undefined);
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

  it('does not call KLIPY until Explorar is opened', async () => {
    expect(api.searchKlipy).not.toHaveBeenCalled();
    api.searchKlipy.mockResolvedValue({ items: [], hasNext: false });
    press('Tab', { ctrlKey: true });
    await settle();
    expect(api.searchKlipy).toHaveBeenCalledWith('', 1);
  });

  it('returns focus to the search box when a status button disappears', async () => {
    document.body.append(fixture.nativeElement);
    api.chooseFolder.mockResolvedValue(settings);
    TestBed.inject(SettingsStore).apply({ ...settings, folder: null });
    await settle();
    const button: HTMLButtonElement = fixture.nativeElement.querySelector('.status button');
    button.focus();
    button.click();
    await settle();
    expect(document.activeElement).toBe(input);
    fixture.nativeElement.remove();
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

  it('filters local favorites by every word, ignoring accents', async () => {
    api.listFavorites.mockResolvedValue({
      local: [{ ...sticker('gatos/a'), title: 'Canción feliz' }, sticker('b')],
      klipy: [],
      klipyError: null,
    });
    press('Tab', { ctrlKey: true, shiftKey: true });
    type('gatos CANCION');
    await settle();
    expect(fixture.nativeElement.querySelectorAll('[role="option"]').length).toBe(1);
  });
});
