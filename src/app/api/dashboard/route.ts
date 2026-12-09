import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import {
  type DashboardKpiKey,
  type DateRangePreset,
  getBusinessCalendarEvents,
  getDashboardSummary,
  getKpiDrilldown,
  getRecentActivities,
  getSalesOverview,
  getTopSellingProducts,
} from "@/lib/dashboard-service";
import { getPaymentFollowUpsDashboard } from "@/lib/follow-ups-service";

const VALID_PRESETS = new Set<DateRangePreset>([
  "today",
  "yesterday",
  "last7days",
  "last30days",
  "thisWeek",
  "thisMonth",
  "lastMonth",
  "thisYear",
  "thisFinancialYear",
  "custom",
]);

function parsePreset(val: string | null, fallback: DateRangePreset): DateRangePreset {
  if (val && VALID_PRESETS.has(val as DateRangePreset)) {
    return val as DateRangePreset;
  }
  return fallback;
}

async function _GET(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!assertPermission(ctx, "dashboard:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const chartRange = parsePreset(searchParams.get("chartRange"), "last7days");
  const summaryRange = parsePreset(searchParams.get("summaryRange"), "thisMonth");
  const customStart = searchParams.get("startDate") ?? undefined;
  const customEnd = searchParams.get("endDate") ?? undefined;

  const now = new Date();
  const calYear = Number(searchParams.get("calYear") ?? now.getFullYear());
  const calMonth = Number(searchParams.get("calMonth") ?? now.getMonth());

  const bizId = ctx.activeBusiness.id;
  const drilldownKpi = searchParams.get("kpi") as DashboardKpiKey | null;
  if (drilldownKpi) {
    try {
      const drilldown = getKpiDrilldown(bizId, drilldownKpi, chartRange, customStart, customEnd);
      if (!drilldown) {
        return NextResponse.json({ error: `Unknown KPI: ${drilldownKpi}` }, { status: 400 });
      }
      return NextResponse.json({ drilldown }, { headers: { "Cache-Control": "no-store" } });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Failed to load KPI breakdown." },
        { status: 500 }
      );
    }
  }

  const topMetrics = getDashboardSummary(bizId, chartRange, customStart, customEnd);
  const salesOverview = getSalesOverview(bizId, chartRange, customStart, customEnd);
  const topProducts = getTopSellingProducts(bizId, chartRange, customStart, customEnd, 5);
  const businessSummary = getDashboardSummary(bizId, summaryRange);
  const recentActivity = getRecentActivities(bizId, 8);
  const calendarEvents = getBusinessCalendarEvents(bizId, calYear, calMonth);
  const duesSnapshot = getPaymentFollowUpsDashboard(bizId).cards;

  const canViewFinancial = assertPermission(ctx, "reports:financial");
  const canViewCost = assertPermission(ctx, "inventory:view_cost");

  const redactSummary = (s: ReturnType<typeof getDashboardSummary>) => ({
    ...s,
    netProfit: canViewFinancial ? s.netProfit : 0,
    profitChangePct: canViewFinancial ? s.profitChangePct : null,
    profitProvisional: canViewFinancial ? s.profitProvisional : false,
    totalCogs: canViewFinancial ? s.totalCogs : 0,
    totalExpenses: canViewFinancial ? s.totalExpenses : 0,
    profitSparkline: canViewFinancial ? s.profitSparkline : [],
    totalStockValue: canViewCost ? s.totalStockValue : 0,
  });

  return NextResponse.json(
    {
      topMetrics: redactSummary(topMetrics),
      salesOverview,
      topProducts,
      businessSummary: redactSummary(businessSummary),
      recentActivity,
      calendarEvents,
      duesSnapshot,
    },
    { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
  );
}

export const GET = withTelemetry(_GET);
