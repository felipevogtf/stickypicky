import {
  ChangeDetectionStrategy,
  Component,
  Injector,
  afterNextRender,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { SettingsStore } from './core/settings-store';
import { StickerApi } from './core/sticker-api';
import { Picker } from './features/picker/picker';
import { Settings } from './features/settings/settings';

@Component({
  selector: 'app-root',
  imports: [Picker, Settings],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The picker stays alive behind the settings so its results and cache survive.
  template: `
    <app-picker [hidden]="inSettings()" (settingsRequested)="inSettings.set(true)" />
    @if (inSettings()) {
      <app-settings (back)="closeSettings()" />
    }
  `,
})
export class App {
  private readonly injector = inject(Injector);
  private readonly picker = viewChild.required(Picker);
  protected readonly inSettings = signal(false);

  constructor() {
    void inject(SettingsStore).load();
    const api = inject(StickerApi);
    // Every opening starts on the stickers; the tray sends `open-settings` right after showing.
    void api.onPanelShown(() => this.closeSettings());
    void api.onOpenSettings(() => this.inSettings.set(true));
  }

  /** Focus waits for the render: a hidden picker cannot take it. */
  protected closeSettings(): void {
    this.inSettings.set(false);
    afterNextRender(() => this.picker().focusSearch(), { injector: this.injector });
  }
}
