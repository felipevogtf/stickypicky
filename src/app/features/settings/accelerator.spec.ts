import { keycaps, toAccelerator } from './accelerator';

const combo = (code: string, held: Partial<KeyboardEvent> = {}) => ({
  code,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...held,
});

describe('accelerator', () => {
  it('formats in Tauri syntax', () => {
    expect(toAccelerator(combo('Period', { shiftKey: true, metaKey: true }))).toBe(
      'Super+Shift+Period',
    );
    expect(toAccelerator(combo('KeyK', { ctrlKey: true, altKey: true }))).toBe('Control+Alt+KeyK');
  });

  it('needs a modifier and a real key', () => {
    expect(toAccelerator(combo('KeyK'))).toBeNull();
    expect(toAccelerator(combo('ShiftLeft', { shiftKey: true }))).toBeNull();
  });

  it('shows keycaps', () => {
    expect(keycaps('Super+Shift+Period')).toEqual(['Win', 'Shift', '.']);
    expect(keycaps('Control+Digit1')).toEqual(['Ctrl', '1']);
  });
});
