import { randomUUID } from "node:crypto";
import { getDb } from "../db";
import { ensureMonitoringSchema } from "./schema";
import { redactSensitiveData } from "./redactor";
import type { SlowQuerySample, ExternalCallSample } from "./context";

export interface RequestTraceRecord {
  id: string;
  requestId: string;
  traceId: string;
  parentSpanId?: string;
  spanId: string;
  timestamp: string;
  endpoint: string;
  method: string;
  originIp?: string;
  userAgent?: string;
  userId?: string;
  businessId?: string;
  userRole?: string;
  sessionId?: string;
  deviceId?: string;
  deviceCategory?: string;
  osName?: string;
  browserName?: string;
  statusCode: number;
  durationMs: number;
  responseSizeBytes: number;
  errorClass?: string;
  errorMessage?: string;
  rateLimitResult?: string;
  authResult?: string;
  authzResult?: string;
  tenantIsolationResult?: string;
  dbReads: number;
  dbWrites: number;
  dbDeletes: number;
  dbErrors: number;
  dbDurationMs: number;
  externalCalls?: ExternalCallSample[];
  bgTasks?: string[];
  slowQueries?: SlowQuerySample[];
}

const MAX_BUFFER_SIZE = 2000;
const FLUSH_BATCH_SIZE = 50;
const FLUSH_INTERVAL_MS = 2000;

const traceBuffer: RequestTraceRecord[] = [];
let droppedEvents = 0;
let totalFlushedEvents = 0;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let isFlushing = false;

function scheduleFlush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushTelemetryNow();
  }, FLUSH_INTERVAL_MS);
  if (typeof flushTimer.unref === "function") {
    flushTimer.unref();
  }
}

export function enqueueRequestTrace(record: RequestTraceRecord): void {
  if (traceBuffer.length >= MAX_BUFFER_SIZE) {
    traceBuffer.shift();
    droppedEvents += 1;
  }
  traceBuffer.push(record);
  if (traceBuffer.length >= FLUSH_BATCH_SIZE) {
    void flushTelemetryNow();
  } else {
    scheduleFlush();
  }
}

