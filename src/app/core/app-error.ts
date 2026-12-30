import { AppError, AppErrorCode } from './models';
import { texts } from './texts';

const FROM_BACKEND = new Set<AppErrorCode>([
  'noKey',
  'invalidKey',
  'rateLimited',
  'invalidShortcut',
  'unexpected',
]);

export function toAppError(thrown: unknown): AppError {
  if (typeof thrown === 'object' && thrown !== null) {
    const { code, message } = thrown as Partial<AppError>;
    if (typeof code === 'string' && Object.hasOwn(texts().errors, code)) {
      return { code, message: typeof message === 'string' ? message : '' };
    }
  }
  // Not one of ours: logged for diagnosis, never shown.
  console.error(thrown);
  return { code: 'unexpected', message: '' };
}

/** For these codes the backend message is user-facing and more precise: it names the provider. */
export function errorText({ code, message }: AppError): string {
  if (FROM_BACKEND.has(code) && message) return message;
  return texts().errors[code];
}
