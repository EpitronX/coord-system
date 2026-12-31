/**
 * circuit-breaker.ts - Disjoncteur coordination
 * Projet : coord-system
 */

export type State = "closed" | "open" | "half-open";

export class CircuitBreaker {
  private state: State = "closed";
  private failures = 0;
  private openedAt = 0;
  private readonly threshold: number;
  private readonly resetMs: number;
  private readonly halfOpenMax: number;
  private halfOpenCalls = 0;

  constructor(options?: { threshold?: number; resetMs?: number; halfOpenMax?: number }) {
    this.threshold = options?.threshold ?? 5;
    this.resetMs = options?.resetMs ?? 30_000;
    this.halfOpenMax = options?.halfOpenMax ?? 1;
  }

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    if (this.state === "open") {
      if (Date.now() - this.openedAt >= this.resetMs) {
        this.state = "half-open";
        this.halfOpenCalls = 0;
      } else {
        throw new Error("Circuit ouvert");
      }
    }
    if (this.state === "half-open" && this.halfOpenCalls >= this.halfOpenMax) {
      throw new Error("Circuit half-open saturé");
    }
    if (this.state === "half-open") {
      this.halfOpenCalls += 1;
    }
    try {
      const res = await fn();
      this.onSuccess();
      return res;
    } catch (e) {
      this.onFailure();
      throw e;
    }
  }

  private onSuccess(): void {
    this.failures = 0;
    this.halfOpenCalls = 0;
    this.state = "closed";
  }

  private onFailure(): void {
    this.failures += 1;
    if (this.failures >= this.threshold || this.state === "half-open") {
      this.state = "open";
      this.openedAt = Date.now();
    }
  }

  getState(): State {
    return this.state;
  }
}
