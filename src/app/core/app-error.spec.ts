import { toAppError } from './app-error';

describe('toAppError', () => {
  it('keeps backend errors', () => {
    expect(toAppError({ code: 'offline', message: 'x' })).toEqual({
      code: 'offline',
      message: 'x',
    });
  });

  it('turns anything else into unexpected', () => {
    for (const thrown of ['boom', new Error('boom'), { code: 'toString' }, null, undefined]) {
      expect(toAppError(thrown).code).toBe('unexpected');
    }
    expect(toAppError(new Error('boom')).message).toBe('boom');
  });
});
