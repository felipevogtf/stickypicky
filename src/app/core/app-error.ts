import { AppError, AppErrorCode } from './models';

/** Default text shown to the user for each error code. */
export const ERROR_MESSAGES: Record<AppErrorCode, string> = {
  noKey: 'Falta tu clave del buscador.',
  invalidKey: 'La clave del buscador no es válida.',
  rateLimited: 'Llegaste al límite del buscador. Espera un momento.',
  offline: 'No hay conexión.',
  notFound: 'Ese sticker ya no está disponible.',
  folderMissing: 'No encontramos tu carpeta de stickers.',
  copiedOnly: 'Quedó copiado: pégalo con Ctrl + V',
  shortcutTaken: 'Otra aplicación ya usa ese atajo.',
  invalidShortcut: 'Ese atajo no es válido.',
  unexpected: 'Algo salió mal.',
};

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
    if (typeof code === 'string' && Object.hasOwn(ERROR_MESSAGES, code)) {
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
  return ERROR_MESSAGES[code] ?? ERROR_MESSAGES.unexpected;
}
