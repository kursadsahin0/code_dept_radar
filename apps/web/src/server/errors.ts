/**
 * Application errors with user-safe messages. Anything else that reaches an action boundary is
 * logged server-side and replaced by a generic message, so internals never leak to the client.
 */
export class AppError extends Error {
  constructor(
    public readonly code: 'UNAUTHENTICATED' | 'FORBIDDEN' | 'NOT_FOUND' | 'CONFLICT' | 'INVALID' | 'UNAVAILABLE' | 'RATE_LIMITED',
    message: string,
    /** Values for `{placeholders}` in the message; the message itself stays the translation key. */
    public readonly params?: Record<string, string | number>,
    /** Form field the message belongs to, when the error is about one input. */
    public readonly field?: string,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const forbidden = (message = 'You do not have permission to do that.') => new AppError('FORBIDDEN', message);
/** Also used for resources in other organizations, so their existence is not revealed. */
export const notFound = (message = 'Not found.') => new AppError('NOT_FOUND', message);
export const conflict = (message: string, params?: Record<string, string | number>, field?: string) => new AppError('CONFLICT', message, params, field);
export const invalid = (message: string) => new AppError('INVALID', message);
export const rateLimited = (message = 'Too many requests. Wait a few minutes and try again.') => new AppError('RATE_LIMITED', message);
export const unavailable = (message: string, params?: Record<string, string | number>) => new AppError('UNAVAILABLE', message, params);

export function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error as { code?: unknown }).code === 'P2002';
}
