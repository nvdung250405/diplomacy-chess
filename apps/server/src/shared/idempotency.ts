import { z } from "zod";
import { AppError } from "./errors.js";

const IdempotencyKeySchema = z.string().uuid();

export interface StoredIdempotencyResponse {
  readonly statusCode: number;
  readonly body: unknown;
  readonly expiresAtMs: number;
}

export class IdempotencyStore {
  private readonly entries = new Map<string, StoredIdempotencyResponse>();
  private readonly ttlMs: number;
  private readonly now: () => number;

  constructor(ttlMs: number = 10 * 60 * 1000, now: () => number = () => Date.now()) {
    this.ttlMs = ttlMs;
    this.now = now;
  }

  public parseHeaderKey(rawHeader: string | string[] | undefined): string | null {
    if (rawHeader === undefined) return null;
    if (Array.isArray(rawHeader)) {
      throw new AppError(400, "ERR_VALIDATION", "Duplicate Idempotency-Key headers are not allowed.");
    }
    const trimmed = rawHeader.trim();
    if (!trimmed) return null;

    const parsed = IdempotencyKeySchema.safeParse(trimmed);
    if (!parsed.success) {
      throw new AppError(400, "ERR_VALIDATION", "Idempotency-Key header must be a valid UUID.");
    }
    return parsed.data;
  }

  private buildCompositeKey(userId: string, method: string, url: string, key: string): string {
    return `${userId}:${method.toUpperCase()}:${url}:${key.toLowerCase()}`;
  }

  public get(
    userId: string,
    method: string,
    url: string,
    key: string,
  ): { readonly statusCode: number; readonly body: unknown } | null {
    const composite = this.buildCompositeKey(userId, method, url, key);
    const entry = this.entries.get(composite);
    if (!entry) return null;

    if (this.now() >= entry.expiresAtMs) {
      this.entries.delete(composite);
      return null;
    }

    return {
      statusCode: entry.statusCode,
      body: entry.body,
    };
  }

  public set(
    userId: string,
    method: string,
    url: string,
    key: string,
    statusCode: number,
    body: unknown,
  ): void {
    const composite = this.buildCompositeKey(userId, method, url, key);
    this.entries.set(composite, {
      statusCode,
      body,
      expiresAtMs: this.now() + this.ttlMs,
    });
  }
}