export async function flushTelemetryNow(): Promise<void> {
  if (isFlushing || traceBuffer.length === 0) return;
  isFlushing = true;
  const startMs = performance.now();
  const batch = traceBuffer.splice(0, traceBuffer.length);

  try {
    const db = getDb();
    ensureMonitoringSchema(db);

    const insertTrace = db.prepare(`
      INSERT OR IGNORE INTO mon_request_traces (
        id, request_id, trace_id, parent_span_id, span_id, timestamp,
        endpoint, method, origin_ip, user_agent, user_id, business_id, user_role,
        session_id, device_id, device_category, os_name, browser_name,
        status_code, duration_ms, response_size_bytes, error_class, error_message,
        rate_limit_result, auth_result, authz_result, tenant_isolation_result,
        db_reads, db_writes, db_deletes, db_errors, db_duration_ms,
        external_calls_json, bg_tasks_json, slow_queries_json
      ) VALUES (
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?
      )
    `);

    const upsertDevice = db.prepare(`
      INSERT INTO mon_devices (
        device_id, device_category, os_name, browser_name,
        last_user_id, last_business_id, last_session_id,
        first_seen_at, last_seen_at, telemetry_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')
      ON CONFLICT(device_id) DO UPDATE SET
        last_user_id = COALESCE(excluded.last_user_id, mon_devices.last_user_id),
        last_business_id = COALESCE(excluded.last_business_id, mon_devices.last_business_id),
        last_session_id = COALESCE(excluded.last_session_id, mon_devices.last_session_id),
        last_seen_at = excluded.last_seen_at
    `);

    const insertSlow = db.prepare(`
      INSERT OR IGNORE INTO mon_slow_queries (
        id, timestamp, request_id, trace_id, business_id,
        operation, sql_preview, duration_ms, failed, error_message
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec("BEGIN");
    try {
      for (const r of batch) {
        insertTrace.run(
          r.id,
          r.requestId,
          r.traceId,
          r.parentSpanId ?? null,
          r.spanId,
          r.timestamp,
          r.endpoint,
          r.method,
          r.originIp ?? null,
          r.userAgent ? r.userAgent.slice(0, 250) : null,
          r.userId ?? null,
          r.businessId ?? null,
          r.userRole ?? null,
          r.sessionId ?? null,
          r.deviceId ?? null,
          r.deviceCategory ?? null,
          r.osName ?? null,
          r.browserName ?? null,
          r.statusCode,
          Number(r.durationMs.toFixed(2)),
          r.responseSizeBytes,
          r.errorClass ?? null,
          r.errorMessage ? r.errorMessage.slice(0, 500) : null,
          r.rateLimitResult ?? null,
          r.authResult ?? null,
          r.authzResult ?? null,
          r.tenantIsolationResult ?? null,
          r.dbReads,
          r.dbWrites,
          r.dbDeletes,
          r.dbErrors,
          Number(r.dbDurationMs.toFixed(2)),
          r.externalCalls?.length ? JSON.stringify(redactSensitiveData(r.externalCalls)) : null,
          r.bgTasks?.length ? JSON.stringify(r.bgTasks) : null,
          r.slowQueries?.length ? JSON.stringify(r.slowQueries) : null
        );

        if (r.deviceId) {
          upsertDevice.run(
            r.deviceId,
            r.deviceCategory || "desktop",
            r.osName || "Other",
            r.browserName || "Other",
            r.userId ?? null,
            r.businessId ?? null,
            r.sessionId ?? null,
            r.timestamp,
            r.timestamp
          );
        }

        if (r.slowQueries?.length) {
          for (const sq of r.slowQueries) {
            insertSlow.run(
              `sq_${randomUUID()}`,
              sq.timestamp,
              r.requestId,
              r.traceId,
              r.businessId ?? null,
              sq.operation,
              sq.sqlPreview,
              sq.durationMs,
              sq.failed ? 1 : 0,
              sq.errorMessage ?? null
            );
          }
        }
      }
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }

    totalFlushedEvents += batch.length;
    const flushDurationMs = Number((performance.now() - startMs).toFixed(2));
    const nowIso = new Date().toISOString();

    db.prepare(`
      INSERT INTO mon_health_status (
        id, last_flush_at, last_flush_duration_ms, buffered_events,
        dropped_events, total_flushed_events, last_error, updated_at
      ) VALUES ('singleton', ?, ?, ?, ?, ?, NULL, ?)
      ON CONFLICT(id) DO UPDATE SET
        last_flush_at = excluded.last_flush_at,
        last_flush_duration_ms = excluded.last_flush_duration_ms,
        buffered_events = excluded.buffered_events,
        dropped_events = excluded.dropped_events,
        total_flushed_events = excluded.total_flushed_events,
        last_error = NULL,
        updated_at = excluded.updated_at
    `).run(nowIso, flushDurationMs, traceBuffer.length, droppedEvents, totalFlushedEvents, nowIso);
  } catch (err) {
    try {
      const db = getDb();
      ensureMonitoringSchema(db);
      const nowIso = new Date().toISOString();
      db.prepare(`
        INSERT INTO mon_health_status (
          id, last_flush_at, last_flush_duration_ms, buffered_events,
          dropped_events, total_flushed_events, last_error, updated_at
        ) VALUES ('singleton', NULL, NULL, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          buffered_events = excluded.buffered_events,
          dropped_events = excluded.dropped_events,
          last_error = excluded.last_error,
          updated_at = excluded.updated_at
      `).run(
        traceBuffer.length,
        droppedEvents,
        totalFlushedEvents,
        err instanceof Error ? err.message : String(err),
        nowIso
      );
    } catch {
      // Never throw from telemetry flusher
    }
  } finally {
    isFlushing = false;
  }
}

export function recordSecurityIncident(input: {
  severity: "informational" | "low" | "medium" | "high" | "critical";
  category: string;
  title: string;
  detectionReason: string;
  businessId?: string;
  userId?: string;
  originIp?: string;
  relatedRequestIds?: string[];
  evidence?: Record<string, unknown>;
}): void {
  try {
    const db = getDb();
    ensureMonitoringSchema(db);
    const nowIso = new Date().toISOString();
    db.prepare(`
      INSERT INTO mon_security_incidents (
        id, timestamp, severity, category, title, detection_reason,
        business_id, user_id, origin_ip, related_request_ids_json,
        evidence_json, status, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
    `).run(
      `sec_${randomUUID()}`,
      nowIso,
      input.severity,
      input.category,
      input.title,
      input.detectionReason,
      input.businessId ?? null,
      input.userId ?? null,
      input.originIp ?? null,
      input.relatedRequestIds ? JSON.stringify(input.relatedRequestIds) : null,
      input.evidence ? JSON.stringify(redactSensitiveData(input.evidence)) : null,
      nowIso
    );
  } catch {
    // Never break business flow
  }
}

export function recordJobOrWebhook(input: {
  kind: "job" | "webhook";
  jobOrEventId: string;
  source: string;
  triggerSource?: string;
  businessId?: string;
  requestId?: string;
  idempotencyKey?: string;
  signatureVerified?: boolean;
  startedAt: string;
  completedAt?: string;
  durationMs?: number;
  retryCount?: number;
  status: "running" | "succeeded" | "failed" | "retrying" | "duplicate_ignored";
  responseStatus?: number;
  failureReason?: string;
}): void {
  try {
    const db = getDb();
    ensureMonitoringSchema(db);
    db.prepare(`
      INSERT INTO mon_jobs_webhooks (
        id, kind, job_or_event_id, source, trigger_source, business_id,
        request_id, idempotency_key, signature_verified, started_at,
        completed_at, duration_ms, retry_count, status, response_status, failure_reason
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      `jw_${randomUUID()}`,
      input.kind,
      input.jobOrEventId,
      input.source,
      input.triggerSource ?? null,
      input.businessId ?? null,
      input.requestId ?? null,
      input.idempotencyKey ?? null,
      input.signatureVerified === undefined ? null : input.signatureVerified ? 1 : 0,
      input.startedAt,
      input.completedAt ?? null,
      input.durationMs ?? null,
      input.retryCount ?? 0,
      input.status,
      input.responseStatus ?? null,
      input.failureReason ?? null
    );
  } catch {
    // Never break business flow
  }
}
