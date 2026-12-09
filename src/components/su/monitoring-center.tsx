"use client";

import React, { useEffect, useState, useCallback } from "react";
import {
  Activity,
  Database,
  ShieldAlert,
  Search,
  DollarSign,
  Cpu,
  Bell,
  RefreshCw,
  FileSearch,
  Server,
  Gauge,
  Layers,
  Building2,
  AlertTriangle,
  HardDrive,
  HeartPulse,
} from "lucide-react";
import { TimeSeriesChart, StatusBarChart, RequestWaterfall } from "./monitoring-charts";
import { monitoringController, type MonitoringBudgetStats } from "@/lib/telemetry/client-controller";

type SubView =
  | "overview"
  | "traffic"
  | "api"
  | "forensics"
  | "performance"
  | "database"
  | "quotas"
  | "costs"
  | "features"
  | "tenants"
  | "security"
  | "errors"
  | "infrastructure"
  | "jobs"
  | "explorer"
  | "health"
  | "devices"
  | "sessions";

type TimeRange = "live" | "1m" | "5m" | "15m" | "30m" | "1h" | "6h" | "24h" | "7d" | "30d";

const TABS: Array<{ id: SubView; label: string; icon: React.ReactNode }> = [
  { id: "overview", label: "Overview", icon: <Activity className="w-3.5 h-3.5" /> },
  { id: "traffic", label: "Live Traffic", icon: <Server className="w-3.5 h-3.5" /> },
  { id: "api", label: "API Analytics", icon: <Layers className="w-3.5 h-3.5" /> },
  { id: "forensics", label: "Request Explorer", icon: <FileSearch className="w-3.5 h-3.5" /> },
  { id: "performance", label: "Response Performance", icon: <Gauge className="w-3.5 h-3.5" /> },
  { id: "database", label: "Database Analytics", icon: <Database className="w-3.5 h-3.5" /> },
  { id: "quotas", label: "Quota & Usage", icon: <HardDrive className="w-3.5 h-3.5" /> },
  { id: "costs", label: "Cost Intelligence", icon: <DollarSign className="w-3.5 h-3.5" /> },
  { id: "features", label: "Feature Analytics", icon: <Layers className="w-3.5 h-3.5" /> },
  { id: "tenants", label: "Tenant Analytics", icon: <Building2 className="w-3.5 h-3.5" /> },
  { id: "security", label: "Security Center", icon: <ShieldAlert className="w-3.5 h-3.5" /> },
  { id: "errors", label: "Errors & Exceptions", icon: <AlertTriangle className="w-3.5 h-3.5" /> },
  { id: "infrastructure", label: "Infrastructure", icon: <Cpu className="w-3.5 h-3.5" /> },
  { id: "jobs", label: "Jobs & Webhooks", icon: <Bell className="w-3.5 h-3.5" /> },
  { id: "explorer", label: "Audit Explorer", icon: <Search className="w-3.5 h-3.5" /> },
  { id: "health", label: "Monitoring Health", icon: <HeartPulse className="w-3.5 h-3.5" /> },
  { id: "devices", label: "All Devices", icon: <Server className="w-3.5 h-3.5" /> },
  { id: "sessions", label: "Sessions", icon: <ShieldAlert className="w-3.5 h-3.5" /> },
];

