import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { errorText } from '../../core/app-error';
import { AppError, Language, Provider } from '../../core/models';
import { SettingsStore } from '../../core/settings-store';
import { StickerApi } from '../../core/sticker-api';
import { texts } from '../../core/texts';
import { heldModifiers, keycaps, toAccelerator } from './accelerator';

type Field = 'shortcut' | 'folder' | 'autostart' | 'language' | Provider;

@Component({
  selector: 'app-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './settings.html',
  styleUrl: './settings.scss',
  host: { '(keydown.escape)': 'back.emit()' },
})
export class Settings {
  private readonly api = inject(StickerApi);
  protected readonly store = inject(SettingsStore);

  protected readonly providers = [
    { id: 'klipy', name: 'KLIPY', site: 'partner.klipy.com', saved: 'ownKlipyKey' },
    { id: 'giphy', name: 'GIPHY', site: 'developers.giphy.com', saved: 'hasGiphyKey' },
  ] as const;

  /** Each language in its own words, for whoever cannot read the current one. */
  protected readonly languages = [
    { id: null, name: null },
    { id: 'es', name: 'Español' },
    { id: 'en', name: 'English' },
  ] as const;
  protected readonly texts = texts;

  readonly back = output<void>();
  private readonly backButton = viewChild.required<ElementRef<HTMLButtonElement>>('backButton');

  /** Decided once: it must not close by itself after saving a key. */
  protected readonly advancedOpen = this.store.settings()?.hasKlipyKey === false;

  protected readonly recording = signal(false);
  protected readonly held = signal<string[]>([]);
  private readonly failure = signal<{ field: Field; text: string } | null>(null);

  protected readonly shortcutKeys = computed(() => {
    const shortcut = this.store.settings()?.shortcut;
    return shortcut ? keycaps(shortcut) : [];
  });
  protected readonly heldKeys = computed(() => keycaps(this.held().join('+')).filter(Boolean));

  constructor() {
    afterNextRender(() => this.backButton().nativeElement.focus());
  }

  protected errorFor(field: Field): string {
    const failure = this.failure();
    if (failure?.field === field) return failure.text;
    const saved = this.store.settings()?.shortcutError;
    return field === 'shortcut' && saved ? errorText(saved) : '';
  }

  protected startRecording(): void {
    this.failure.set(null);
    this.held.set([]);
    this.recording.set(true);
  }

  protected onRecorderKeydown(event: KeyboardEvent): void {
    if (!this.recording() || event.key === 'Tab') return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') {
      this.recording.set(false);
      return;
    }
    this.held.set(heldModifiers(event));
    const accelerator = toAccelerator(event);
    if (accelerator) {
      this.recording.set(false);
      void this.save('shortcut', async () =>
        this.store.apply(await this.api.setShortcut(accelerator)),
      );
    }
  }

  protected chooseFolder(): void {
    void this.save('folder', () => this.store.chooseFolder());
  }

  protected async setAutostart(input: HTMLInputElement): Promise<void> {
    const saved = await this.save('autostart', async () =>
      this.store.apply(await this.api.setAutostart(input.checked)),
    );
    if (!saved) input.checked = !input.checked;
  }

  protected chooseLanguage(choice: Language | null): void {
    void this.save('language', () => this.store.setLanguage(choice));
  }

  protected async saveKey(
    event: Event,
    provider: Provider,
    input: HTMLInputElement,
  ): Promise<void> {
    event.preventDefault();
    const key = input.value.trim();
    if (key && (await this.save(provider, () => this.store.setKey(provider, key))))
      input.value = '';
  }

  protected deleteKey(provider: Provider): void {
    void this.save(provider, () => this.store.setKey(provider, ''));
  }

  private async save(field: Field, action: () => Promise<void>): Promise<boolean> {
    this.failure.set(null);
    try {
      await action();
      return true;
    } catch (error) {
      this.failure.set({ field, text: errorText(error as AppError) });
      return false;
    }
  }
}
