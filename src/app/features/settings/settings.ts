import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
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

type View = 'main' | 'language' | 'keys';
type Field = 'shortcut' | 'folder' | 'autostart' | 'language' | Provider;

@Component({
  selector: 'app-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './settings.html',
  styleUrl: './settings.scss',
  host: { '(keydown.escape)': 'goBack()' },
})
export class Settings {
  private readonly api = inject(StickerApi);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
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

  protected readonly view = signal<View>('main');
  protected readonly title = computed(() => {
    const { settings, options } = texts();
    return { main: settings, language: options.language, keys: options.searchKeys }[this.view()];
  });
  protected readonly languageName = computed(() => {
    const choice = this.store.settings()?.languageChoice ?? null;
    return this.languages.find(({ id }) => id === choice)?.name ?? texts().options.automatic;
  });
  protected readonly keysStatus = computed(() => {
    const settings = this.store.settings();
    const names = [settings?.hasKlipyKey && 'KLIPY', settings?.hasGiphyKey && 'GIPHY'].filter(
      Boolean,
    );
    if (!names.length) return texts().options.keyMissing;
    if (names.length === 1 && settings?.hasKlipyKey && !settings.ownKlipyKey)
      return texts().options.klipyIncluded;
    return names.join(' · ');
  });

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

  /** The row that opened the view is gone while it shows, so the focus goes and comes back by hand. */
  protected open(view: View): void {
    this.failure.set(null);
    this.view.set(view);
    this.backButton().nativeElement.focus();
  }

  protected goBack(): void {
    const from = this.view();
    if (from === 'main') {
      this.back.emit();
      return;
    }
    this.failure.set(null);
    this.view.set('main');
    afterNextRender(
      () => this.host.nativeElement.querySelector<HTMLElement>(`[data-view=${from}]`)?.focus(),
      { injector: this.injector },
    );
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
