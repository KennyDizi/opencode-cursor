interface Counter {
  value: number;
}

interface Histogram {
  counts: number[];
  total: number;
  min: number;
  max: number;
}

function createHistogram(): Histogram {
  return { counts: new Array(11).fill(0), total: 0, min: Infinity, max: 0 };
}

function recordHistogram(h: Histogram, value: number): void {
  h.total += value;
  h.min = Math.min(h.min, value);
  h.max = Math.max(h.max, value);
  const bucket = Math.min(10, Math.floor(Math.log10(Math.max(1, value)) + 1));
  h.counts[bucket]++;
}

function printHistogram(h: Histogram): Record<string, number> {
  const result: Record<string, number> = {};
  for (let i = 0; i < h.counts.length; i++) {
    result[`bucket_${i}`] = h.counts[i];
  }
  result.sum = h.total;
  result.min = h.min === Infinity ? 0 : h.min;
  result.max = h.max;
  return result;
}

export const metrics = {
  httpRequests: Object.create(null) as Record<string, Counter>,
  httpRequestDuration: Object.create(null) as Record<string, Histogram>,
  bridgeOpened: 0,
  bridgeClosed: 0,
  bridgeErrors: 0,
  rateLimitHits: 0,

  getRequestCounter(method: string, path: string): number {
    const key = `${method} ${path}`;
    return (
      (this.httpRequests[key]?.value ?? 0) + (this.httpRequests[`${method} ${path}`]?.value ?? 0)
    );
  },

  recordRequest(method: string, path: string, durationMs: number): void {
    const key = `${method} ${path}`;
    if (!this.httpRequests[key]) {
      this.httpRequests[key] = { value: 0 };
      this.httpRequestDuration[key] = createHistogram();
    }
    this.httpRequests[key].value++;
    recordHistogram(this.httpRequestDuration[key], durationMs);
  },

  recordBridgeOpened(): void {
    this.bridgeOpened++;
  },

  recordBridgeClosed(): void {
    this.bridgeClosed++;
  },

  recordBridgeError(): void {
    this.bridgeErrors++;
  },

  recordRateLimitHit(): void {
    this.rateLimitHits++;
  },

  snapshot(): Record<string, unknown> {
    const requests: Record<string, unknown> = {};
    for (const [key, counter] of Object.entries(this.httpRequests)) {
      const hist = this.httpRequestDuration[key];
      requests[key] = {
        count: counter.value,
        ...(hist ? printHistogram(hist) : {}),
      };
    }
    return {
      requests,
      bridges: {
        opened: this.bridgeOpened,
        closed: this.bridgeClosed,
        errors: this.bridgeErrors,
        active: this.bridgeOpened - this.bridgeClosed,
      },
      rateLimitHits: this.rateLimitHits,
    };
  },

  reset(): void {
    this.httpRequests = Object.create(null);
    this.httpRequestDuration = Object.create(null);
    this.bridgeOpened = 0;
    this.bridgeClosed = 0;
    this.bridgeErrors = 0;
    this.rateLimitHits = 0;
  },
};
