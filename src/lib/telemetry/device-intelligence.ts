import { getDb } from "../db";
import { ensureMonitoringSchema } from "./schema";
import { resolveRangeWindow, type TimeRangeKey } from "./queries";

export function getDeviceRegistry(range: TimeRangeKey) {
  const db = getDb();
  ensureMonitoringSchema(db);
  const { startIso, endIso } = resolveRangeWindow(range);

  const devices = db.prepare(`
    SELECT
      d.device_id,
      d.device_category,
      d.os_name,
      d.browser_name,
      d.last_user_id,
      d.last_business_id,
      d.last_session_id,
      d.first_seen_at,
      d.last_seen_at,
      d.telemetry_status,
      COUNT(t.id) as request_count,
      SUM(CASE WHEN t.status_code >= 400 THEN 1 ELSE 0 END) as error_count,
      COALESCE(SUM(t.db_reads), 0) as db_reads,
      COALESCE(SUM(t.db_writes + t.db_deletes), 0) as db_writes,
      AVG(t.duration_ms) as avg_duration_ms
    FROM mon_devices d
    LEFT JOIN mon_request_traces t
      ON t.device_id = d.device_id AND t.timestamp >= ? AND t.timestamp <= ?
    GROUP BY d.device_id
    ORDER BY d.last_seen_at DESC
    LIMIT 100
  `).all(startIso, endIso);

  const byCategory = db.prepare(`
    SELECT COALESCE(device_category, 'unknown') as category, COUNT(*) as requests,
           SUM(CASE WHEN status_code >= 400 THEN 1 ELSE 0 END) as errors
    FROM mon_request_traces
    WHERE timestamp >= ? AND timestamp <= ?
    GROUP BY COALESCE(device_category, 'unknown')
  `).all(startIso, endIso);

  return { devices, byCategory, lastUpdated: new Date().toISOString() };
}

export function getSessionExplorer(limit = 100) {
  const db = getDb();
  ensureMonitoringSchema(db);

  const sessions = db.prepare(`
    SELECT
      s.id as session_id,
      s.user_id,
      u.email as user_email,
      s.active_business_id,
      s.created_at,
      s.expires_at,
      COUNT(t.id) as request_count,
      SUM(CASE WHEN t.status_code >= 400 THEN 1 ELSE 0 END) as error_count,
      MAX(t.timestamp) as last_activity_at,
      MAX(t.device_id) as device_id
    FROM sessions s
    LEFT JOIN users u ON u.id = s.user_id
    LEFT JOIN mon_request_traces t ON t.session_id = s.id
    GROUP BY s.id
    ORDER BY s.created_at DESC
    LIMIT ?
  `).all(Math.min(200, limit));

  return { sessions, lastUpdated: new Date().toISOString() };
}

export function revokeSessionServerSide(sessionId: string): boolean {
  const db = getDb();
  const res = db.prepare(`DELETE FROM sessions WHERE id = ?`).run(sessionId) as { changes?: number };
  return Number(res?.changes ?? 0) > 0;
}
