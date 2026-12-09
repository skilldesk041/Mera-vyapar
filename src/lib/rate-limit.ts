import { getDb } from "./db";
import { getTelemetryContext } from "./telemetry/context";

const buckets = new Map<string, number[]>();
const MAX_BUCKETS = 10000;

interface PolicyCacheEntry {
  maxRequests: number;
  windowMs: number;
  enabled: boolean;
}
let policyCache: { loadedAt: number; map: Map<string, PolicyCacheEntry> } | null = null;

function loadRateLimitPolicies(): Map<string, PolicyCacheEntry> {
  const now = Date.now();
  if (policyCache && now - policyCache.loadedAt < 30_000) {
    return policyCache.map;
  }
  const map = new Map<string, PolicyCacheEntry>();
  try {
    const db = getDb();
    const rows = db
      .prepare("SELECT policy_key, requests_per_minute, burst_limit, is_enabled FROM saas_rate_limit_policies")
      .all() as Array<{
        policy_key: string;
        requests_per_minute: number;
        burst_limit?: number;
        is_enabled: number;
      }>;
    for (const r of rows) {
      map.set(r.policy_key, {
        maxRequests: Math.max(1, Number(r.requests_per_minute || 60)),
        windowMs: 60_000,
        enabled: Number(r.is_enabled) === 1,
      });
    }
  } catch {
    // Fallback to caller defaults if table not ready
  }
  policyCache = { loadedAt: now, map };
  return map;
}

export function checkRateLimit(
  key: string,
  maxRequests = 20,
  windowMs = 5 * 60 * 1000
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - windowMs;
  const timestamps = (buckets.get(key) || []).filter((t) => t > cutoff);

  const ctx = getTelemetryContext();

  if (timestamps.length >= maxRequests) {
    const oldest = timestamps[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    buckets.set(key, timestamps);
    if (ctx) ctx.rateLimitResult = "limited";
    return { allowed: false, retryAfterSec };
  }

  if (buckets.size >= MAX_BUCKETS && !buckets.has(key)) {
    const firstKey = buckets.keys().next().value;
    if (firstKey !== undefined) buckets.delete(firstKey);
  }

  timestamps.push(now);
  buckets.set(key, timestamps);
  if (ctx) ctx.rateLimitResult = "allowed";
  return { allowed: true, retryAfterSec: 0 };
}

export function checkPolicyRateLimit(
  policyKey: string,
  identifier: string,
  fallbackMax = 60,
  fallbackWindowMs = 60_000
): { allowed: boolean; retryAfterSec: number } {
  const policies = loadRateLimitPolicies();
  const policy = policies.get(policyKey);
  if (policy && !policy.enabled) {
    return { allowed: true, retryAfterSec: 0 };
  }
  const maxReq = policy ? policy.maxRequests : fallbackMax;
  const winMs = policy ? policy.windowMs : fallbackWindowMs;
  return checkRateLimit(`${policyKey}:${identifier}`, maxReq, winMs);
}

export function getClientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "unknown";
}
