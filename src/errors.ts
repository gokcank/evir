import { ConvertError, type ErrorCode } from './convert/types';
import type { MessageKey } from './i18n';

export const ERRORS: Record<ErrorCode, MessageKey> = {
  unknown: 'errUnknown', damaged: 'errDamaged', tooLarge: 'errTooLarge', cannotFit: 'errCannotFit',
  engine: 'errEngine', unreadable: 'errUnreadable',
};

export function errorCode(error: unknown): ErrorCode {
  if (error instanceof ConvertError) return error.code;
  // The phone changed or took back the file after it was chosen.
  return error instanceof DOMException && (error.name === 'NotReadableError' || error.name === 'NotFoundError') ? 'unreadable' : 'damaged';
}
