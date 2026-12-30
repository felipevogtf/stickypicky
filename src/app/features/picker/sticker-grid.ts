import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { Sticker } from '../../core/models';
import { StickerApi } from '../../core/sticker-api';
import { texts } from '../../core/texts';

/** The widest a section gets. */
export const COLUMNS = 4;
/** Stickers rendered at a time: a folder can hold thousands. */
export const PAGE_SIZE = 200;
export const GRID_ID = 'sticker-grid';
export const cellId = (index: number) => `sticker-${index}`;
/** A sticker and a GIF may share the id. */
export const stickerKey = ({ source, id }: Sticker) => `${source}:${id}`;
const sectionId = (key: string) => `section-${key}`;

export interface Action {
  label: string;
  run: () => void;
}

export interface Section {
  key: string;
  /** Visible heading, when the grid has more than one section. */
  heading?: string;
  /** Online providers require it next to their results. */
  attribution?: string;
  columns: number;
  items: Sticker[];
  message?: string;
  action?: Action;
  loading?: boolean;
  /** The typed text is not answered yet, so Enter must not use or skip this section. */
  pending?: boolean;
  /** "See more". */
  more?: () => void;
}

@Component({
  selector: 'app-sticker-grid',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './sticker-grid.html',
  styleUrl: './sticker-grid.scss',
})
export class StickerGrid {
  private readonly api = inject(StickerApi);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly sections = input.required<Section[]>();
  readonly active = input(-1);
  /** Identifies the list being shown; a new one is rendered from its first page. */
  readonly listKey = input('');
  /** Puts the "Crear" button where the first sticker of the first section would be. */
  readonly creatable = input(false);
  readonly createRequested = output<void>();
  readonly chosen = output<Sticker>();
  readonly favoriteToggled = output<Sticker>();

  protected readonly texts = computed(() => texts().picker);
  protected readonly gridId = GRID_ID;
  protected readonly cellId = cellId;
  protected readonly sectionId = sectionId;
  protected readonly placeholders = Array.from({ length: 2 * COLUMNS }, (_, i) => i);
  private readonly broken = signal<ReadonlySet<string>>(new Set());

  private readonly limit = linkedSignal<{ key: string; active: number }, number>({
    source: () => ({ key: this.listKey(), active: this.active() }),
    computation: ({ key, active }, previous) => {
      let limit = previous?.source.key === key ? previous.value : PAGE_SIZE;
      while (active >= limit - COLUMNS) limit += PAGE_SIZE;
      return limit;
    },
  });

  protected readonly view = computed(() => {
    let index = 0;
    return this.sections().map((section) => ({
      ...section,
      cells: section.items.slice(0, Math.max(this.limit() - index, 0)).map((sticker) => ({
        key: stickerKey(sticker),
        sticker,
        index: index++,
        src: this.api.previewSrc(sticker),
      })),
    }));
  });

  /**
   * Headings and buttons may not be inside a listbox, so it owns the option groups from outside.
   */
  protected readonly owned = computed(
    () =>
      this.view()
        .filter((section) => section.cells.length)
        .map((section) => sectionId(section.key))
        .join(' ') || null,
  );

  constructor() {
    afterRenderEffect(() => {
      const index = this.active();
      if (index < 0) return;
      const cell = this.host.nativeElement.querySelector(`#${cellId(index)}`);
      cell?.scrollIntoView?.({ block: 'nearest' });
    });
  }

  showMore(): void {
    const total = this.sections().reduce((sum, section) => sum + section.items.length, 0);
    if (this.limit() < total) this.limit.update((limit) => limit + PAGE_SIZE);
  }

  protected isBroken(src: string): boolean {
    return this.broken().has(src);
  }

  protected markBroken(src: string): void {
    this.broken.update((set) => new Set(set).add(src));
  }

  /** Gives failed previews another chance. */
  retryImages(): void {
    this.broken.set(new Set());
  }
}
