import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextRequest, NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import type { DateRangePreset } from "@/lib/dashboard-service";
import {
  getReportData,
  getReportsOverview,
  type ReportKey,
} from "@/lib/reports-service";
import {
  listSavedCustomReports,
  REPORT_LIBRARY,
  runUniversalLibraryReport,
} from "@/lib/reports-library";

const VALID_REPORT_KEYS = new Set<ReportKey>([
  "sales_summary",
  "purchase_summary",
  "profit_loss",
  "inventory_valuation",
  "customer_summary",
  "supplier_summary",
  "payment_summary",
  "expense_summary",
  "gst_summary",
]);

async function _GET(request: NextRequest) {
  const ctx = await getSessionContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!assertPermission(ctx, "reports:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const sp = request.nextUrl.searchParams;
  const mode = sp.get("mode");
  const preset = (sp.get("preset") ?? "thisMonth") as DateRangePreset;
  const customStart = sp.get("start") ?? undefined;
  const customEnd = sp.get("end") ?? undefined;
  const page = Math.max(1, Number(sp.get("page") ?? 1) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(sp.get("pageSize") ?? 15) || 15));

  if (mode === "library") {
    const libKey = sp.get("key") ?? "sales_summary_invoice";
    const meta = REPORT_LIBRARY.find((r) => r.key === libKey);
    if (meta?.financialOnly && !assertPermission(ctx, "reports:financial")) {
      return NextResponse.json({ error: "Financial report permission required" }, { status: 403 });
    }
    const universalReport = runUniversalLibraryReport(
      ctx.activeBusiness.id,
      libKey,
      preset,
      customStart,
      customEnd,
      page,
      pageSize
    );
    return NextResponse.json({
      universalReport,
      library: REPORT_LIBRARY,
      savedReports: listSavedCustomReports(ctx.activeBusiness.id),
    });
  }

  const keyParam = (sp.get("type") ?? "sales_summary") as ReportKey;
  const reportKey: ReportKey = VALID_REPORT_KEYS.has(keyParam)
    ? keyParam
    : "sales_summary";

  if (reportKey === "profit_loss" && !assertPermission(ctx, "reports:financial")) {
    return NextResponse.json(
      { error: "Financial report permission required" },
      { status: 403 }
    );
  }

  const overview = getReportsOverview(
    ctx.activeBusiness.id,
    preset,
    customStart,
    customEnd
  );
  const report = getReportData(
    ctx.activeBusiness.id,
    reportKey,
    preset,
    customStart,
    customEnd,
    page,
    pageSize
  );

  // Strip sensitive profit figures if user lacks reports:financial
  const canViewFinancial = assertPermission(ctx, "reports:financial");
  const safeOverview = canViewFinancial
    ? overview
    : {
        ...overview,
        grossProfit: 0,
        netProfit: 0,
        profitChangePct: null,
        profitProvisional: false,
      };

  return NextResponse.json({
    overview: safeOverview,
    report,
    canViewFinancial,
  });
}

export const GET = withTelemetry(_GET);
