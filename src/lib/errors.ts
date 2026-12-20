export type ErrorDetails = Record<string, unknown>;

/**
 * Application-level error carrying an HTTP status, a stable machine code and an
 * operator-safe message that may be returned to the client verbatim.
 */
export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: ErrorDetails;

  constructor(message: string, status = 400, code = "BAD_REQUEST", details?: ErrorDetails) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message: string, details?: ErrorDetails) =>
  new AppError(message, 400, "BAD_REQUEST", details);

export const unauthorized = (message = "Unauthorized") => new AppError(message, 401, "UNAUTHORIZED");

export const forbidden = (message = "Forbidden") => new AppError(message, 403, "FORBIDDEN");

export const notFound = (message = "Record not found") => new AppError(message, 404, "NOT_FOUND");

export const conflict = (message: string, details?: ErrorDetails) => new AppError(message, 409, "CONFLICT", details);

export const tooManyRequests = (message: string, retryAfterSeconds: number) =>
  new AppError(message, 429, "RATE_LIMITED", { retryAfterSeconds });

export const serviceUnavailable = (message: string) => new AppError(message, 503, "SERVICE_UNAVAILABLE");
