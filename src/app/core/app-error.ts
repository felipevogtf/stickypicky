import { AppError, AppErrorCode } from './models';

/** Text shown to the user for each error code; the backend message is for diagnostics only. */
export const ERROR_MESSAGES: Record<AppErrorCode, string> = {
  noKey: 'Falta tu clave de KLIPY.',
  invalidKey: 'La clave de KLIPY no es válida.',
  rateLimited: 'Llegaste al límite de KLIPY. Espera un momento.',
  offline: 'No hay conexión.',
  notFound: 'Ese sticker ya no está disponible.',
  folderMissing: 'No encontramos tu carpeta de stickers.',
  copiedOnly: 'Quedó copiado: pégalo con Ctrl + V',
  shortcutTaken: 'Otra aplicación ya usa ese atajo.',
  invalidShortcut: 'Ese atajo no es válido.',
  unexpected: 'Algo salió mal.',
};

export function toAppError(thrown: unknown): AppError {
  if (typeof thrown === 'object' && thrown !== null) {
    const { code, message } = thrown as Partial<AppError>;
    if (typeof code === 'string' && Object.hasOwn(ERROR_MESSAGES, code)) {
      return { code, message: typeof message === 'string' ? message : '' };
    }
  }
  const message = thrown instanceof Error ? thrown.message : String(thrown);
  return { code: 'unexpected', message };
}
