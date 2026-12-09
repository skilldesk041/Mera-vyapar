import fs from "node:fs";
import path from "node:path";
import { getDb } from "../db";
import { ensureMonitoringSchema } from "./schema";
import { sampleRuntimeMetrics, extractFeatureFromEndpoint } from "./runtime";

export type RiskLevel = "NORMAL" | "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" | "UNKNOWN";

export interface ResourceBudgetConfig {
  resource_key: string;
  display_name: string;
  unit: string;
  quota_limit: number | null;
  limit_type: "hard" | "soft";
  warn_pct: number;
  high_pct: number;
  critical_pct: number;
  billing_period: string;
  reset_day: number | null;
}

function classifyRisk(
  percentUsed: number | null,
  cfg?: ResourceBudgetConfig
): { risk: RiskLevel; reason: string } {
  if (percentUsed === null) {
    return { risk: "UNKNOWN", reason: "Limit or usage data unavailable" };
  }
  const warn = cfg?.warn_pct ?? 70;
  const high = cfg?.high_pct ?? 85;
  const crit = cfg?.critical_pct ?? 95;
  if (percentUsed >= crit) {
    return { risk: "CRITICAL", reason: `Usage (${percentUsed}%) >= critical threshold (${crit}%)` };
  }
  if (percentUsed >= high) {
    return { risk: "HIGH", reason: `Usage (${percentUsed}%) >= high threshold (${high}%)` };
  }
  if (percentUsed >= warn) {
    return { risk: "MEDIUM", reason: `Usage (${percentUsed}%) >= warning threshold (${warn}%)` };
  }
  if (percentUsed >= Math.max(25, warn - 20)) {
    return { risk: "LOW", reason: "Consumption increasing; within safe limits" };
  }
  return { risk: "NORMAL", reason: "Consumption within normal operating range" };
}

function pctChange(today: number, yesterday: number): number | null {
  if (yesterday === 0) return today === 0 ? 0 : null;
  return Number((((today - yesterday) / yesterday) * 100).toFixed(2));
}

