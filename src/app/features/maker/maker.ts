import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { errorText } from '../../core/app-error';
import { AppError, Sticker } from '../../core/models';
import { StickerApi } from '../../core/sticker-api';
import { language, texts } from '../../core/texts';
import {
  Point,
  Rect,
  Size,
  contain,
  fitSize,
  pointBounds,
  toImagePoint,
  visibleBounds,
  whole,
} from './crop';

type Tool = 'pencil' | 'frame';

/** Longer side of the picture while it is being cut. */
const WORKING_SIDE = 1024;
/** Longer side of the saved sticker. */
const STICKER_SIDE = 512;
/** What the automatic cut looks at: more would not make it better. */
const CUTOUT_SIDE = 320;
/** A selection narrower than this on screen is a slip of the hand. */
const MIN_SELECTION = 8;
/** How long the automatic button says that it is done. */
const DONE_MS = 1000;

/** Resizes `target` and fills it with a part of `source`. */
function draw(
  target: HTMLCanvasElement,
  source: CanvasImageSource,
  from: Rect,
  size: Size = from,
): HTMLCanvasElement {
  target.width = size.width;
  target.height = size.height;
  const context = target.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, from.x, from.y, from.width, from.height, 0, 0, size.width, size.height);
  return target;
}

const copy = (source: CanvasImageSource, from: Rect, size?: Size) =>
  draw(document.createElement('canvas'), source, from, size);

async function toPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
  if (!blob) {
    const error: AppError = { code: 'unexpected', message: texts().maker.notPrepared };
    throw error;
  }
  return new Uint8Array(await blob.arrayBuffer());
}

@Component({
  selector: 'app-maker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './maker.html',
  styleUrl: './maker.scss',
  host: {
    '[class.dragging]': 'dragging()',
    '(dragover)': 'onDragOver($event)',
    '(dragleave)': 'onDragLeave($event)',
    '(drop)': 'onDrop($event)',
    // On the document: nothing inside may have the focus.
    '(document:paste)': 'onPaste($event)',
    '(document:keydown.escape)': 'onEscape($event)',
  },
})
export class Maker {
  private readonly api = inject(StickerApi);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** A pasted picture to start with. */
  readonly image = input<Blob | null>(null);
  readonly back = output<void>();
  readonly saved = output<Sticker>();

  private readonly backButton = viewChild.required<ElementRef<HTMLButtonElement>>('backButton');
  private readonly undoButton = viewChild<ElementRef<HTMLButtonElement>>('undoButton');
  private readonly toolButtons = viewChildren<ElementRef<HTMLButtonElement>>('toolButton');
  private readonly view = viewChild.required<ElementRef<HTMLCanvasElement>>('view');

  protected readonly tools: { id: Tool; icon: string }[] = [
    { id: 'pencil', icon: 'M4 20l1-5L16 4l4 4L9 19zm10-14 4 4' },
    { id: 'frame', icon: 'M7 3v14h14M3 7h14v14' },
  ];
  protected readonly tool = signal<Tool>('pencil');
  /** Of the picture on screen; `null` until there is one. */
  protected readonly size = signal<Size | null>(null);
  protected readonly changed = signal(false);
  protected readonly name = signal('');
  protected readonly message = signal('');
  /** What just happened to the picture, for those who cannot see it. */
  protected readonly outcome = signal('');
  protected readonly dragging = signal(false);
  protected readonly saving = signal(false);
  protected readonly removing = signal(false);
  /** For a moment after removing the background. */
  protected readonly removed = signal(false);
  protected readonly texts = texts;
  /** What the pointer has drawn, in image pixels. */
  private readonly stroke = signal<Point[]>([]);
  protected readonly outline = computed(() => {
    const points = this.stroke();
    if (points.length < 2) return '';
    if (this.tool() === 'pencil') return 'M' + points.map(({ x, y }) => `${x} ${y}`).join('L');
    const { x, y, width, height } = pointBounds(points);
    return `M${x} ${y}h${width}v${height}h${-width}z`;
  });

