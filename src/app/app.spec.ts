import { TestBed } from '@angular/core/testing';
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
  provider: 'klipy',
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

    host.querySelector<HTMLButtonElement>('[aria-label="Ajustes"]')!.click();
    await fixture.whenStable();
    expect(host.querySelector('app-settings')).not.toBeNull();

    shown.forEach((handler) => handler());
    await fixture.whenStable();
    expect(host.querySelector('app-settings')).toBeNull();
    expect(document.activeElement).toBe(host.querySelector('input[role="combobox"]'));
    host.remove();
  });
});
