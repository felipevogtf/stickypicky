import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Language, Settings as Model } from '../../core/models';
import { SettingsStore } from '../../core/settings-store';
import { StickerApi } from '../../core/sticker-api';
import { Settings } from './settings';

const settings: Model = {
  shortcut: 'Super+Shift+Space',
  shortcutError: null,
  folder: null,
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

describe('Settings', () => {
  const api = { setLanguage: vi.fn() };
  let fixture: ComponentFixture<Settings>;
  let host: HTMLElement;

  const pressed = () => host.querySelector('.choices [aria-pressed="true"]')!.textContent!.trim();
  const choose = async (name: string) => {
    Array.from(host.querySelectorAll<HTMLButtonElement>('.choices button'))
      .find((button) => button.textContent!.trim() === name)!
      .click();
    await fixture.whenStable();
  };

  beforeEach(async () => {
    vi.resetAllMocks();
    api.setLanguage.mockImplementation(async (choice: Language | null) => ({
      ...settings,
      language: choice ?? 'es',
      languageChoice: choice,
    }));
    TestBed.configureTestingModule({ providers: [{ provide: StickerApi, useValue: api }] });
    TestBed.inject(SettingsStore).apply(settings);
    fixture = TestBed.createComponent(Settings);
    host = fixture.nativeElement;
    await fixture.whenStable();
  });

  it('changes the language at once, and back to the one of Windows', async () => {
    const store = TestBed.inject(SettingsStore);
    expect(host.querySelector('h1')!.textContent).toBe('Ajustes');
    expect(pressed()).toBe('Automático');

    await choose('English');
    expect(api.setLanguage).toHaveBeenLastCalledWith('en');
    expect(host.querySelector('h1')!.textContent).toBe('Settings');
    expect(host.querySelector('.keys')!.textContent).toContain('Space');
    expect(pressed()).toBe('English');
    expect(store.resultsVersion()).toBe(1);

    await choose('Automatic');
    expect(api.setLanguage).toHaveBeenLastCalledWith(null);
    expect(host.querySelector('h1')!.textContent).toBe('Ajustes');
    // The same language, only chosen by hand: nothing to search again.
    await choose('Español');
    expect(store.resultsVersion()).toBe(2);
  });

  it('keeps the language and says so when it cannot be saved', async () => {
    api.setLanguage.mockRejectedValue({ code: 'unexpected', message: 'No se pudo.' });
    await choose('English');
    expect(host.querySelector('h1')!.textContent).toBe('Ajustes');
    expect(host.textContent).toContain('No se pudo.');
  });

  it('shows the version', () => {
    expect(host.textContent).toContain('StickyPicky 1.1.0');
  });
});
