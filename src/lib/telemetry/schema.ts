import type { DatabaseSync } from "node:sqlite";

let schemaInitialized = false;

export function ensureMonitoringSchema(db: DatabaseSync): void {
  if (schemaInitialized) return;

  db.exec(`
    CREATE TABLE IF NOT EXISTS mon_request_traces (
      id TEXT PRIMARY KEY,
      request_id TEXT NOT NULL,
      trace_id TEXT NOT NULL,
      parent_span_id TEXT,
      span_id TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      endpoint TEXT NOT NULL,
      method TEXT NOT NULL,
      origin_ip TEXT,
      user_agent TEXT,
      user_id TEXT,
      business_id TEXT,
      user_role TEXT,
      status_code INTEGER NOT NULL,
      duration_ms REAL NOT NULL,
      response_size_bytes INTEGER NOT NULL DEFAULT 0,
      error_class TEXT,
      error_message TEXT,
      rate_limit_result TEXT,
      auth_result TEXT,
      authz_result TEXT,
      tenant_isolation_result TEXT,
      db_reads INTEGER NOT NULL DEFAULT 0,
      db_writes INTEGER NOT NULL DEFAULT 0,
      db_deletes INTEGER NOT NULL DEFAULT 0,
      db_errors INTEGER NOT NULL DEFAULT 0,
      db_duration_ms REAL NOT NULL DEFAULT 0,
      external_calls_json TEXT,
      bg_tasks_json TEXT,
      slow_queries_json TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_mon_req_ts ON mon_request_traces(timestamp DESC);
    CREATE INDEX IF NOT EXISTS idx_mon_req_id ON mon_request_traces(request_id);
    CREATE INDEX IF NOT EXISTS idx_mon_trace_id ON mon_request_traces(trace_id);
    CREATE INDEX IF NOT EXISTS idx_mon_req_biz ON mon_request_traces(business_id, timestamp DESC);
    CREATE INDEX IF NOT EXISTS idx_mon_req_user ON mon_request_traces(user_id, timestamp DESC);
    CREATE INDEX IF NOT EXISTS idx_mon_req_endpoint ON mon_request_traces(endpoint, timestamp DESC);

    CREATE TABLE IF NOT EXISTS mon_slow_queries (
      id TEXT PRIMARY KEY,
      timestamp TEXT NOT NULL,
      request_id TEXT,
      trace_id TEXT,
      business_id TEXT,
      operation TEXT NOT NULL,
      sql_preview TEXT NOT NULL,
      duration_ms REAL NOT NULL,
      failed INTEGER NOT NULL DEFAULT 0,
      error_message TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_mon_slow_ts ON mon_slow_queries(timestamp DESC);

    CREATE TABLE IF NOT EXISTS mon_security_incidents (
      id TEXT PRIMARY KEY,
      timestamp TEXT NOT NULL,
      severity TEXT NOT NULL,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      detection_reason TEXT NOT NULL,
      business_id TEXT,
      user_id TEXT,
      origin_ip TEXT,
      related_request_ids_json TEXT,
      evidence_json TEXT,
      status TEXT NOT NULL DEFAULT 'open',
      assigned_to TEXT,
      resolution_notes TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_mon_sec_ts ON mon_security_incidents(timestamp DESC);
    CREATE INDEX IF NOT EXISTS idx_mon_sec_status ON mon_security_incidents(status, severity);

    CREATE TABLE IF NOT EXISTS mon_jobs_webhooks (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      job_or_event_id TEXT NOT NULL,
      source TEXT NOT NULL,
      trigger_source TEXT,
      business_id TEXT,
      request_id TEXT,
      idempotency_key TEXT,
      signature_verified INTEGER,
      started_at TEXT NOT NULL,
      completed_at TEXT,
      duration_ms REAL,
      retry_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      response_status INTEGER,
      failure_reason TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_mon_jobs_ts ON mon_jobs_webhooks(started_at DESC);

    CREATE TABLE IF NOT EXISTS mon_alert_rules (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      metric_key TEXT NOT NULL,
      threshold REAL NOT NULL,
      window_minutes INTEGER NOT NULL DEFAULT 5,
      severity TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      cooldown_minutes INTEGER NOT NULL DEFAULT 15,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS mon_alert_events (
      id TEXT PRIMARY KEY,
      rule_id TEXT NOT NULL,
      dedup_key TEXT NOT NULL,
      severity TEXT NOT NULL,
      title TEXT NOT NULL,
      details TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      acknowledged_by TEXT,
      resolved_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_mon_alert_ts ON mon_alert_events(created_at DESC);

    CREATE TABLE IF NOT EXISTS mon_cost_records (
      id TEXT PRIMARY KEY,
      period_date TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      classification TEXT NOT NULL,
      business_id TEXT,
      feature_key TEXT,
      usage_quantity REAL NOT NULL DEFAULT 0,
      usage_unit TEXT NOT NULL,
      amount_inr REAL NOT NULL DEFAULT 0,
      source TEXT NOT NULL,
      notes TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_mon_cost_date ON mon_cost_records(period_date DESC);

    CREATE TABLE IF NOT EXISTS mon_health_status (
      id TEXT PRIMARY KEY,
      last_flush_at TEXT,
      last_flush_duration_ms REAL,
      buffered_events INTEGER NOT NULL DEFAULT 0,
      dropped_events INTEGER NOT NULL DEFAULT 0,
      total_flushed_events INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS mon_resource_budgets (
      resource_key TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      unit TEXT NOT NULL,
      quota_limit REAL,
      limit_type TEXT NOT NULL DEFAULT 'soft',
      warn_pct INTEGER NOT NULL DEFAULT 70,
      high_pct INTEGER NOT NULL DEFAULT 85,
      critical_pct INTEGER NOT NULL DEFAULT 95,
      billing_period TEXT NOT NULL DEFAULT 'monthly',
      reset_day INTEGER,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS mon_devices (
      device_id TEXT PRIMARY KEY,
      device_category TEXT NOT NULL,
      os_name TEXT NOT NULL,
      browser_name TEXT NOT NULL,
      app_version TEXT,
      last_user_id TEXT,
      last_business_id TEXT,
      last_session_id TEXT,
      first_seen_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      telemetry_status TEXT NOT NULL DEFAULT 'active'
    );
  `);

  const alterCols = [
    "ALTER TABLE mon_request_traces ADD COLUMN device_id TEXT",
    "ALTER TABLE mon_request_traces ADD COLUMN session_id TEXT",
    "ALTER TABLE mon_request_traces ADD COLUMN device_category TEXT",
    "ALTER TABLE mon_request_traces ADD COLUMN os_name TEXT",
    "ALTER TABLE mon_request_traces ADD COLUMN browser_name TEXT",
  ];
  for (const sql of alterCols) {
    try {
      db.exec(sql);
    } catch {
      // Column already exists
    }
  }

  schemaInitialized = true;
}
