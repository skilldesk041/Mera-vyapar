import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextRequest, NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import {
  getGstOverview,
  getGstReport,
  listTaxTransactions,
  type GstReportKey,
} from "@/lib/gst-service";

async function _GET(request: NextRequest) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "gst:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const sp = request.nextUrl.searchParams;
  const fy = sp.get("fy") || "2026-27";
  const period = sp.get("period") || "full_year";
  const mode = sp.get("mode") || "overview";

  if (mode === "transactions") {
    const typeFilter = (sp.get("type") || "all") as "all" | "sales" | "purchase";
    const items = listTaxTransactions(ctx.activeBusiness.id, fy, period, typeFilter);
    return NextResponse.json({ items });
  }

  if (mode === "report") {
    const key = (sp.get("reportKey") || "gst_sales_register") as GstReportKey;
    const page = Math.max(1, Number(sp.get("page") || 1));
    const pageSize = Math.min(100, Math.max(1, Number(sp.get("pageSize") || 20)));
    const report = getGstReport(ctx.activeBusiness.id, key, fy, period, page, pageSize);
    return NextResponse.json({ report });
  }

  const overview = getGstOverview(ctx.activeBusiness.id, fy, period);
  return NextResponse.json({ overview });
}

export const GET = withTelemetry(_GET);
