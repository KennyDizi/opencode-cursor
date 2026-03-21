export enum CircuitState {
  CLOSED = "closed",
  OPEN = "open",
  HALF_OPEN = "half_open",
}

export interface CircuitBreakerConfig {
  failureThreshold: number;
  cooldownMs: number;
  successThreshold: number;
}

interface BreakerEntry {
  failures: number;
  successes: number;
  state: CircuitState;
  lastFailure: number;
  lastStateChange: number;
}

const DEFAULT_CONFIG: CircuitBreakerConfig = {
  failureThreshold: 5,
  cooldownMs: 30_000,
  successThreshold: 2,
};

export class CircuitBreaker {
  readonly #config: CircuitBreakerConfig;
  readonly #entries = new Map<string, BreakerEntry>();

  constructor(config: Partial<CircuitBreakerConfig> = {}) {
    this.#config = { ...DEFAULT_CONFIG, ...config };
  }

  canExecute(key: string): boolean {
    const entry = this.#entries.get(key);
    if (!entry) return true;

    if (entry.state === CircuitState.CLOSED) return true;

    if (entry.state === CircuitState.OPEN) {
      const now = Date.now();
      if (now - entry.lastStateChange >= this.#config.cooldownMs) {
        entry.state = CircuitState.HALF_OPEN;
        entry.successes = 0;
        entry.lastStateChange = now;
        return true;
      }
      return false;
    }

    return true;
  }

  recordSuccess(key: string): void {
    const entry = this.#entries.get(key);
    if (!entry) return;

    if (entry.state === CircuitState.HALF_OPEN) {
      entry.successes++;
      if (entry.successes >= this.#config.successThreshold) {
        entry.state = CircuitState.CLOSED;
        entry.failures = 0;
        entry.lastStateChange = Date.now();
      }
    } else if (entry.state === CircuitState.CLOSED) {
      entry.failures = Math.max(0, entry.failures - 1);
    }
  }

  recordFailure(key: string): void {
    const now = Date.now();
    let entry = this.#entries.get(key);

    if (!entry) {
      entry = {
        failures: 0,
        successes: 0,
        state: CircuitState.CLOSED,
        lastFailure: now,
        lastStateChange: now,
      };
      this.#entries.set(key, entry);
    }

    entry.failures++;
    entry.lastFailure = now;

    if (entry.state === CircuitState.HALF_OPEN) {
      entry.state = CircuitState.OPEN;
      entry.lastStateChange = now;
    } else if (entry.state === CircuitState.CLOSED) {
      if (entry.failures >= this.#config.failureThreshold) {
        entry.state = CircuitState.OPEN;
        entry.lastStateChange = now;
      }
    }
  }

  getState(key: string): CircuitState {
    return this.#entries.get(key)?.state ?? CircuitState.CLOSED;
  }

  getFailureCount(key: string): number {
    return this.#entries.get(key)?.failures ?? 0;
  }

  reset(key: string): void {
    this.#entries.delete(key);
  }

  resetAll(): void {
    this.#entries.clear();
  }

  retryAfterSeconds(key: string): number {
    const entry = this.#entries.get(key);
    if (!entry || entry.state !== CircuitState.OPEN) return 0;
    const elapsed = Date.now() - entry.lastStateChange;
    const remaining = this.#config.cooldownMs - elapsed;
    return Math.max(0, Math.ceil(remaining / 1000));
  }
}

export const bridgeCircuitBreaker = new CircuitBreaker();