export function MonitoringCenter() {
  const [view, setView] = useState<SubView>("overview");
  const [range, setRange] = useState<TimeRange>("1h");
  const [refreshSec, setRefreshSec] = useState<number>(60);
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchId, setSearchId] = useState("");
  const [lastFetchedAt, setLastFetchedAt] = useState<string | null>(null);
  const [budgetStats, setBudgetStats] = useState<MonitoringBudgetStats>(() => monitoringController.getStats());

  const fetchView = useCallback(async (targetView: SubView, targetRange: TimeRange, query?: string, bypassCache = false) => {
    setLoading(true);
    setError(null);
    try {
      const json = await monitoringController.fetchView(targetView, targetRange, query, { bypassCache });
      setData(json);
      setLastFetchedAt(new Date().toISOString());
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") return;
      setError(e instanceof Error ? e.message : "Failed to load");
    } finally {
      setLoading(false);
      setBudgetStats(monitoringController.getStats());
    }
  }, []);

  useEffect(() => {
    if (view !== "forensics" && view !== "explorer") {
      void fetchView(view, range);
    }
  }, [view, range, fetchView]);

  useEffect(() => {
    if (refreshSec <= 0) return;
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      if (view !== "forensics" && view !== "explorer") {
        void fetchView(view, range, undefined, true);
      }
    }, refreshSec * 1000);
    return () => clearInterval(timer);
  }, [refreshSec, view, range, fetchView]);

  const handleFlush = async () => {
    await fetch("/api/su/monitoring", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "flush_telemetry" }),
    });
    void fetchView(view, range, searchId);
  };

  const inspectRequest = (reqId: string) => {
    setSearchId(reqId);
    setView("forensics");
  };

  const metrics = (data?.metrics ?? {}) as Record<string, unknown>;
  const ts = (data?.timeSeries ?? {}) as { series?: Array<Record<string, unknown>>; statusDist?: Record<string, number> };
  const series = ts.series ?? [];
  const statusItems = Object.entries(ts.statusDist ?? {}).map(([code, count]) => ({
    label: `HTTP ${code}`,
    value: count,
    color: code.startsWith("2") ? "#10b981" : code.startsWith("4") ? "#f59e0b" : "#ef4444",
  }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
            Backend Observability & Infrastructure Command Center
          </h2>
          <p className="text-xs text-slate-500">
            Real instrumented telemetry • Zero simulated metrics •{" "}
            {lastFetchedAt ? `Last collected ${new Date(lastFetchedAt).toLocaleTimeString()}` : "Initializing..."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={range}
            onChange={(e) => setRange(e.target.value as TimeRange)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          >
            <option value="live">Live (5m)</option>
            <option value="1m">1m</option>
            <option value="5m">5m</option>
            <option value="15m">15m</option>
            <option value="30m">30m</option>
            <option value="1h">1h</option>
            <option value="6h">6h</option>
            <option value="24h">24h</option>
            <option value="7d">7d</option>
            <option value="30d">30d</option>
          </select>

          <select
            value={refreshSec}
            onChange={(e) => setRefreshSec(Number(e.target.value))}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          >
            <option value={60}>Auto: 60s (Default)</option>
            <option value={30}>Auto: 30s</option>
            <option value={15}>Auto: 15s</option>
            <option value={0}>Manual Refresh</option>
          </select>

          <button
            onClick={handleFlush}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Flush & Refresh
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400">
        <span><strong>Request Budget:</strong> {budgetStats.totalRequests} API calls</span>
        <span><strong>Cache Hits:</strong> {budgetStats.cacheHits}</span>
        <span><strong>Duplicates Prevented:</strong> {budgetStats.duplicatesPrevented}</span>
        <span><strong>Failed:</strong> {budgetStats.failedRequests}</span>
        <span><strong>Active Pollers:</strong> {refreshSec > 0 ? 1 : 0}</span>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {TABS.map((item) => (
          <button
            key={item.id}
            onClick={() => setView(item.id)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition ${
              view === item.id
                ? "bg-indigo-600 text-white"
                : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:bg-slate-50"
            }`}
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </div>

      {(view === "forensics" || view === "explorer") && (
        <div className="flex gap-2">
          <input
            type="text"
            value={searchId}
            onChange={(e) => setSearchId(e.target.value)}
            placeholder={
              view === "forensics"
                ? "Enter request_id (req_...) or trace_id (trc_...)"
                : "Search across requests, incidents, and platform audits..."
            }
            className="flex-1 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
          <button
            onClick={() => fetchView(view, range, searchId)}
            className="px-4 py-2 text-sm font-medium rounded-lg bg-slate-900 text-white dark:bg-indigo-600"
          >
            Investigate
          </button>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      {view === "overview" && data && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <MetricCard label="Incoming Requests" value={String(metrics.totalIncomingRequests ?? 0)} sub={`RPS: ${metrics.requestsPerSecond ?? 0} | RPM: ${metrics.requestsPerMinute ?? 0}`} />
            <MetricCard label="Success / Failed" value={`${metrics.successfulRequests ?? 0} / ${metrics.failedRequests ?? 0}`} sub={`Error rate: ${metrics.errorRatePercent ?? 0}%`} />
            <MetricCard label="Latency P50 / P95 / P99" value={`${metrics.p50LatencyMs ?? "—"} / ${metrics.p95LatencyMs ?? "—"} / ${metrics.p99LatencyMs ?? "—"} ms`} sub={`Avg: ${metrics.avgResponseTimeMs ?? "—"} ms`} />
            <MetricCard
              label="DB Ops (R / W / D)"
              value={`${(metrics.dbOperations as Record<string, number>)?.reads ?? 0} / ${(metrics.dbOperations as Record<string, number>)?.writes ?? 0} / ${(metrics.dbOperations as Record<string, number>)?.deletes ?? 0}`}
              sub={`DB Errors: ${(metrics.dbOperations as Record<string, number>)?.errors ?? 0}`}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <TimeSeriesChart
              title="Incoming vs Successful vs Failed Requests"
              subtitle="Real SQLite mon_request_traces observations"
              data={series}
              series={[
                { key: "total", label: "Total", color: "#6366f1" },
                { key: "success", label: "Success", color: "#10b981" },
                { key: "failed", label: "Failed", color: "#ef4444" },
              ]}
            />
            <TimeSeriesChart
              title="Response Latency (P50 / P95 / P99)"
              subtitle="Calculated from raw request durations"
              data={series}
              unit=" ms"
              series={[
                { key: "p50", label: "P50", color: "#10b981" },
                { key: "p95", label: "P95", color: "#f59e0b" },
                { key: "p99", label: "P99", color: "#ef4444" },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <TimeSeriesChart
              title="Database Operations Over Time"
              subtitle="SQLite Reads, Writes, Deletes"
              data={series}
              series={[
                { key: "dbReads", label: "Reads", color: "#3b82f6" },
                { key: "dbWrites", label: "Writes", color: "#8b5cf6" },
                { key: "dbDeletes", label: "Deletes", color: "#ef4444" },
              ]}
            />
            <StatusBarChart title="HTTP Status Code Distribution" items={statusItems} />
          </div>
        </div>
      )}

      {view === "traffic" && data && (
        <div className="space-y-4">
          <TimeSeriesChart
            title="Requests Per Second (RPS) & Unique Users"
            data={series}
            series={[
              { key: "rps", label: "RPS", color: "#6366f1" },
              { key: "uniqueUsers", label: "Unique Users", color: "#10b981" },
            ]}
          />
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-800 text-slate-500">
                <tr>
                  <th className="p-2.5">Time</th>
                  <th className="p-2.5">Method</th>
                  <th className="p-2.5">Endpoint</th>
                  <th className="p-2.5">Status</th>
                  <th className="p-2.5">Duration</th>
                  <th className="p-2.5">DB (R/W)</th>
                  <th className="p-2.5">Request ID</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {((data.rows as Array<Record<string, unknown>>) ?? []).map((r) => (
                  <tr
                    key={String(r.id)}
                    onClick={() => inspectRequest(String(r.request_id))}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                  >
                    <td className="p-2.5 font-mono">{new Date(String(r.timestamp)).toLocaleTimeString()}</td>
                    <td className="p-2.5 font-semibold">{String(r.method)}</td>
                    <td className="p-2.5 font-mono">{String(r.endpoint)}</td>
                    <td className="p-2.5">{String(r.status_code)}</td>
                    <td className="p-2.5">{String(r.duration_ms)} ms</td>
                    <td className="p-2.5">{String(r.db_reads)} / {String(r.db_writes)}</td>
                    <td className="p-2.5 font-mono text-indigo-600">{String(r.request_id)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {view === "forensics" && data && Boolean(data.trace) && (
        <div className="space-y-4 bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
          <RequestWaterfall
            totalMs={Number((data.trace as Record<string, unknown>).duration_ms ?? 0)}
            dbMs={Number((data.trace as Record<string, unknown>).db_duration_ms ?? 0)}
          />
          <pre className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap overflow-x-auto">
            {JSON.stringify(data, null, 2)}
          </pre>
        </div>
      )}

      {view === "quotas" && data && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {(((data.intelligence as Record<string, unknown>)?.resources as Array<Record<string, unknown>>) ?? []).map((r) => {
              const risk = String(r.risk || "UNKNOWN");
              const riskColor =
                risk === "CRITICAL" ? "bg-red-100 text-red-700" :
                risk === "HIGH" ? "bg-orange-100 text-orange-700" :
                risk === "MEDIUM" ? "bg-amber-100 text-amber-700" :
                risk === "NORMAL" || risk === "LOW" ? "bg-emerald-100 text-emerald-700" :
                "bg-slate-100 text-slate-600";
              return (
                <div key={String(r.key)} className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex justify-between items-start gap-2">
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-white">{String(r.name)}</div>
                      <div className="text-[11px] text-slate-400">Source: {String(r.source)}</div>
                    </div>
                    <div className="flex gap-1">
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono">{String(r.accuracy)}</span>
                      <span className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${riskColor}`}>{risk}</span>
                    </div>
                  </div>
                  <div className="text-lg font-bold text-slate-900 dark:text-white">
                    {r.today !== null ? `${r.today} ${r.unit}` : "Usage not instrumented"}
                    {r.quotaLimit !== null ? ` / ${r.quotaLimit} ${r.unit}` : ""}
                  </div>
                  <div className="text-xs text-slate-500 space-y-0.5">
                    <div>
                      Today vs Yesterday:{" "}
                      {r.yesterdaySameWindow !== null
                        ? `${r.yesterdaySameWindow} ${r.unit} (${r.pctChange !== null ? `${Number(r.pctChange) >= 0 ? "+" : ""}${r.pctChange}%` : "N/A"})`
                        : "N/A"}
                    </div>
                    <div>Forecast: {String(r.forecastExhaustion)} ({String(r.forecastConfidence)})</div>
                  </div>
                  {r.percentUsed !== null && (
                    <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div className="h-full bg-indigo-600" style={{ width: `${Math.min(100, Number(r.percentUsed))}%` }} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold mb-2">Top Resource-Consuming Endpoints (24h)</h3>
              <div className="space-y-1.5 text-xs">
                {(((data.sources as Record<string, unknown>)?.topEndpoints as Array<Record<string, unknown>>) ?? []).map((ep, idx) => (
                  <div key={idx} className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                    <span className="font-mono truncate max-w-[60%]">{String(ep.method)} {String(ep.endpoint)}</span>
                    <div className="flex items-center gap-2">
                      <span>{String(ep.requests)} reqs | {String(ep.db_ops)} DB</span>
                      {Boolean(ep.sample_request_id) && (
                        <button
                          onClick={() => inspectRequest(String(ep.sample_request_id))}
                          className="text-indigo-600 hover:underline font-medium"
                        >
                          Investigate
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold mb-2">Resource Optimization Advisor</h3>
              {((((data.optimization as Record<string, unknown>)?.recommendations as Array<Record<string, unknown>>) ?? []).length === 0) ? (
                <p className="text-xs text-slate-400">No high-overhead optimization anomalies detected in the last 24h.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {(((data.optimization as Record<string, unknown>)?.recommendations as Array<Record<string, unknown>>) ?? []).map((rec, idx) => (
                    <div key={idx} className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900">
                      <div className="font-semibold text-amber-900 dark:text-amber-200">{String(rec.problem)} — {String(rec.endpoint)}</div>
                      <div className="text-amber-800 dark:text-amber-300 mt-0.5">{String(rec.evidence)}</div>
                      <div className="text-slate-600 dark:text-slate-400 mt-1">Fix: {String(rec.recommendedFix)}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {view === "devices" && data && (
        <div className="space-y-4">
          <StatusBarChart
            title="Requests by Device Category"
            items={((data.byCategory as Array<Record<string, unknown>>) ?? []).map((c) => ({
              label: String(c.category),
              value: Number(c.requests ?? 0),
              color: c.category === "mobile" ? "#10b981" : c.category === "tablet" ? "#f59e0b" : "#6366f1",
            }))}
          />
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-800 text-slate-500">
                <tr>
                  <th className="p-2.5">Device ID</th>
                  <th className="p-2.5">Category</th>
                  <th className="p-2.5">OS / Browser</th>
                  <th className="p-2.5">User / Business</th>
                  <th className="p-2.5">Requests</th>
                  <th className="p-2.5">Errors</th>
                  <th className="p-2.5">DB (R/W)</th>
                  <th className="p-2.5">Last Seen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {((data.devices as Array<Record<string, unknown>>) ?? []).map((d) => (
                  <tr key={String(d.device_id)} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="p-2.5 font-mono">{String(d.device_id)}</td>
                    <td className="p-2.5 capitalize">{String(d.device_category)}</td>
                    <td className="p-2.5">{String(d.os_name)} / {String(d.browser_name)}</td>
                    <td className="p-2.5 font-mono">{String(d.last_user_id || "—")} / {String(d.last_business_id || "—")}</td>
                    <td className="p-2.5 font-semibold">{String(d.request_count ?? 0)}</td>
                    <td className="p-2.5 text-red-600">{String(d.error_count ?? 0)}</td>
                    <td className="p-2.5">{String(d.db_reads ?? 0)} / {String(d.db_writes ?? 0)}</td>
                    <td className="p-2.5">{new Date(String(d.last_seen_at)).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {view === "sessions" && data && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 dark:bg-slate-800 text-slate-500">
              <tr>
                <th className="p-2.5">Session ID</th>
                <th className="p-2.5">User</th>
                <th className="p-2.5">Business</th>
                <th className="p-2.5">Device</th>
                <th className="p-2.5">Requests</th>
                <th className="p-2.5">Expires</th>
                <th className="p-2.5">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {((data.sessions as Array<Record<string, unknown>>) ?? []).map((s) => (
                <tr key={String(s.session_id)} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <td className="p-2.5 font-mono">{String(s.session_id).slice(0, 16)}...</td>
                  <td className="p-2.5">{String(s.user_email || s.user_id)}</td>
                  <td className="p-2.5 font-mono">{String(s.active_business_id || "—")}</td>
                  <td className="p-2.5 font-mono">{String(s.device_id || "—")}</td>
                  <td className="p-2.5">{String(s.request_count ?? 0)}</td>
                  <td className="p-2.5">{new Date(String(s.expires_at)).toLocaleString()}</td>
                  <td className="p-2.5">
                    <button
                      onClick={async () => {
                        await fetch("/api/su/monitoring", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ action: "revoke_session", sessionId: s.session_id }),
                        });
                        void fetchView("sessions", range, undefined, true);
                      }}
                      className="px-2 py-1 rounded bg-red-50 text-red-700 hover:bg-red-100 font-medium"
                    >
                      Revoke
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {view !== "overview" && view !== "traffic" && view !== "forensics" && view !== "quotas" && view !== "devices" && view !== "sessions" && data && (
        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
          <pre className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
            {JSON.stringify(data, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
}

function MetricCard({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className="text-xl font-bold text-slate-900 dark:text-white mt-1">{value}</div>
      <div className="text-xs text-slate-400 mt-1">{sub}</div>
    </div>
  );
}