export function getResourceIntelligence() {
  const db = getDb();
  ensureMonitoringSchema(db);

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const elapsedMs = Math.max(60_000, now.getTime() - startOfToday.getTime());
  const elapsedMinutes = elapsedMs / 60_000;
  const startOfYesterday = new Date(startOfToday.getTime() - 24 * 60 * 60_000);
  const yesterdaySameTime = new Date(startOfYesterday.getTime() + elapsedMs);

  const todayStats = db.prepare(`
    SELECT
      COUNT(*) as reqs,
      COALESCE(SUM(db_reads), 0) as db_reads,
      COALESCE(SUM(db_writes + db_deletes), 0) as db_writes,
      COALESCE(SUM(response_size_bytes), 0) as bytes
    FROM mon_request_traces
    WHERE timestamp >= ? AND timestamp <= ?
  `).get(startOfToday.toISOString(), now.toISOString()) as Record<string, number>;

  const yestStats = db.prepare(`
    SELECT
      COUNT(*) as reqs,
      COALESCE(SUM(db_reads), 0) as db_reads,
      COALESCE(SUM(db_writes + db_deletes), 0) as db_writes,
      COALESCE(SUM(response_size_bytes), 0) as bytes
    FROM mon_request_traces
    WHERE timestamp >= ? AND timestamp <= ?
  `).get(startOfYesterday.toISOString(), yesterdaySameTime.toISOString()) as Record<string, number>;

  const budgets = db.prepare(`SELECT * FROM mon_resource_budgets`).all() as ResourceBudgetConfig[];
  const budgetMap = new Map(budgets.map((b) => [b.resource_key, b]));

  let dbSizeMb = 0;
  try {
    const dbPath = path.join(process.cwd(), ".data", "mera-vyapar.db");
    if (fs.existsSync(dbPath)) dbSizeMb = Number((fs.statSync(dbPath).size / (1024 * 1024)).toFixed(2));
  } catch {
    dbSizeMb = 0;
  }

  const runtime = sampleRuntimeMetrics();

  const buildResource = (
    key: string,
    name: string,
    unit: string,
    todayVal: number | null,
    yesterdayVal: number | null,
    defaultLimit: number | null,
    source: string,
    accuracy: "LIVE" | "ACTUAL" | "ESTIMATED" | "UNAVAILABLE"
  ) => {
    const cfg = budgetMap.get(key);
    const limit = cfg?.quota_limit ?? defaultLimit;
    const remaining = limit !== null && todayVal !== null ? Number(Math.max(0, limit - todayVal).toFixed(2)) : null;
    const pctUsed = limit !== null && limit > 0 && todayVal !== null ? Number(((todayVal / limit) * 100).toFixed(2)) : null;
    const ratePerMin = todayVal !== null ? Number((todayVal / elapsedMinutes).toFixed(3)) : null;

    let forecastHours: number | null = null;
    let forecastStatus = "Insufficient historical data";
    let confidence = "N/A";
    if (remaining !== null && ratePerMin !== null && ratePerMin > 0 && elapsedMinutes >= 5) {
      forecastHours = Number((remaining / (ratePerMin * 60)).toFixed(1));
      forecastStatus = forecastHours < 24 ? `~${forecastHours} hours` : `~${(forecastHours / 24).toFixed(1)} days`;
      confidence = elapsedMinutes >= 60 ? "Medium (linear rate)" : "Low (<1h window)";
    } else if (limit === null) {
      forecastStatus = "Limit data unavailable";
    }

    const { risk, reason } = classifyRisk(pctUsed, cfg);

    return {
      key,
      name,
      unit,
      today: todayVal,
      yesterdaySameWindow: yesterdayVal,
      delta: todayVal !== null && yesterdayVal !== null ? Number((todayVal - yesterdayVal).toFixed(2)) : null,
      pctChange: todayVal !== null && yesterdayVal !== null ? pctChange(todayVal, yesterdayVal) : null,
      quotaLimit: limit,
      remainingQuota: remaining,
      percentUsed: pctUsed,
      ratePerMin,
      forecastExhaustion: forecastStatus,
      forecastConfidence: confidence,
      risk,
      riskReason: reason,
      limitType: cfg?.limit_type ?? "soft",
      source,
      accuracy,
      lastUpdated: now.toISOString(),
    };
  };

  const resources = [
    buildResource("api_requests", "API Requests (Today)", "reqs", todayStats.reqs, yestStats.reqs, null, "mon_request_traces", "LIVE"),
    buildResource("db_reads", "Database Reads (Today)", "ops", todayStats.db_reads, yestStats.db_reads, null, "SQLite instrumented", "LIVE"),
    buildResource("db_writes", "Database Writes/Deletes (Today)", "ops", todayStats.db_writes, yestStats.db_writes, null, "SQLite instrumented", "LIVE"),
    buildResource("sqlite_storage", "SQLite Database Storage", "MB", dbSizeMb, null, 2048, "fs.statSync(.data/mera-vyapar.db)", "ACTUAL"),
    buildResource("heap_memory", "Node.js Heap Memory", "MB", runtime.heapUsedMb, null, runtime.heapTotalMb, "process.memoryUsage()", "LIVE"),
    buildResource("bandwidth_out", "Response Bandwidth (Today)", "KB", Number((todayStats.bytes / 1024).toFixed(1)), Number((yestStats.bytes / 1024).toFixed(1)), null, "mon_request_traces", "LIVE"),
    buildResource("cloud_quotas", "External Cloud Quotas (Vercel / Firebase)", "units", null, null, null, "Provider Billing API", "UNAVAILABLE"),
  ];

  return {
    resources,
    elapsedMinutesToday: Math.round(elapsedMinutes),
    lastUpdated: now.toISOString(),
  };
}

