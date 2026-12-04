/**
 * Validation result shape used across Hollowmere (Req 7.3).
 * Expected validation failures return `{ ok: false, error }` instead of throwing,
 * and the error names the first failing field.
 */
export interface ValidationError {
  field: string;
  message: string;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: ValidationError };

export function ok<T>(value: T): Result<T> {
  return { ok: true, value };
}

export function err<T = never>(field: string, message: string): Result<T> {
  return { ok: false, error: { field, message } };
}
