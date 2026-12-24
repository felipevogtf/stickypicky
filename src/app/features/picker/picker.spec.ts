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
  animated: false,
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
});
