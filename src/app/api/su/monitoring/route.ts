import { NextRequest, NextResponse } from "next/server";
import { getSuperAdminSession } from "@/lib/su-service";
import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { flushTelemetryNow } from "@/lib/telemetry/collector";
import {
  getMonitoringOverview,
  getOverviewTimeSeries,
  getLiveTraffic,
  getApiAnalytics,
  getRequestForensics,
  getPerformanceAnalytics,
  getDatabaseForensics,
  getQuotaAndUsage,
  getCostIntelligence,
  getFeatureAnalytics,
  getTenantAnalytics,
  getSecurityIncidents,
  updateSecurityIncidentStatus,
  getErrorIntelligence,
  getInfrastructureMetrics,
  getJobsAndWebhooks,
  getAlertsAndRules,
  searchUnifiedAuditExplorer,
  getMonitoringHealth,
  type TimeRangeKey,
} from "@/lib/telemetry/queries";
import {
  getResourceIntelligence,
  getConsumptionSourceInvestigation,
  getOptimizationRecommendations,
  upsertResourceBudget,
  type ResourceBudgetConfig,
} from "@/lib/telemetry/resource-intelligence";
import {
  getDeviceRegistry,
  getSessionExplorer,
  revokeSessionServerSide,
} from "@/lib/telemetry/device-intelligence";

async function _GET(req: NextRequest) {
  const su = await getSuperAdminSession();
  if (!su) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sp = req.nextUrl.searchParams;
  const view = sp.get("view") || "overview";
  const range = (sp.get("range") || "1h") as TimeRangeKey;
  const customStart = sp.get("start") || undefined;
  const customEnd = sp.get("end") || undefined;

  switch (view) {
    case "overview":
      return NextResponse.json({
        ...getMonitoringOverview(range, customStart, customEnd),
        timeSeries: getOverviewTimeSeries(range, customStart, customEnd),
      });
    case "traffic":
      return NextResponse.json({
        ...getLiveTraffic(Number(sp.get("limit") || 100), {
          endpoint: sp.get("endpoint") || undefined,
          method: sp.get("method") || undefined,
          status: sp.get("status") ? Number(sp.get("status")) : undefined,
          businessId: sp.get("businessId") || undefined,
          userId: sp.get("userId") || undefined,
        }),
        timeSeries: getOverviewTimeSeries(range, customStart, customEnd),
      });
    case "api":
      return NextResponse.json(getApiAnalytics(range, customStart, customEnd));
    case "forensics": {
      const id = sp.get("id") || "";
      if (!id) return NextResponse.json({ error: "Missing request_id or trace_id" }, { status: 400 });
      const data = getRequestForensics(id);
      if (!data) return NextResponse.json({ error: "Trace not found" }, { status: 404 });
      return NextResponse.json(data);
    }
    case "performance":
      return NextResponse.json({
        ...getPerformanceAnalytics(range, customStart, customEnd),
        timeSeries: getOverviewTimeSeries(range, customStart, customEnd),
      });
    case "database":
      return NextResponse.json({
        ...getDatabaseForensics(range),
        timeSeries: getOverviewTimeSeries(range, customStart, customEnd),
      });
    case "quotas":
      return NextResponse.json({
        ...getQuotaAndUsage(range),
        intelligence: getResourceIntelligence(),
        sources: getConsumptionSourceInvestigation(15),
        optimization: getOptimizationRecommendations(),
      });
    case "costs":
      return NextResponse.json(getCostIntelligence());
    case "features":
      return NextResponse.json(getFeatureAnalytics(range));
    case "tenants":
      return NextResponse.json(getTenantAnalytics(range));
    case "security":
      return NextResponse.json(getSecurityIncidents(Number(sp.get("limit") || 100)));
    case "errors":
      return NextResponse.json(getErrorIntelligence(range));
    case "infrastructure":
      return NextResponse.json(getInfrastructureMetrics());
    case "jobs":
      return NextResponse.json(getJobsAndWebhooks(Number(sp.get("limit") || 100)));
    case "alerts":
      return NextResponse.json(getAlertsAndRules());
    case "explorer":
      return NextResponse.json(searchUnifiedAuditExplorer(sp.get("q") || "", Number(sp.get("limit") || 100)));
    case "health":
      return NextResponse.json(getMonitoringHealth());
    case "devices":
      return NextResponse.json(getDeviceRegistry(range));
    case "sessions":
      return NextResponse.json(getSessionExplorer(Number(sp.get("limit") || 100)));
    default:
      return NextResponse.json({ error: "Unknown monitoring view" }, { status: 400 });
  }
}

async function _POST(req: NextRequest) {
  const su = await getSuperAdminSession();
  if (!su) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await req.json()) as {
    action?: string;
    id?: string;
    status?: string;
    resolutionNotes?: string;
    assignedTo?: string;
  };

  if (body.action === "flush_telemetry") {
    await flushTelemetryNow();
    return NextResponse.json({ ok: true });
  }

  if (body.action === "update_incident" && body.id && body.status) {
    updateSecurityIncidentStatus(body.id, body.status, body.resolutionNotes, body.assignedTo ?? su.email);
    return NextResponse.json({ ok: true });
  }

  if (body.action === "save_budget" && (body as { budget?: ResourceBudgetConfig }).budget) {
    upsertResourceBudget((body as { budget: ResourceBudgetConfig }).budget);
    return NextResponse.json({ ok: true });
  }

  if (body.action === "revoke_session" && (body as { sessionId?: string }).sessionId) {
    const revoked = revokeSessionServerSide((body as { sessionId: string }).sessionId);
    return NextResponse.json({ ok: true, revoked });
  }

  return NextResponse.json({ error: "Invalid action" }, { status: 400 });
}

export const GET = withTelemetry(_GET);
export const POST = withTelemetry(_POST);
