import {
  ChangeDetectionStrategy,
  Component,
  Injector,
  afterNextRender,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { SettingsStore } from './core/settings-store';
import { StickerApi } from './core/sticker-api';
import { language } from './core/texts';
import { Maker } from './features/maker/maker';
import { Picker } from './features/picker/picker';
import { Settings } from './features/settings/settings';

@Component({
  selector: 'app-root',
  imports: [Maker, Picker, Settings],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The picker stays alive behind the others so its results and cache survive. The maker stays
  // behind the settings, so that its picture is not lost.
  template: `
    <app-picker
      [hidden]="inSettings() || making()"
      (settingsRequested)="inSettings.set(true)"
      (makerRequested)="making.set({ image: $event })"
    />
    @if (making(); as start) {
      <app-maker
        [hidden]="inSettings()"
        [image]="start.image"
        (back)="closeMaker()"
        (saved)="onSaved()"
      />
    }
    @if (inSettings()) {
      <app-settings (back)="closeSettings()" />
    }
  `,
  host: {
    '(document:dragover)': 'refuseDrop($event)',
    '(document:drop)': 'refuseDrop($event)',
  },
})
export class App {
  private readonly injector = inject(Injector);
  private readonly picker = viewChild.required(Picker);
  private readonly maker = viewChild(Maker);
  protected readonly inSettings = signal(false);
  /** Set while the maker is open. */
  protected readonly making = signal<{ image: Blob | null } | null>(null);

  constructor() {
    const store = inject(SettingsStore);
    effect(() => {
      const accent = store.settings()?.accent;
      if (accent) document.documentElement.style.setProperty('--windows-accent', accent);
    });
    effect(() => {
      document.documentElement.lang = language();
    });
    void store.load();
    const api = inject(StickerApi);
    // Every opening starts on the stickers; the tray sends `open-settings` right after showing.
    void api.onPanelShown(() => this.closeSettings());
    // After the render that closes them, so that they never reopen on an inner view.
    void api.onOpenSettings(() => this.afterRender(() => this.inSettings.set(true)));
  }

  /** Focus waits for the render: a hidden view cannot take it. */
  protected closeSettings(): void {
    this.inSettings.set(false);
    this.afterRender(() => {
      const maker = this.maker();
      if (maker) maker.focus();
      else this.picker().focusSearch();
    });
  }

  protected closeMaker(): void {
    this.making.set(null);
    this.afterRender(() => this.picker().focusSearch());
  }

  protected onSaved(): void {
    this.making.set(null);
    this.afterRender(() => this.picker().showSaved());
  }

  /** A file or link dropped outside the maker would make the WebView leave the panel for it. */
  protected refuseDrop(event: DragEvent): void {
    const data = event.dataTransfer;
    // The maker takes its own; dragged text may still go into a box.
    if (event.defaultPrevented || !data) return;
    if (!data.types.includes('Files') && !data.types.includes('text/uri-list')) return;
    event.preventDefault();
    data.dropEffect = 'none';
  }

  private afterRender(work: () => void): void {
    afterNextRender(work, { injector: this.injector });
  }
}
