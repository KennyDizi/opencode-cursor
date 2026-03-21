/**
 * In-memory sliding-window rate limiter.
 *
 * Tracks request counts per key (e.g. client IP) within fixed time windows.
 * Automatically evicts entries older than the window to bound memory usage.
 */

export interface RateLimiterConfig {
  /** Max requests allowed per window. */
  maxRequests: number;
  /** Window duration in milliseconds. */
  windowMs: number;
}

interface WindowEntry {
  count: number;
  resetAt: number;
}

const DEFAULT_CONFIG: RateLimiterConfig = {
  maxRequests: 60,
  windowMs: 60_000, // 1 minute
};

export class RateLimiter {
  readonly #config: RateLimiterConfig;
  /** Keyed by client identifier (e.g. IP address). */
  readonly #entries = new Map<string, WindowEntry>();
  /** Interval handle for cleanup timer. */
  readonly #cleanupTimer: ReturnType<typeof setInterval>;

  constructor(config: Partial<RateLimiterConfig> = {}) {
    this.#config = { ...DEFAULT_CONFIG, ...config };
    // Prune expired entries every half-window
    this.#cleanupTimer = setInterval(() => this.#prune(), this.#config.windowMs / 2);
  }

  /**
   * Attempt to consume one unit for the given key.
   * Returns `true` if allowed, `false` if the rate limit is exceeded.
   */
  tryConsume(key: string): boolean {
    const now = Date.now();
    let entry = this.#entries.get(key);

    if (!entry || now >= entry.resetAt) {
      // Start a new window
      entry = { count: 0, resetAt: now + this.#config.windowMs };
      this.#entries.set(key, entry);
    }

    if (entry.count >= this.#config.maxRequests) {
      return false;
    }

    entry.count++;
    return true;
  }

  /**
   * Returns the number of seconds until the rate limit window resets for the given key.
   * Returns 0 if the key has no active entry.
   */
  retryAfterSeconds(key: string): number {
    const entry = this.#entries.get(key);
    if (!entry) return 0;
    const remaining = Math.max(0, entry.resetAt - Date.now());
    return Math.ceil(remaining / 1000);
  }

  /** Remove all entries and stop the cleanup timer. */
  destroy(): void {
    clearInterval(this.#cleanupTimer);
    this.#entries.clear();
  }

  #prune(): void {
    const now = Date.now();
    for (const [key, entry] of this.#entries) {
      if (now >= entry.resetAt) {
        this.#entries.delete(key);
      }
    }
  }
}

/** Singleton rate limiter for the proxy server. */
export const proxyRateLimiter = new RateLimiter();
