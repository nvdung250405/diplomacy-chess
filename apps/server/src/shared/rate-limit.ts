import type { FastifyReply, FastifyRequest } from "fastify";
import { AppError } from "./errors.js";

export interface RateLimitConfig {
  readonly max: number;
  readonly windowMs: number;
  readonly maxEntries?: number;
}

const DEFAULT_MAX_ENTRIES = 10_000;

interface BucketEntry {
  count: number;
  resetAtMs: number;
}

export interface RateLimitResult {
  readonly allowed: boolean;
  readonly limit: number;
  readonly remaining: number;
  readonly resetEpochSeconds: number;
  readonly retryAfterSeconds: number;
}

export class RateLimiter {
  private readonly buckets = new Map<string, BucketEntry>();
  private readonly config: RateLimitConfig;
  private readonly maxEntries: number;
  private readonly now: () => number;

  constructor(config: RateLimitConfig, now: () => number = () => Date.now()) {
    this.config = config;
    this.maxEntries = Math.max(1, config.maxEntries ?? DEFAULT_MAX_ENTRIES);
    this.now = now;
  }

  private prune(currentMs: number): void {
    for (const [key, entry] of this.buckets.entries()) {
      if (currentMs >= entry.resetAtMs) {
        this.buckets.delete(key);
      }
    }
    while (this.buckets.size >= this.maxEntries) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey === undefined) break;
      this.buckets.delete(oldestKey);
    }
  }

  public getSize(): number {
    return this.buckets.size;
  }

  public consume(key: string): RateLimitResult {
    const currentMs = this.now();
    const existing = this.buckets.get(key);

    let entry: BucketEntry;
    if (!existing || currentMs >= existing.resetAtMs) {
      if (!existing && this.buckets.size >= this.maxEntries) {
        this.prune(currentMs);
      }
      entry = {
        count: 0,
        resetAtMs: currentMs + this.config.windowMs,
      };
      this.buckets.set(key, entry);
    } else {
      entry = existing;
    }

    const resetEpochSeconds = Math.ceil(entry.resetAtMs / 1000);

    if (entry.count >= this.config.max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAtMs - currentMs) / 1000));
      return {
        allowed: false,
        limit: this.config.max,
        remaining: 0,
        resetEpochSeconds,
        retryAfterSeconds,
      };
    }

    entry.count += 1;
    return {
      allowed: true,
      limit: this.config.max,
      remaining: Math.max(0, this.config.max - entry.count),
      resetEpochSeconds,
      retryAfterSeconds: 0,
    };
  }
}

export function createRateLimitHook(limiter: RateLimiter, bucketPrefix: string) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    const clientIp = request.ip || "unknown";
    const result = limiter.consume(`${bucketPrefix}:${clientIp}`);

    reply.header("X-RateLimit-Limit", String(result.limit));
    reply.header("X-RateLimit-Remaining", String(result.remaining));
    reply.header("X-RateLimit-Reset", String(result.resetEpochSeconds));

    if (!result.allowed) {
      reply.header("Retry-After", String(result.retryAfterSeconds));
      throw new AppError(429, "ERR_RATE_LIMITED", "Too many requests. Please try again later.", {
        retryAfterSeconds: result.retryAfterSeconds,
      });
    }
  };
}
