import type { Clock, TimerHandle } from "./ports.js";

export class SystemClock implements Clock {
  public now(): number {
    return Date.now();
  }

  public setTimeout(callback: () => void, delayMs: number): TimerHandle {
    const safeDelay = Math.max(0, Math.floor(delayMs));
    return globalThis.setTimeout(callback, safeDelay);
  }

  public clearTimeout(handle: TimerHandle): void {
    if (handle !== null && handle !== undefined) {
      globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>);
    }
  }
}

interface ScheduledTimer {
  readonly id: number;
  readonly runAtMs: number;
  readonly callback: () => void;
  cancelled: boolean;
}

/**
 * Deterministic in-memory clock for MatchRuntimeService unit tests.
 */
export class FakeClock implements Clock {
  private currentMs: number;
  private nextTimerId = 1;
  private readonly timers = new Map<number, ScheduledTimer>();

  constructor(initialMs: number = Date.parse("2026-12-18T12:00:00.000Z")) {
    this.currentMs = initialMs;
  }

  public now(): number {
    return this.currentMs;
  }

  public setTimeout(callback: () => void, delayMs: number): TimerHandle {
    const id = this.nextTimerId;
    this.nextTimerId += 1;
    const entry: ScheduledTimer = {
      id,
      runAtMs: this.currentMs + Math.max(0, delayMs),
      callback,
      cancelled: false,
    };
    this.timers.set(id, entry);
    return id;
  }

  public clearTimeout(handle: TimerHandle): void {
    if (typeof handle === "number") {
      const entry = this.timers.get(handle);
      if (entry) {
        entry.cancelled = true;
        this.timers.delete(handle);
      }
    }
  }

  public setNow(ms: number): void {
    this.currentMs = ms;
  }

  public getPendingTimerCount(): number {
    return this.timers.size;
  }

  public async advanceBy(ms: number): Promise<void> {
    const targetMs = this.currentMs + Math.max(0, ms);
    // Fire all due timers in chronological order, allowing callbacks to schedule new timers
    while (true) {
      let next: ScheduledTimer | null = null;
      for (const timer of this.timers.values()) {
        if (timer.cancelled || timer.runAtMs > targetMs) continue;
        if (!next || timer.runAtMs < next.runAtMs || (timer.runAtMs === next.runAtMs && timer.id < next.id)) {
          next = timer;
        }
      }
      if (!next) break;

      this.currentMs = next.runAtMs;
      this.timers.delete(next.id);
      if (!next.cancelled) {
        next.callback();
        // Flush microtasks so async timer handlers (e.g. resolveCurrentRound) finish cleanly
        await Promise.resolve();
        await Promise.resolve();
      }
    }
    this.currentMs = targetMs;
    await Promise.resolve();
    await Promise.resolve();
  }
}
