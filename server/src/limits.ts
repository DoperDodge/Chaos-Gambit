/** Token bucket: `capacity` burst, refilled at `perSecond` (§9 hardening: 20 msgs/s per socket). */
export class TokenBucket {
  private tokens: number;
  private last: number;
  constructor(
    private readonly capacity: number,
    private readonly perSecond: number,
    private readonly now: () => number = Date.now,
  ) {
    this.tokens = capacity;
    this.last = now();
  }

  take(n = 1): boolean {
    const t = this.now();
    this.tokens = Math.min(this.capacity, this.tokens + ((t - this.last) / 1000) * this.perSecond);
    this.last = t;
    if (this.tokens < n) return false;
    this.tokens -= n;
    return true;
  }
}

export const LIMITS = {
  msgsPerSecond: 20,
  burst: 20,
  /** Close a socket after this many rate-limit violations. */
  maxViolations: 60,
  maxPayload: 16 * 1024,
  heartbeatMs: 25_000,
  disconnectForfeitMs: 120_000,
  lobbyGcMs: 15 * 60_000,
  sessionGcMs: 60 * 60_000,
  wheelChoiceMs: 20_000,
  wheelAnimGraceMs: 3_500,
  lastChanceMinMs: 60_000,
  promptMs: 30_000,
} as const;
