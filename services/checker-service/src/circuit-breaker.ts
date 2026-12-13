export type CircuitState = "closed" | "open" | "half_open";

export class CircuitBreaker {
  private failures = 0;
  private openedAt: number | null = null;

  constructor(
    private readonly failureThreshold = 3,
    private readonly resetTimeoutMs = 30_000,
    private readonly now: () => number = () => Date.now(),
  ) {}

  getState(): CircuitState {
    if (this.openedAt === null) return "closed";
    if (this.now() - this.openedAt >= this.resetTimeoutMs) {
      return "half_open";
    }
    return "open";
  }

  canRequest(): boolean {
    return this.getState() !== "open";
  }

  recordSuccess(): void {
    this.failures = 0;
    this.openedAt = null;
  }

  recordFailure(): void {
    this.failures += 1;
    if (this.failures >= this.failureThreshold) {
      this.openedAt = this.now();
    }
  }

  reset(): void {
    this.failures = 0;
    this.openedAt = null;
  }
}
