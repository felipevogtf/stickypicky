import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Sticker } from '../../core/models';
import { StickerApi } from '../../core/sticker-api';
import { language } from '../../core/texts';
import { Maker } from './maker';

const sticker: Sticker = {
  source: 'local',
  id: 'cat.png',
  title: 'cat',
  preview: 'cat.png',
  favorite: false,
};
const PNG = new Uint8Array([137, 80, 78, 71]);

/** jsdom draws nothing: this records what a canvas is asked to do. */
let alpha = 255;
const context = {
  drawImage: vi.fn(),
  getImageData: (_x: number, _y: number, width: number, height: number) => ({
    data: new Uint8ClampedArray(width * height * 4).fill(alpha),
  }),
  save: vi.fn(),
  restore: vi.fn(),
  beginPath: vi.fn(),
  lineTo: vi.fn(),
  fill: vi.fn(),
  fillRect: vi.fn(),
  canvas: { width: 1024, height: 512 },
};

const bitmap = (width: number, height: number) => ({ width, height, close: vi.fn() });
const file = (name: string, type = 'image/png') => new File(['x'], name, { type });

describe('Maker', () => {
  const api = { keepOpen: vi.fn(), saveSticker: vi.fn(), cutOut: vi.fn() };
  const decode = vi.fn();
  let fixture: ComponentFixture<Maker>;
  let host: HTMLElement;
  const back = vi.fn<() => void>();
  const saved = vi.fn<(item: Sticker) => void>();

  const settle = async () => {
    await new Promise((done) => setTimeout(done));
    await fixture.whenStable();
  };
  const find = <T extends HTMLElement = HTMLElement>(selector: string) =>
    host.querySelector(selector) as T;
  const nameBox = () => find<HTMLInputElement>('[aria-label="Nombre"]');
  const message = () => find('[aria-live]').textContent!.trim();
  const canvas = () => find<HTMLCanvasElement>('canvas');
  const button = (label: string) =>
    Array.from(host.querySelectorAll('button')).find(
      (item) => (item.getAttribute('aria-label') ?? item.textContent!.trim()) === label,
    )!;
  const hidden = (selector: string) => find(selector).hidden;

  const send = (target: EventTarget, type: string, properties: object) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(event, properties);
    target.dispatchEvent(event);
    return event;
  };
  const drop = async (...files: File[]) => {
    send(host, 'drop', { dataTransfer: { files } });
    await settle();
  };
  let text = '';
  const paste = async (...files: File[]) => {
    send(document.body, 'paste', { clipboardData: { files, getData: () => text } });
    await settle();
  };
  const escape = () =>
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  const pointer = (type: string, x: number, y: number) =>
    send(find('.stage'), `pointer${type}`, { button: 0, pointerId: 1, clientX: x, clientY: y });
  const drag = async (from: [number, number], to: [number, number]) => {
    pointer('down', ...from);
    pointer('move', ...to);
    pointer('up', ...to);
    await settle();
  };
  const submit = async () => {
    find<HTMLFormElement>('form').requestSubmit();
    await settle();
  };

  async function create(image: Blob | null = null) {
    fixture = TestBed.createComponent(Maker);
    fixture.componentRef.setInput('image', image);
    fixture.componentInstance.back.subscribe(back);
    fixture.componentInstance.saved.subscribe(saved);
    host = fixture.nativeElement;
    await settle();
  }

  beforeEach(() => {
    language.set('es');
    vi.resetAllMocks();
    alpha = 255;
    text = '';
    api.keepOpen.mockResolvedValue(undefined);
    api.saveSticker.mockResolvedValue(sticker);
    decode.mockResolvedValue(bitmap(2048, 1024));
    vi.stubGlobal('createImageBitmap', decode);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
    HTMLCanvasElement.prototype.toBlob = (done) =>
      done({ arrayBuffer: async () => PNG.buffer } as Blob);
    // The canvas is on screen at the size of the working picture: 1 px is 1 px.
    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      width: 1024,
      height: 512,
    } as DOMRect);
    Element.prototype.setPointerCapture = vi.fn();
    TestBed.configureTestingModule({ providers: [{ provide: StickerApi, useValue: api }] });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('keeps the panel open while it lives, with the focus on the back button', async () => {
    await create();
    expect(api.keepOpen.mock.calls).toEqual([[true]]);
    expect(document.activeElement).toBe(button('Volver'));
    expect([hidden('.empty'), hidden('.editor')]).toEqual([false, true]);
    escape();
    expect(back).toHaveBeenCalledTimes(1);
    fixture.destroy();
    expect(api.keepOpen.mock.calls).toEqual([[true], [false]]);
  });

  it('starts with the pasted picture, unnamed and on the first tool', async () => {
    await create(file('image.png'));
    expect([hidden('.empty'), hidden('.editor')]).toEqual([true, false]);
    expect([canvas().width, canvas().height]).toEqual([1024, 512]);
    expect(nameBox().value).toBe('');
    expect(document.activeElement).toBe(button('Lápiz'));
  });

  it('names the sticker after a chosen or dropped file, but not after a pasted one', async () => {
    await create();
    await drop(file('notes.txt', 'text/plain'), file('gato.feliz.webp', 'image/webp'));
    expect(nameBox().value).toBe('gato.feliz');
    await paste(file('image.png'));
    expect(nameBox().value).toBe('');
    // Like a spreadsheet cell: the text is for the name.
    text = 'Total';
    decode.mockClear();
    await paste(file('image.png'));
    expect(decode).not.toHaveBeenCalled();
  });

  it('highlights a drag, and refuses what is not a picture', async () => {
    await create();
    expect(send(host, 'dragover', {}).defaultPrevented).toBe(true);
    await settle();
    expect(host.classList).toContain('dragging');
    await drop(file('notes.txt', 'text/plain'));
    expect(host.classList).not.toContain('dragging');
    expect(message()).toBe('Eso no es una imagen. Usa PNG, JPG, WebP o GIF.');
    expect(decode).not.toHaveBeenCalled();
  });

  it('says so when the picture cannot be read', async () => {
    await create();
    decode.mockRejectedValue(new Error('broken'));
    await drop(file('a.png'));
    expect(message()).toBe('No se pudo leer la imagen.');
    expect(hidden('.editor')).toBe(true);
  });

  it('drops a slow picture that arrives after a newer one or after closing', async () => {
    await create();
    let finish!: (value: unknown) => void;
    const slow = () => new Promise((done) => (finish = done));
    decode.mockImplementationOnce(slow);
    await drop(file('old.png'));
    await drop(file('new.png'));
    const late = bitmap(10, 10);
    finish(late);
    await settle();
    expect(nameBox().value).toBe('new');
    expect(canvas().width).toBe(1024);
    expect(late.close).toHaveBeenCalled();

    decode.mockImplementationOnce(slow);
    await drop(file('closed.png'));
    fixture.destroy();
    const last = bitmap(10, 10);
    const drawn = context.drawImage.mock.calls.length;
    finish(last);
    await new Promise((done) => setTimeout(done));
    expect(last.close).toHaveBeenCalled();
    expect(context.drawImage.mock.calls.length).toBe(drawn);
  });

  it('crops with the frame and goes back with undo', async () => {
    await create(file('a.png'));
    expect(button('Deshacer')).toBeUndefined();
    button('Marco').click();
    await settle();
    expect(button('Marco').getAttribute('aria-pressed')).toBe('true');
    // Too small to be meant.
    await drag([10, 10], [14, 200]);
    expect(canvas().width).toBe(1024);
    await drag([100, 50], [400, 250]);
    expect([canvas().width, canvas().height]).toEqual([300, 200]);
    button('Deshacer').focus();
    button('Deshacer').click();
    await settle();
    expect([canvas().width, canvas().height]).toEqual([1024, 512]);
    expect(button('Deshacer')).toBeUndefined();
    expect(document.activeElement).toBe(button('Marco'));
  });

  it('cuts along the pencil outline', async () => {
    await create(file('a.png'));
    pointer('down', 100, 100);
    pointer('move', 300, 100);
    pointer('move', 300, 300);
    await settle();
    expect(find('path.dash').getAttribute('d')).toBe('M100 100L300 100L300 300');
    pointer('up', 100, 300);
    await settle();
    expect(context.lineTo.mock.calls.at(-1)).toEqual([100, 300]);
    expect(context.fill).toHaveBeenCalled();
    expect(find('path.dash').getAttribute('d')).toBe('');
    expect(button('Deshacer')).not.toBeUndefined();
  });

  it('removes the background once at a time, and can be undone', async () => {
    await create(file('a.png'));
    let finish!: (value: unknown) => void;
    api.cutOut.mockImplementationOnce(() => new Promise((done) => (finish = done)));
    button('Automático').click();
    await settle();
    button('Automático').click();
    await drag([100, 100], [300, 300]);
    expect(message()).toBe('Quitando el fondo…');
    expect(button('Automático').textContent!.trim()).toBe('Quitando…');
    expect(host.querySelector('.notice')).toBeNull();
    expect(context.fill).not.toHaveBeenCalled();
    escape();
    const mask = bitmap(320, 320);
    decode.mockResolvedValueOnce(mask);
    finish(PNG.buffer);
    await settle();
    expect(api.cutOut.mock.calls).toEqual([[PNG]]);
    expect(context.drawImage.mock.lastCall).toEqual([mask, 0, 0, 1024, 512]);
    expect([message(), mask.close.mock.calls.length]).toEqual(['Fondo quitado.', 1]);
    expect(button('Automático').textContent!.trim()).toBe('Listo');
    button('Deshacer').click();
    await settle();
    expect(button('Automático').textContent!.trim()).toBe('Automático');
    expect(button('Deshacer')).toBeUndefined();
  });

  it('forgets the automatic cut of a replaced picture, and says when it fails', async () => {
    await create(file('a.png'));
    let finish!: (value: unknown) => void;
    api.cutOut.mockImplementationOnce(() => new Promise((done) => (finish = done)));
    button('Automático').click();
    await settle();
    await drop(file('b.png'));
    expect(button('Automático').textContent!.trim()).toBe('Automático');
    finish(PNG.buffer);
    await settle();
    expect(button('Deshacer')).toBeUndefined();
    // One that cannot be read ends it too, and nothing says that it goes on.
    api.cutOut.mockImplementationOnce(() => new Promise(() => undefined));
    button('Automático').click();
    await settle();
    decode.mockRejectedValueOnce(new Error('broken'));
    await drop(file('c.png'));
    expect(message()).toBe('No se pudo leer la imagen.');
    expect(button('Automático').textContent!.trim()).toBe('Automático');
    pointer('down', 1, 1);
    pointer('up', 1, 1);
    await settle();
    expect(message()).toBe('');
    api.cutOut.mockRejectedValue({ code: 'unexpected', message: 'No se pudo quitar el fondo.' });
    button('Automático').click();
    await settle();
    expect(message()).toBe('No se pudo quitar el fondo.');
  });

  it('cancels the outline on Escape, and warns before throwing the picture away', async () => {
    await create(file('a.png'));
    pointer('down', 100, 100);
    escape();
    expect(back).not.toHaveBeenCalled();
    pointer('up', 300, 300);
    expect(context.fill).not.toHaveBeenCalled();
    escape();
    await settle();
    expect(back).not.toHaveBeenCalled();
    expect(message()).toBe('¿Descartar imagen? Esc');
    escape();
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('leaves no message behind in the previous language', async () => {
    await create();
    await drop(file('cat.png'));
    escape();
    await settle();
    expect(message()).toBe('¿Descartar imagen? Esc');
    language.set('en');
    await settle();
    expect(message()).toBe('');
    escape();
    await settle();
    expect(message()).toBe('Discard image? Esc');
  });

  it('saves once, at most 512 px a side', async () => {
    await create();
    await drop(file('cat.png'));
    nameBox().value = '  Mi gato ';
    nameBox().dispatchEvent(new Event('input'));
    context.drawImage.mockClear();
    find<HTMLFormElement>('form').requestSubmit();
    await submit();
    expect(api.saveSticker).toHaveBeenCalledTimes(1);
    expect(api.saveSticker).toHaveBeenCalledWith('Mi gato', PNG);
    expect(context.drawImage.mock.lastCall!.slice(1)).toEqual([0, 0, 1024, 512, 0, 0, 512, 256]);
    expect(saved).toHaveBeenCalledWith(sticker);
  });

  it('does not leave or take another picture while saving', async () => {
    await create(file('a.png'));
    let finish!: (value: Sticker) => void;
    api.saveSticker.mockImplementationOnce(() => new Promise((done) => (finish = done)));
    await submit();
    decode.mockClear();
    await drop(file('b.png'));
    button('Volver').click();
    expect(decode).not.toHaveBeenCalled();
    finish(sticker);
    await settle();
    expect(back).not.toHaveBeenCalled();
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it('does not save an empty picture, and shows why a save failed', async () => {
    await create(file('a.png'));
    alpha = 0;
    await submit();
    expect(message()).toBe('No queda nada que guardar.');
    expect(api.saveSticker).not.toHaveBeenCalled();
    alpha = 255;
    api.saveSticker.mockRejectedValue({ code: 'folderMissing', message: '' });
    await submit();
    expect(message()).toBe('No encontramos tu carpeta de stickers.');
    expect(saved).not.toHaveBeenCalled();
  });
});
