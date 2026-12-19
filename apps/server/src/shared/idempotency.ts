import { z } from "zod";
import { AppError } from "./errors.js";

const IdempotencyKeySchema = z.string().uuid();

export interface StoredIdempotencyResponse {
  readonly statusCode: number;
  readonly body: unknown;
  readonly expiresAtMs: number;
}

const DEFAULT_MAX_ENTRIES = 10_000;

export class IdempotencyStore {
  private readonly entries = new Map<string, StoredIdempotencyResponse>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly now: () => number;

  constructor(
    ttlMs: number = 10 * 60 * 1000,
    now: () => number = () => Date.now(),
    maxEntries: number = DEFAULT_MAX_ENTRIES,
  ) {
    this.ttlMs = ttlMs;
    this.now = now;
    this.maxEntries = Math.max(1, maxEntries);
  }

  private prune(currentMs: number): void {
    for (const [key, entry] of this.entries.entries()) {
      if (currentMs >= entry.expiresAtMs) {
        this.entries.delete(key);
      }
    }
    while (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) break;
      this.entries.delete(oldestKey);
    }
  }

  public getSize(): number {
    return this.entries.size;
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
    const currentMs = this.now();
    const composite = this.buildCompositeKey(userId, method, url, key);
    if (!this.entries.has(composite) && this.entries.size >= this.maxEntries) {
      this.prune(currentMs);
    }
    this.entries.set(composite, {
      statusCode,
      body,
      expiresAtMs: currentMs + this.ttlMs,
    });
  }
}
