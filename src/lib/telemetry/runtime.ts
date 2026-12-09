import { monitorEventLoopDelay } from "node:perf_hooks";

let loopMonitor: ReturnType<typeof monitorEventLoopDelay> | null = null;
let lastCpuUsage = process.cpuUsage();
let lastCpuTime = performance.now();

export function initRuntimeMonitor(): void {
  if (!loopMonitor) {
    loopMonitor = monitorEventLoopDelay({ resolution: 20 });
    loopMonitor.enable();
  }
}

export function sampleRuntimeMetrics(): {
  cpuPercent: number | null;
  memoryRssMb: number;
  heapUsedMb: number;
  heapTotalMb: number;
  eventLoopLagP95Ms: number | null;
  uptimeSec: number;
} {
  initRuntimeMonitor();
  const now = performance.now();
  const elapsedMs = Math.max(1, now - lastCpuTime);
  const cpuDiff = process.cpuUsage(lastCpuUsage);
  lastCpuUsage = process.cpuUsage();
  lastCpuTime = now;

  const cpuTimeMs = (cpuDiff.user + cpuDiff.system) / 1000;
  const cpuPercent = Number(Math.min(100, (cpuTimeMs / elapsedMs) * 100).toFixed(2));

  const mem = process.memoryUsage();
  const lagNs = loopMonitor ? loopMonitor.percentile(95) : 0;
  const eventLoopLagP95Ms = Number.isFinite(lagNs) ? Number((lagNs / 1e6).toFixed(2)) : null;

  return {
    cpuPercent,
    memoryRssMb: Number((mem.rss / (1024 * 1024)).toFixed(1)),
    heapUsedMb: Number((mem.heapUsed / (1024 * 1024)).toFixed(1)),
    heapTotalMb: Number((mem.heapTotal / (1024 * 1024)).toFixed(1)),
    eventLoopLagP95Ms,
    uptimeSec: Math.round(process.uptime()),
  };
}

export function extractFeatureFromEndpoint(endpoint: string): string {
  const clean = endpoint.replace(/^\/api\//, "");
  const seg = clean.split("/")[0] || "other";
  const map: Record<string, string> = {
    auth: "Authentication",
    dashboard: "Dashboard",
    reports: "Reports",
    search: "Search",
    inventory: "Inventory",
    products: "Inventory",
    sales: "Billing & Sales",
    purchases: "Purchases",
    quotations: "Quotations",
    billing: "Payments & Billing",
    gst: "GST & Compliance",
    accounts: "Accounting",
    customers: "Customers",
    suppliers: "Suppliers",
    dues: "Dues & Follow-ups",
    "follow-ups": "Dues & Follow-ups",
    notifications: "Notifications",
    su: "Super Admin",
    sync: "Sync & Backup",
    settings: "Settings",
    company: "Company & Branches",
    "audit-logs": "Audit Logs",
    verify: "Verification",
  };
  return map[seg] || seg.charAt(0).toUpperCase() + seg.slice(1);
}
