import { ComponentFixture, TestBed } from '@angular/core/testing';
import { App } from './app';
import { Settings } from './core/models';
import { StickerApi } from './core/sticker-api';

const settings: Settings = {
  shortcut: 'Super+Shift+Period',
  shortcutError: null,
  folder: null,
  autostart: false,
  hasKlipyKey: false,
  hasGiphyKey: false,
  ownKlipyKey: false,
  accent: '#3f3f3f',
  provider: 'klipy',
  language: 'es',
  languageChoice: null,
  version: '1.1.0',
};

describe('App', () => {
  it('returns from settings with the search box focused when the panel is shown', async () => {
    const shown: (() => void)[] = [];
    const api = {
      getSettings: async () => settings,
      onPanelShown: async (handler: () => void) => {
        shown.push(handler);
        return () => undefined;
      },
      onOpenSettings: async () => () => undefined,
    };
    TestBed.configureTestingModule({ providers: [{ provide: StickerApi, useValue: api }] });
    const fixture = TestBed.createComponent(App);
    const host: HTMLElement = fixture.nativeElement;
    document.body.append(host);
    await fixture.whenStable();
    expect(document.documentElement.lang).toBe('es');

    host.querySelector<HTMLButtonElement>('[aria-label="Ajustes"]')!.click();
    await fixture.whenStable();
    expect(host.querySelector('app-settings')).not.toBeNull();

    shown.forEach((handler) => handler());
    await fixture.whenStable();
    expect(host.querySelector('app-settings')).toBeNull();
    expect(document.activeElement).toBe(host.querySelector('input[role="combobox"]'));
    host.remove();
  });

  describe('with the maker', () => {
    const shown: (() => void)[] = [];
    const openSettings: (() => void)[] = [];
    const api = {
      getSettings: async () => ({ ...settings, folder: 'C:\\s' }),
      listLocal: vi.fn(async () => []),
      keepOpen: async () => undefined,
      onPanelShown: async (handler: () => void) => {
        shown.push(handler);
        return () => undefined;
      },
      onOpenSettings: async (handler: () => void) => {
        openSettings.push(handler);
        return () => undefined;
      },
    };
    let fixture: ComponentFixture<App>;
    let host: HTMLElement;

    const settle = async () => {
      // The local search waits a little before asking.
      await new Promise((done) => setTimeout(done, 150));
      await fixture.whenStable();
    };
    const find = <T extends HTMLElement = HTMLElement>(selector: string) =>
      host.querySelector(selector) as T;
    const searchBox = () => find('input[role="combobox"]');
    const maker = () => find('app-maker');

    beforeEach(async () => {
      shown.length = openSettings.length = 0;
      TestBed.configureTestingModule({ providers: [{ provide: StickerApi, useValue: api }] });
      fixture = TestBed.createComponent(App);
      host = fixture.nativeElement;
      document.body.append(host);
      await settle();
      find('#tab-mine').click();
      await settle();
      find('[aria-label="Crear sticker"]').click();
      await settle();
    });
    afterEach(() => host.remove());

    it('stays open and keeps the focus when the panel is shown again', async () => {
      expect(find('app-picker').hidden).toBe(true);
      expect(document.activeElement).toBe(find('app-maker [aria-label="Volver"]'));
      shown.forEach((handler) => handler());
      await settle();
      expect(maker()).not.toBeNull();
      expect(maker().contains(document.activeElement)).toBe(true);
    });

    it('waits behind the settings', async () => {
      const behind = maker();
      openSettings.forEach((handler) => handler());
      await settle();
      expect(behind.hidden).toBe(true);
      expect(find('app-settings')).not.toBeNull();
      shown.forEach((handler) => handler());
      await settle();
      expect(find('app-settings')).toBeNull();
      expect(maker()).toBe(behind);
      expect(behind.hidden).toBe(false);
      expect(behind.contains(document.activeElement)).toBe(true);
    });

    it('opens the settings from the tray on their first view', async () => {
      openSettings.forEach((handler) => handler());
      await settle();
      find('[data-view="language"]').click();
      await settle();
      // The tray shows the panel and asks for the settings back to back.
      shown.forEach((handler) => handler());
      openSettings.forEach((handler) => handler());
      await settle();
      expect(find('app-settings h1').textContent).toBe('Ajustes');
    });

    it('takes the accent color of Windows', () => {
      const root = document.documentElement.style;
      expect(root.getPropertyValue('--windows-accent')).toBe('#3f3f3f');
    });

    it('goes back to the search box', async () => {
      find('app-maker [aria-label="Volver"]').click();
      await settle();
      expect(maker()).toBeNull();
      expect(document.activeElement).toBe(searchBox());
    });

    it('shows Míos, reloaded and without a search, after saving', async () => {
      // Saving itself is covered by the maker's own tests.
      const instance = fixture.debugElement.query((node) => node.name === 'app-maker');
      const calls = api.listLocal.mock.calls.length;
      instance.componentInstance.saved.emit();
      await settle();
      expect(maker()).toBeNull();
      expect(find('#tab-mine').getAttribute('aria-selected')).toBe('true');
      expect(api.listLocal.mock.calls.length).toBeGreaterThan(calls);
      expect(find('.notice').textContent!.trim()).toBe('Sticker guardado');
      expect(document.activeElement).toBe(searchBox());
    });

    it('does not let a file dropped elsewhere take over the panel', () => {
      const send = (type: string, types: string[]) => {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.assign(event, { dataTransfer: { types } });
        document.body.dispatchEvent(event);
        return event.defaultPrevented;
      };
      expect(send('dragover', ['Files'])).toBe(true);
      expect(send('drop', ['text/uri-list'])).toBe(true);
      expect(send('dragover', ['text/plain'])).toBe(false);
    });
  });
});
