// Token buckets keyed by session, participant or address. Idle keys are forgotten.
export function createRateLimiter({ perMinute, now = Date.now }) {
  const buckets = new Map();
  const rate = perMinute / 60_000;
  return {
    /** Takes one token. Returns false when the key has used its share. */
    take(key) {
      const time = now();
      const bucket = buckets.get(key) ?? { tokens: perMinute, at: time };
      const tokens = Math.min(perMinute, bucket.tokens + Math.max(0, time - bucket.at) * rate);
      const allowed = tokens >= 1;
      buckets.set(key, { tokens: allowed ? tokens - 1 : tokens, at: time });
      return allowed;
    },
    sweep() {
      const time = now();
      for (const [key, bucket] of buckets) if (bucket.tokens + (time - bucket.at) * rate >= perMinute) buckets.delete(key);
    },
    size: () => buckets.size,
  };
}
