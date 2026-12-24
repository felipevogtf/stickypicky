/** Tauri accelerator syntax <-> what the user sees. */
const MODIFIER_LABELS: Record<string, string> = {
  Super: 'Win',
  Control: 'Ctrl',
  Alt: 'Alt',
  Shift: 'Shift',
};

const KEY_LABELS: Record<string, string> = {
  Period: '.',
  Comma: ',',
  Semicolon: ';',
  Quote: "'",
  Slash: '/',
  Backslash: '\\',
  BracketLeft: '[',
  BracketRight: ']',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
  Space: 'Espacio',
  ArrowUp: 'Arriba',
  ArrowDown: 'Abajo',
  ArrowLeft: 'Izquierda',
  ArrowRight: 'Derecha',
};

type KeyCombo = Pick<KeyboardEvent, 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>;

const MODIFIER_CODE = /^(Meta|Control|Alt|Shift|OS)(Left|Right)?$/;

export function heldModifiers(event: KeyCombo): string[] {
  return [
    event.metaKey && 'Super',
    event.ctrlKey && 'Control',
    event.altKey && 'Alt',
    event.shiftKey && 'Shift',
  ].filter((modifier) => modifier !== false);
}

/** Null while the combo is incomplete: no modifier, or only modifiers. */
export function toAccelerator(event: KeyCombo): string | null {
  const modifiers = heldModifiers(event);
  if (!modifiers.length || !event.code || MODIFIER_CODE.test(event.code)) return null;
  return [...modifiers, event.code].join('+');
}

export function keycaps(accelerator: string): string[] {
  return accelerator
    .split('+')
    .map((part) => MODIFIER_LABELS[part] ?? KEY_LABELS[part] ?? part.replace(/^(Key|Digit)/, ''));
}
