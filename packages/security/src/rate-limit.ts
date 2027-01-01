export interface RateLimitPolicy {
  name: string;
  maxRequests: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
}

export const RATE_LIMIT_POLICIES: Record<string, RateLimitPolicy> = {
  auth: { name: 'auth', maxRequests: 15, windowMs: 60_000 },
  api: { name: 'api', maxRequests: 120, windowMs: 60_000 },
  graphql: { name: 'graphql', maxRequests: 60, windowMs: 60_000 },
  mcp: { name: 'mcp', maxRequests: 40, windowMs: 60_000 },
  invite: { name: 'invite', maxRequests: 20, windowMs: 300_000 },
};

interface WindowBucket {
  timestamps: number[];
}

export interface RateLimitStore {
  consume(key: string, policy: RateLimitPolicy, now?: number): RateLimitResult;
  reset(): void;
}

class InMemorySlidingWindowStore implements RateLimitStore {
  private buckets = new Map<string, WindowBucket>();
  private lastPrune = Date.now();

  consume(key: string, policy: RateLimitPolicy, now = Date.now()): RateLimitResult {
    // Periodic pruning to bound memory usage
    if (now - this.lastPrune > 60_000) {
      this.prune(now);
      this.lastPrune = now;
    }

    const bucketKey = `${policy.name}:${key}`;
    const windowStart = now - policy.windowMs;
    const existing = this.buckets.get(bucketKey) ?? { timestamps: [] };
    const recent = existing.timestamps.filter((ts) => ts > windowStart);

    if (recent.length >= policy.maxRequests) {
      const oldest = recent[0] ?? now;
      const resetAt = oldest + policy.windowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - now) / 1000));
      this.buckets.set(bucketKey, { timestamps: recent });
      return {
        allowed: false,
        limit: policy.maxRequests,
        remaining: 0,
        resetAt,
        retryAfterSeconds,
      };
    }

    recent.push(now);
    this.buckets.set(bucketKey, { timestamps: recent });
    const resetAt = (recent[0] ?? now) + policy.windowMs;
    return {
      allowed: true,
      limit: policy.maxRequests,
      remaining: Math.max(0, policy.maxRequests - recent.length),
      resetAt,
      retryAfterSeconds: 0,
    };
  }

  private prune(now: number): void {
    const maxWindow = 300_000;
    for (const [k, bucket] of this.buckets.entries()) {
      const kept = bucket.timestamps.filter((ts) => ts > now - maxWindow);
      if (kept.length === 0) {
        this.buckets.delete(k);
      } else {
        bucket.timestamps = kept;
      }
    }
  }

  reset(): void {
    this.buckets.clear();
  }
}

const globalStoreKey = '__socialguardRateLimitStore__';
const globalObj = globalThis as unknown as Record<string, RateLimitStore | undefined>;

export function getRateLimitStore(): RateLimitStore {
  if (!globalObj[globalStoreKey]) {
    globalObj[globalStoreKey] = new InMemorySlidingWindowStore();
  }
  return globalObj[globalStoreKey]!;
}

export function checkRateLimit(
  identifier: string,
  policyName: keyof typeof RATE_LIMIT_POLICIES | RateLimitPolicy,
  now?: number
): RateLimitResult {
  if (process.env.RATE_LIMIT_ENABLED === 'false') {
    const policy =
      typeof policyName === 'string' ? RATE_LIMIT_POLICIES[policyName] : policyName;
    return {
      allowed: true,
      limit: policy.maxRequests,
      remaining: policy.maxRequests,
      resetAt: Date.now() + policy.windowMs,
      retryAfterSeconds: 0,
    };
  }
  const policy =
    typeof policyName === 'string' ? RATE_LIMIT_POLICIES[policyName] : policyName;
  return getRateLimitStore().consume(identifier, policy, now);
}

export function resetRateLimits(): void {
  getRateLimitStore().reset();
}

export function buildRateLimitHeaders(result: RateLimitResult): Record<string, string> {
  const headers: Record<string, string> = {
    'X-RateLimit-Limit': String(result.limit),
    'X-RateLimit-Remaining': String(result.remaining),
    'X-RateLimit-Reset': String(Math.ceil(result.resetAt / 1000)),
  };
  if (!result.allowed) {
    headers['Retry-After'] = String(result.retryAfterSeconds);
  }
  return headers;
}
