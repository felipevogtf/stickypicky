import { errorText, toAppError } from './app-error';
import { language } from './texts';

describe('toAppError', () => {
  beforeEach(() => language.set('es'));

  it('keeps backend errors', () => {
    expect(toAppError({ code: 'offline', message: 'x' })).toEqual({
      code: 'offline',
      message: 'x',
    });
  });

  it('turns anything else into unexpected', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    for (const thrown of ['boom', new Error('boom'), { code: 'toString' }, null, undefined]) {
      expect(toAppError(thrown).code).toBe('unexpected');
    }
  });

  it('prefers the backend message only where it is more precise', () => {
    expect(errorText({ code: 'unexpected', message: 'Muy grande.' })).toBe('Muy grande.');
    expect(errorText({ code: 'offline', message: 'x' })).toBe('No hay conexión.');
    expect(errorText(toAppError(new Error('boom')))).toBe('Algo salió mal.');
    language.set('en');
    expect(errorText({ code: 'offline', message: 'x' })).toBe('No connection.');
    language.set('es');
    // Only the backend knows which provider failed.
    expect(errorText({ code: 'noKey', message: 'Falta tu clave de GIPHY.' })).toBe(
      'Falta tu clave de GIPHY.',
    );
  });
});
