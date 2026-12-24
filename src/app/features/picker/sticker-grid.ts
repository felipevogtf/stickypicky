import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { Sticker } from '../../core/models';
import { StickerApi } from '../../core/sticker-api';
import { toRows } from './grid-navigation';

export const COLUMNS = 4;
export const GRID_ID = 'sticker-grid';
export const cellId = (index: number) => `sticker-${index}`;

export interface Section {
  key: string;
  /** Visible heading, when the grid has more than one section. */
  heading?: string;
  /** KLIPY requires attribution next to its results. */
  klipy?: boolean;
  items: Sticker[];
  message?: string;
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
  readonly chosen = output<Sticker>();
  readonly favoriteToggled = output<Sticker>();

  protected readonly gridId = GRID_ID;
  protected readonly cellId = cellId;
  private readonly broken = signal<ReadonlySet<string>>(new Set());

  protected readonly view = computed(() => {
    let index = 0;
    return this.sections().map((section) => ({
      ...section,
      rows: toRows(section.items, COLUMNS).map((row) =>
        row.map((sticker) => ({ sticker, index: index++, src: this.api.previewSrc(sticker) })),
      ),
    }));
  });

  constructor() {
    afterRenderEffect(() => {
      const index = this.active();
      if (index < 0) return;
      const cell = this.host.nativeElement.querySelector(`#${cellId(index)}`);
      cell?.scrollIntoView?.({ block: 'nearest' });
    });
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
