/** The API's error codes (docs/API.md) and their HTTP status. */
export const ERROR_STATUS = {
  invalid_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_participant: 403,
  not_found: 404,
  conflict: 409,
  phase_closed: 409,
  below_minimum: 409,
  entry_limit: 409,
  rate_limited: 429,
  internal: 500,
  chain_error: 502,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

/** An expected failure that maps to one of the API's error codes. */
export class DomainError extends Error {
  readonly code: ErrorCode;
  readonly status: number;

  constructor(code: ErrorCode, message: string, status: number = ERROR_STATUS[code]) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.status = status;
  }
}

export const invalid = (message: string) => new DomainError('invalid_request', message);
export const unauthorized = (message = 'sign in first') => new DomainError('unauthorized', message);
export const forbidden = (message = 'not allowed') => new DomainError('forbidden', message);
export const notFound = (message = 'not found') => new DomainError('not_found', message);
export const conflict = (message: string) => new DomainError('conflict', message);
export const phaseClosed = (message: string) => new DomainError('phase_closed', message);
export const belowMinimum = (message: string) => new DomainError('below_minimum', message);
export const entryLimit = (message: string) => new DomainError('entry_limit', message);
export const notParticipant = (message = 'only entrants of this tournament can do this') =>
  new DomainError('not_participant', message);
export const chainError = (message: string) => new DomainError('chain_error', message);
