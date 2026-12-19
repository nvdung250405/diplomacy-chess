import type { ErrorCode } from "@diplomacy-chess/game-core";
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { ZodError } from "zod";

export interface ErrorResponseBody {
  readonly code: ErrorCode;
  readonly message: string;
  readonly details?: Readonly<Record<string, unknown>>;
  readonly requestId: string;
}

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCode;
  public readonly details?: Readonly<Record<string, unknown>>;

  constructor(
    statusCode: number,
    code: ErrorCode,
    message: string,
    details?: Readonly<Record<string, unknown>>,
  ) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function buildErrorBody(
  code: ErrorCode,
  message: string,
  requestId: string,
  details?: Readonly<Record<string, unknown>>,
): ErrorResponseBody {
  if (details !== undefined) {
    return { code, message, details, requestId };
  }
  return { code, message, requestId };
}

export function sendErrorResponse(
  reply: FastifyReply,
  request: FastifyRequest,
  error: AppError,
): FastifyReply {
  return reply
    .code(error.statusCode)
    .send(buildErrorBody(error.code, error.message, String(request.id), error.details));
}

export function zodErrorToAppError(
  error: ZodError,
  code: ErrorCode = "ERR_VALIDATION",
): AppError {
  return new AppError(400, code, "Invalid request payload or parameters.", {
    issues: error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
      code: issue.code,
    })),
  });
}

export function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as { code?: unknown; cause?: { code?: unknown } };
  return record.code === "23505" || record.cause?.code === "23505";
}

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError | AppError | ZodError | Error, request, reply) => {
    if (error instanceof AppError) {
      return sendErrorResponse(reply, request, error);
    }

    if (error instanceof ZodError) {
      return sendErrorResponse(reply, request, zodErrorToAppError(error));
    }

    const fastifyErr = error as FastifyError;
    if (fastifyErr.validation) {
      return reply
        .code(400)
        .send(
          buildErrorBody("ERR_VALIDATION", fastifyErr.message || "Validation failed.", String(request.id)),
        );
    }

    if (typeof fastifyErr.statusCode === "number" && fastifyErr.statusCode >= 400 && fastifyErr.statusCode < 500) {
      const code: ErrorCode =
        fastifyErr.statusCode === 401
          ? "ERR_UNAUTHORIZED"
          : fastifyErr.statusCode === 403
            ? "ERR_FORBIDDEN"
            : fastifyErr.statusCode === 404
              ? "ERR_NOT_FOUND"
              : fastifyErr.statusCode === 409
                ? "ERR_CONFLICT"
                : fastifyErr.statusCode === 429
                  ? "ERR_RATE_LIMITED"
                  : "ERR_VALIDATION";
      return reply
        .code(fastifyErr.statusCode)
        .send(buildErrorBody(code, fastifyErr.message || "Request error.", String(request.id)));
    }

    request.log.error({ err: error }, "Unhandled internal server error");
    return reply
      .code(500)
      .send(buildErrorBody("ERR_INTERNAL", "Internal server error.", String(request.id)));
  });

  app.setNotFoundHandler((request, reply) => {
    return reply
      .code(404)
      .send(buildErrorBody("ERR_NOT_FOUND", `Route ${request.method} ${request.url} not found.`, String(request.id)));
  });
}
