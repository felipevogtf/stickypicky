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

  const pressed = () =>
    host
      .querySelector('[aria-pressed="true"] [lang], [aria-pressed="true"] .name > span')!
      .textContent!.trim();
  const click = async (selector: string, text = '') => {
    Array.from(host.querySelectorAll<HTMLButtonElement>(selector))
      .find((button) => button.textContent!.trim().startsWith(text))!
      .click();
    await fixture.whenStable();
  };
  const choose = (name: string) => click('[aria-pressed]', name);
  const title = () => host.querySelector('h1')!.textContent;
  const row = (view: string) => host.querySelector<HTMLElement>(`[data-view=${view}]`)!;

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
    expect(title()).toBe('Ajustes');
    expect(row('language').textContent).toContain('Automático');
    await click('[data-view=language]');
    expect(title()).toBe('Idioma');
    expect(pressed()).toBe('Automático');

    await choose('English');
    expect(api.setLanguage).toHaveBeenLastCalledWith('en');
    expect(title()).toBe('Language');
    expect(pressed()).toBe('English');
    expect(store.resultsVersion()).toBe(1);

    await click('header button');
    expect(title()).toBe('Settings');
    expect(host.querySelector('.keys')!.textContent).toContain('Space');
    expect(row('language').textContent).toContain('English');
    await click('[data-view=language]');

    await choose('Automatic');
    expect(api.setLanguage).toHaveBeenLastCalledWith(null);
    expect(title()).toBe('Idioma');
    // The same language, only chosen by hand: nothing to search again.
    await choose('Español');
    expect(store.resultsVersion()).toBe(2);
  });

  it('keeps the language and says so when it cannot be saved', async () => {
    api.setLanguage.mockRejectedValue({ code: 'unexpected', message: 'No se pudo.' });
    await click('[data-view=language]');
    await choose('English');
    expect(title()).toBe('Idioma');
    expect(pressed()).toBe('Automático');
    expect(host.textContent).toContain('No se pudo.');

    await click('header button');
    expect(host.textContent).not.toContain('No se pudo.');
  });

  it.each(['language', 'keys'])('goes from the %s back to its row, then out', async (view) => {
    document.body.append(host);
    const back = vi.fn();
    fixture.componentInstance.back.subscribe(back);
    const escape = async () => {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
      await fixture.whenStable();
    };

    await click(`[data-view=${view}]`);
    expect(document.activeElement).toBe(host.querySelector('header button'));
    await escape();
    expect(title()).toBe('Ajustes');
    expect(document.activeElement).toBe(row(view));
    expect(back).not.toHaveBeenCalled();

    await escape();
    expect(back).toHaveBeenCalledOnce();
  });

  it('explains the shortcut only while it changes', async () => {
    const button = host.querySelector<HTMLButtonElement>('.secondary')!;
    expect(host.textContent).not.toContain('Esc cancela');
    await click('.secondary', 'Cambiar');
    expect(host.textContent).toContain('Esc cancela');
    button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();
    expect(host.textContent).not.toContain('Esc cancela');
    expect(title()).toBe('Ajustes');
  });

  it.each([
    [{}, 'KLIPY incluida'],
    [{ ownKlipyKey: true }, 'KLIPY'],
    [{ hasGiphyKey: true }, 'KLIPY · GIPHY'],
    [{ hasKlipyKey: false, hasGiphyKey: true }, 'GIPHY'],
    [{ hasKlipyKey: false }, 'Falta una clave'],
  ])('sums up the keys: %o', async (change, status) => {
    TestBed.inject(SettingsStore).apply({ ...settings, ...change });
    await fixture.whenStable();
    expect(row('keys').querySelector('.hint')!.textContent).toBe(status);
  });

  it('shows the version', () => {
    expect(host.textContent).toContain('StickyPicky 1.1.0');
  });
});