  private original?: HTMLCanvasElement;
  private pointer: number | null = null;
  private latestLoad = 0;
  private closed = false;
  private doneTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    void this.keepOpen(true);
    inject(DestroyRef).onDestroy(() => {
      this.closed = true;
      clearTimeout(this.doneTimer);
      this.latestLoad++;
      void this.keepOpen(false);
    });
    // Messages are kept as they were written: in another language they would be left behind.
    effect(() => {
      language();
      this.message.set('');
      this.outcome.set('');
    });
    afterNextRender(() => {
      this.focus();
      const image = this.image();
      if (image) void this.load(image, '');
    });
  }

  /** Puts the focus inside, unless it is there already. */
  focus(): void {
    if (this.host.nativeElement.contains(document.activeElement)) return;
    const first = this.size() ? this.toolButtons()[0] : this.backButton();
    first.nativeElement.focus();
  }

  protected onFile(picker: HTMLInputElement): void {
    this.take(picker.files, true);
    // So that choosing the same file again is a change.
    picker.value = '';
  }

  protected onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(true);
  }

  protected onDragLeave(event: DragEvent): void {
    // Also fired when moving between children.
    if (!this.host.nativeElement.contains(event.relatedTarget as Node | null)) {
      this.dragging.set(false);
    }
  }

  protected onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(false);
    this.take(event.dataTransfer?.files, true);
  }

  protected onPaste(event: ClipboardEvent): void {
    const files = event.clipboardData?.files;
    // Text goes to the name, even when a picture comes with it. Hidden, the settings are in front.
    const text = event.clipboardData?.getData('text/plain');
    if (!files?.length || text || this.host.nativeElement.hidden) return;
    event.preventDefault();
    this.take(files, false);
  }

  protected onEscape(event: Event): void {
    if (this.host.nativeElement.hidden) return;
    event.preventDefault();
    if (this.pointer !== null) this.cancelStroke();
    // Elsewhere Esc only hides the panel, so here it must not throw the work away at once.
    else if (this.size() && this.message() !== texts().maker.discard)
      this.message.set(texts().maker.discard);
    else this.leave();
  }

  /** Not while saving: it would look cancelled. */
  protected leave(): void {
    if (!this.saving()) this.back.emit();
  }

  protected onPointerDown(event: PointerEvent): void {
    if (event.button !== 0 || this.pointer !== null || this.removing() || this.saving()) return;
    event.preventDefault();
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
    this.pointer = event.pointerId;
    this.message.set('');
    this.stroke.set([this.imagePoint(event)]);
  }

  protected onPointerMove(event: PointerEvent): void {
    if (event.pointerId !== this.pointer) return;
    const point = this.imagePoint(event);
    this.stroke.update((points) =>
      this.tool() === 'frame' ? [points[0], point] : [...points, point],
    );
  }

  protected onPointerUp(event: PointerEvent): void {
    if (event.pointerId !== this.pointer) return;
    this.onPointerMove(event);
    const points = this.stroke();
    this.cancelStroke();
    this.cut(points);
  }

  protected cancelStroke(): void {
    this.pointer = null;
    this.stroke.set([]);
  }

  /** Removes the background of what is on screen. */
  protected async removeBackground(): Promise<void> {
    if (this.removing() || this.saving() || this.pointer !== null) return;
    const request = this.latestLoad;
    const view = this.view().nativeElement;
    this.removing.set(true);
    this.removed.set(false);
    this.message.set('');
    this.outcome.set(texts().maker.removingBackground);
    try {
      const small = copy(view, whole(view), { width: CUTOUT_SIDE, height: CUTOUT_SIDE });
      const context = small.getContext('2d')!;
      // Without transparency, what comes back is only the mask.
      context.globalCompositeOperation = 'destination-over';
      context.fillStyle = '#fff';
      context.fillRect(0, 0, CUTOUT_SIDE, CUTOUT_SIDE);
      const mask = await createImageBitmap(new Blob([await this.api.cutOut(await toPng(small))]));
      // Another picture arrived, or the maker was closed.
      if (request === this.latestLoad) {
        this.keep((view) => view.drawImage(mask, 0, 0, view.canvas.width, view.canvas.height));
        this.changed.set(true);
        this.message.set('');
        this.outcome.set(texts().maker.backgroundRemoved);
        clearTimeout(this.doneTimer);
        this.removed.set(true);
        this.doneTimer = setTimeout(() => this.removed.set(false), DONE_MS);
      }
      mask.close();
    } catch (error) {
      if (request === this.latestLoad) {
        this.outcome.set('');
        this.message.set(errorText(error as AppError));
      }
    } finally {
      // A newer picture already did it, and may be on its own removal.
      if (request === this.latestLoad) this.removing.set(false);
    }
  }

  protected undo(): void {
    if (this.removing() || this.saving()) return;
    this.restore();
    this.outcome.set(texts().maker.undone);
  }

  /** Shows the picture as it was loaded. */
  private restore(): void {
    const original = this.original!;
    // The undo button goes away with the changes, and must not take the focus with it.
    if (document.activeElement && document.activeElement === this.undoButton()?.nativeElement) {
      this.toolButtons()
        .find((button) => button.nativeElement.getAttribute('aria-pressed') === 'true')
        ?.nativeElement.focus();
    }
    this.cancelStroke();
    draw(this.view().nativeElement, original, whole(original));
    this.size.set(whole(original));
    this.changed.set(false);
    this.removed.set(false);
    this.message.set('');
    this.outcome.set('');
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.size() || this.saving() || this.removing()) return;
    this.saving.set(true);
    this.message.set('');
    try {
      const png = await this.sticker();
      if (!png) {
        this.message.set(texts().maker.nothingLeft);
        return;
      }
      const sticker = await this.api.saveSticker(this.name().trim(), png);
      if (!this.closed) this.saved.emit(sticker);
    } catch (error) {
      this.message.set(errorText(error as AppError));
    } finally {
      this.saving.set(false);
    }
  }

  private take(files: FileList | null | undefined, named: boolean): void {
    // The maker is about to close, and the picture would be lost.
    if (this.saving()) return;
    const file = Array.from(files ?? []).find((file) => file.type.startsWith('image/'));
    if (!file) {
      this.message.set(texts().maker.notAnImage);
      return;
    }
    // A pasted picture has a made-up name.
    void this.load(file, named ? file.name.replace(/\.[^.]*$/, '') : '');
  }

  /** Only the latest picture asked for is shown. */
  private async load(blob: Blob, name: string): Promise<void> {
    const request = ++this.latestLoad;
    this.message.set('');
    let bitmap: ImageBitmap;
    try {
      // Upright: it follows the EXIF orientation of photos.
      bitmap = await createImageBitmap(blob);
    } catch {
      if (request === this.latestLoad) {
        this.removing.set(false);
        this.outcome.set('');
        this.message.set(texts().maker.unreadable);
      }
      return;
    }
    try {
      if (request !== this.latestLoad) return;
      this.original = copy(bitmap, whole(bitmap), fitSize(bitmap, WORKING_SIDE));
    } finally {
      bitmap.close();
    }
    const first = !this.size();
    this.name.set(name);
    this.removing.set(false);
    this.restore();
    if (first) {
      afterNextRender(() => this.toolButtons()[0].nativeElement.focus(), {
        injector: this.injector,
      });
    }
  }

  private imagePoint(event: PointerEvent): Point {
    const view = this.view().nativeElement;
    const pointer = { x: event.clientX, y: event.clientY };
    return toImagePoint(pointer, view.getBoundingClientRect(), view);
  }

  private cut(points: Point[]): void {
    const view = this.view().nativeElement;
    const box = pointBounds(points);
    const { scale } = contain(view.getBoundingClientRect(), view);
    if (Math.min(box.width, box.height) * scale < MIN_SELECTION) return;
    if (this.tool() === 'frame') {
      const part = copy(view, box);
      draw(view, part, whole(part));
      this.size.set(whole(part));
    } else {
      this.keep((context) => {
        context.beginPath();
        for (const { x, y } of points) context.lineTo(x, y);
        context.fill();
      });
    }
    this.changed.set(true);
    this.outcome.set(texts().maker.cropped);
  }

  /** Makes transparent all that `shape` does not paint. */
  private keep(shape: (context: CanvasRenderingContext2D) => void): void {
    const context = this.view().nativeElement.getContext('2d')!;
    context.save();
    context.globalCompositeOperation = 'destination-in';
    shape(context);
    context.restore();
  }

  /** Without its transparent borders, or `null` when nothing is left. */
  private async sticker(): Promise<Uint8Array | null> {
    const view = this.view().nativeElement;
    const { data } = view.getContext('2d')!.getImageData(0, 0, view.width, view.height);
    const box = visibleBounds(data, view.width);
    if (!box) return null;
    return toPng(copy(view, box, fitSize(box, STICKER_SIDE)));
  }

  private async keepOpen(open: boolean): Promise<void> {
    try {
      await this.api.keepOpen(open);
    } catch (error) {
      this.message.set(errorText(error as AppError));
    }
  }
}
