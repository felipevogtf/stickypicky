import { Backend } from './backend';
import {
  AppError,
  Language,
  OnlineSource,
  Provider,
  Settings,
  Sticker,
  StickerSource,
} from './models';

/** Browser-only fake for `ng serve`. `?state=nokey|onekey|offline|empty|nofolder` forces a state, `?accent=` a color, `?lang=en` a language. */
const params = new URLSearchParams(globalThis.location?.search ?? '');
const state = params.get('state');
const systemLanguage: Language = params.get('lang') === 'en' ? 'en' : 'es';
const favorites = new Set([
  'local:1',
  'klipy:2',
  'klipyGif:2',
  'klipyGif:5',
  'giphy:3',
  'giphyGif:4',
]);
/** The saved choice; `settings.provider` is the one to use. */
let chosen: Provider = 'klipy';
let settings: Settings = {
  shortcut: 'Super+Shift+Period',
  shortcutError: null,
  folder: state === 'nofolder' ? null : 'C:\\Users\\tu\\Pictures\\Stickers',
  autostart: false,
  hasKlipyKey: state !== 'nokey',
  hasGiphyKey: state !== 'nokey' && state !== 'onekey',
  ownKlipyKey: false,
  accent: params.get('accent') ?? '#0078d4',
  provider: 'klipy',
  language: systemLanguage,
  languageChoice: null,
  version: '0.0.0-dev',
};

function update(change: Partial<Settings>): Settings {
  const next = { ...settings, ...change };
  const has: Record<Provider, boolean> = { klipy: next.hasKlipyKey, giphy: next.hasGiphyKey };
  const other: Provider = chosen === 'klipy' ? 'giphy' : 'klipy';
  const provider = has[chosen] ? chosen : has[other] ? other : 'klipy';
  return (settings = { ...next, provider });
}

const HUE_SHIFT = { local: 0, klipy: 180, klipyGif: 90 };

function sticker(source: StickerSource, index: number): Sticker {
  // GIPHY samples stay around magenta, to tell the providers apart at a glance.
  const hue =
    source === 'giphy' || source === 'giphyGif'
      ? 290 + ((index * 13) % 50)
      : (index * 47 + HUE_SHIFT[source]) % 360;
  const gif = source.endsWith('Gif');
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

/** Newest first, like the folder. */
const saved: Sticker[] = [];

const many = (source: StickerSource, from: number, count: number) =>
  Array.from({ length: count }, (_, i) => sticker(source, from + i));
const fail = (code: AppError['code']): never => {
  throw { code, message: code } satisfies AppError;
};

const commands: Record<string, (args: Record<string, unknown>) => unknown> = {
  list_local: ({ query }) =>
    [...saved, ...(state === 'empty' || state === 'nofolder' ? [] : many('local', 1, 30))].filter(
      (s) => s.title.toLowerCase().includes(String(query).toLowerCase()),
    ),
  save_sticker: ({ name, png }) => {
    if (!settings.folder) fail('folderMissing');
    const bytes = new Uint8Array(png as number[]);
    const added: Sticker = {
      source: 'local',
      id: `saved-${saved.length + 1}`,
      title: String(name) || 'sticker',
      preview: URL.createObjectURL(new Blob([bytes], { type: 'image/png' })),
      favorite: false,
    };
    saved.unshift(added);
    return added;
  },
  // Keeps a circle, whatever the picture is.
  cut_out: async () => {
    const canvas = new OffscreenCanvas(320, 320);
    const context = canvas.getContext('2d')!;
    context.arc(160, 160, 150, 0, 2 * Math.PI);
    context.fill();
    return (await canvas.convertToBlob()).arrayBuffer();
  },
  keep_open: () => undefined,
  search_online: ({ source, page, perPage }) => {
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
    const error: AppError | null =
      state === 'offline' ? { code: 'offline', message: 'offline' } : null;
    const sources: OnlineSource[] = ['klipy', 'klipyGif', 'giphy', 'giphyGif'];
    return {
      local: of('local'),
      online: sources
        .map((source) => ({ source, items: error ? [] : of(source), error }))
        .filter((list) => list.items.length || list.error),
    };
  },
  set_favorite: ({ source, id, favorite }) => {
    favorites[favorite ? 'add' : 'delete'](`${source}:${id}`);
  },
  use_sticker: ({ mode }) => {
    if (mode === 'paste') fail('copiedOnly');
  },
  get_settings: () => settings,
  set_shortcut: ({ shortcut }) => update({ shortcut: String(shortcut) }),
  choose_folder: () => update({ folder: 'C:\\Stickers' }),
  set_autostart: ({ enabled }) => update({ autostart: Boolean(enabled) }),
  set_key: ({ provider, key }) =>
    update(
      provider === 'giphy'
        ? { hasGiphyKey: !!key }
        : { ownKlipyKey: !!key, hasKlipyKey: !!key || state !== 'nokey' },
    ),
  set_provider: ({ provider }) => {
    chosen = provider as Provider;
    return update({});
  },
  set_language: ({ language }) => {
    const languageChoice = language as Language | null;
    return update({ languageChoice, language: languageChoice ?? systemLanguage });
  },
  hide_panel: () => undefined,
};

export const devBackend: Backend | null = {
  invoke: async (command, args = {}) => commands[command](args),
  listen: async () => () => undefined,
  fileSrc: (path) => path,
};