export function getConsumptionSourceInvestigation(limit = 15) {
  const db = getDb();
  ensureMonitoringSchema(db);
  const since = new Date(Date.now() - 24 * 60 * 60_000).toISOString();

  const topEndpoints = db.prepare(`
    SELECT endpoint, method, COUNT(*) as requests, SUM(db_reads + db_writes) as db_ops,
           AVG(duration_ms) as avg_ms, MAX(request_id) as sample_request_id
    FROM mon_request_traces
    WHERE timestamp >= ?
    GROUP BY endpoint, method
    ORDER BY requests DESC
    LIMIT ?
  `).all(since, limit);

  const topTenants = db.prepare(`
    SELECT COALESCE(business_id, 'anonymous') as business_id, COUNT(*) as requests,
           SUM(db_reads + db_writes) as db_ops, SUM(CASE WHEN status_code >= 400 THEN 1 ELSE 0 END) as errors
    FROM mon_request_traces
    WHERE timestamp >= ?
    GROUP BY COALESCE(business_id, 'anonymous')
    ORDER BY requests DESC
    LIMIT ?
  `).all(since, limit);

  return { topEndpoints, topTenants, lastUpdated: new Date().toISOString() };
}

export function getOptimizationRecommendations() {
  const db = getDb();
  ensureMonitoringSchema(db);
  const since = new Date(Date.now() - 24 * 60 * 60_000).toISOString();

  const rows = db.prepare(`
    SELECT endpoint, method, COUNT(*) as reqs, SUM(db_reads) as db_reads,
           SUM(CASE WHEN status_code >= 400 THEN 1 ELSE 0 END) as errors, AVG(duration_ms) as avg_ms
    FROM mon_request_traces
    WHERE timestamp >= ?
    GROUP BY endpoint, method
    HAVING reqs >= 10
    ORDER BY db_reads DESC
    LIMIT 20
  `).all(since) as Array<{
    endpoint: string;
    method: string;
    reqs: number;
    db_reads: number;
    errors: number;
    avg_ms: number;
  }>;

  const recommendations: Array<Record<string, unknown>> = [];
  for (const r of rows) {
    const readsPerReq = r.db_reads / Math.max(1, r.reqs);
    if (readsPerReq >= 15) {
      recommendations.push({
        problem: "High database reads per request",
        evidence: `${r.reqs} requests triggered ${r.db_reads} DB reads (${readsPerReq.toFixed(1)} reads/req)`,
        endpoint: `${r.method} ${r.endpoint}`,
        feature: extractFeatureFromEndpoint(r.endpoint),
        recommendedFix: "Add short-TTL in-memory caching or batch SQLite queries with JOINs.",
        risk: "Stale cache if invalidation is missed on writes.",
      });
    }
    if (r.errors / Math.max(1, r.reqs) >= 0.25) {
      recommendations.push({
        problem: "High failure rate generating wasted work",
        evidence: `${r.errors} of ${r.reqs} requests failed (${((r.errors / r.reqs) * 100).toFixed(1)}%)`,
        endpoint: `${r.method} ${r.endpoint}`,
        feature: extractFeatureFromEndpoint(r.endpoint),
        recommendedFix: "Inspect Request Explorer for 4xx/5xx causes and add client-side backoff.",
        risk: "None",
      });
    }
  }

  return { recommendations, lastUpdated: new Date().toISOString() };
}

export function upsertResourceBudget(input: ResourceBudgetConfig): void {
  const db = getDb();
  ensureMonitoringSchema(db);
  db.prepare(`
    INSERT INTO mon_resource_budgets (
      resource_key, display_name, unit, quota_limit, limit_type,
      warn_pct, high_pct, critical_pct, billing_period, reset_day, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(resource_key) DO UPDATE SET
      quota_limit = excluded.quota_limit,
      limit_type = excluded.limit_type,
      warn_pct = excluded.warn_pct,
      high_pct = excluded.high_pct,
      critical_pct = excluded.critical_pct,
      updated_at = excluded.updated_at
  `).run(
    input.resource_key,
    input.display_name,
    input.unit,
    input.quota_limit,
    input.limit_type,
    input.warn_pct,
    input.high_pct,
    input.critical_pct,
    input.billing_period,
    input.reset_day,
    new Date().toISOString()
  );
}
