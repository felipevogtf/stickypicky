import { Backend } from './backend';
import { AppError, Settings, Sticker, StickerSource } from './models';

/** Browser-only fake for `ng serve`. `?state=nokey|offline|empty|nofolder` forces a state. */
const state = new URLSearchParams(globalThis.location?.search ?? '').get('state');
const favorites = new Set(['local:1', 'klipy:2']);
let settings: Settings = {
  shortcut: 'Super+Shift+Period',
  shortcutError: null,
  folder: state === 'nofolder' ? null : 'C:\\Users\\tu\\Pictures\\Stickers',
  autostart: false,
  hasKlipyKey: state !== 'nokey',
};

function sticker(source: StickerSource, index: number): Sticker {
  const hue = (index * 47 + (source === 'klipy' ? 180 : 0)) % 360;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">` +
    `<circle cx="48" cy="48" r="44" fill="hsl(${hue} 70% 60%)"/>` +
    `<circle cx="34" cy="40" r="6"/><circle cx="62" cy="40" r="6"/>` +
    `<path d="M30 60q18 18 36 0" fill="none" stroke="#000" stroke-width="6"/></svg>`;
  return {
    source,
    id: String(index),
    title: `Sticker ${index}`,
    preview: `data:image/svg+xml,${encodeURIComponent(svg)}`,
    animated: false,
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
  search_klipy: ({ page }) => {
    if (state === 'offline') fail('offline');
    return { items: many('klipy', (Number(page) - 1) * 24 + 1, 24), hasNext: Number(page) < 3 };
  },
  list_favorites: () => {
    const of = (source: StickerSource) =>
      many(source, 1, 72).filter((s) => s.favorite && state !== 'empty');
    return {
      local: of('local'),
      klipy: state === 'offline' ? [] : of('klipy'),
      klipyError: state === 'offline' ? { code: 'offline', message: 'offline' } : null,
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
