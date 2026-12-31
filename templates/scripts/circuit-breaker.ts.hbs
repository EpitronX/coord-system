// circuit-breaker.ts — Disjoncteur coordination
// Projet : 

export type State = "closed" | "open" | "half-open";

export class CircuitBreaker {
  private state: State = "closed";
  private failures = 0;
  private openedAt = 0;
  private readonly threshold = ;
  private readonly resetMs = ;
  private readonly halfOpenMax = ;
  private halfOpenCalls = 0;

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
    this.state = "closed";
  }

  private onFailure(): void {
    this.failures += 1;
    if (this.failures >= this.threshold) {
      this.state = "open";
      this.openedAt = Date.now();
    }
  }

  getState(): State {
    return this.state;
  }
}