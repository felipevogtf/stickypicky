import { Backend } from './backend';
import { AppError, Settings, Sticker, StickerSource } from './models';

/** Browser-only fake for `ng serve`. `?state=nokey|offline|empty|nofolder` forces a state. */
const state = new URLSearchParams(globalThis.location?.search ?? '').get('state');
const favorites = new Set(['local:1', 'klipy:2', 'klipyGif:2', 'klipyGif:5']);
let settings: Settings = {
  shortcut: 'Super+Shift+Period',
  shortcutError: null,
  folder: state === 'nofolder' ? null : 'C:\\Users\\tu\\Pictures\\Stickers',
  autostart: false,
  hasKlipyKey: state !== 'nokey',
};

const HUE_SHIFT: Record<StickerSource, number> = { local: 0, klipy: 180, klipyGif: 90 };

function sticker(source: StickerSource, index: number): Sticker {
  const hue = (index * 47 + HUE_SHIFT[source]) % 360;
  const gif = source === 'klipyGif';
  const face =
    `<circle cx="48" cy="48" r="44" fill="hsl(${hue} 70% 60%)"/>` +
    `<circle cx="34" cy="40" r="6"/><circle cx="62" cy="40" r="6"/>` +
    `<path d="M30 60q18 18 36 0" fill="none" stroke="#000" stroke-width="6"/>`;
  // GIFs are usually landscape.
  const svg = gif
    ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 96">` +
      `<rect width="160" height="96" fill="hsl(${hue} 40% 30%)"/>` +
      `<g transform="translate(32)">${face}</g></svg>`
    : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">${face}</svg>`;
  return {
    source,
    id: String(index),
    title: `${gif ? 'GIF' : 'Sticker'} ${index}`,
    preview: `data:image/svg+xml,${encodeURIComponent(svg)}`,
    favorite: favorites.has(`${source}:${index}`),
  };
}

const many = (source: StickerSource, from: number, count: number) =>
  Array.from({ length: count }, (_, i) => sticker(source, from + i));
const fail = (code: AppError['code']): never => {
  throw { code, message: code } satisfies AppError;
};

const commands: Record<string, (args: Record<string, unknown>) => unknown> = {
  list_local: ({ query }) =>
    state === 'empty' || state === 'nofolder'
      ? []
      : many('local', 1, 30).filter((s) => s.title.toLowerCase().includes(String(query))),
  search_klipy: ({ source, page, perPage }) => {
    if (state === 'offline') fail('offline');
    const size = Number(perPage);
    return {
      items: many(source as StickerSource, (Number(page) - 1) * size + 1, size),
      hasNext: Number(page) < 3,
    };
  },
  list_favorites: () => {
    const of = (source: StickerSource) =>
      many(source, 1, 72).filter((s) => s.favorite && state !== 'empty');
    return {
      local: of('local'),
      klipy: state === 'offline' ? [] : of('klipy'),
      klipyGifs: state === 'offline' ? [] : of('klipyGif'),
      klipyError: state === 'offline' ? { code: 'offline', message: 'offline' } : null,
      klipyGifsError: state === 'offline' ? { code: 'offline', message: 'offline' } : null,
    };
  },
  set_favorite: ({ source, id, favorite }) => {
    favorites[favorite ? 'add' : 'delete'](`${source}:${id}`);
  },
  use_sticker: ({ mode }) => {
    if (mode === 'paste') fail('copiedOnly');
  },
  get_settings: () => settings,
  set_shortcut: ({ shortcut }) => (settings = { ...settings, shortcut: String(shortcut) }),
  choose_folder: () => (settings = { ...settings, folder: 'C:\\Stickers' }),
  set_autostart: ({ enabled }) => (settings = { ...settings, autostart: Boolean(enabled) }),
  set_klipy_key: ({ key }) => (settings = { ...settings, hasKlipyKey: Boolean(key) }),
  hide_panel: () => undefined,
};

export const devBackend: Backend | null = {
  invoke: async (command, args = {}) => commands[command](args),
  listen: async () => () => undefined,
  fileSrc: (path) => path,
};
