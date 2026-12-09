import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextRequest, NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import {
  getAuditLogs,
  getAuditSummary,
  getStaffActivitySummary,
} from "@/lib/audit-service";

async function _GET(request: NextRequest) {
  const ctx = await getSessionContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!assertPermission(ctx, "audit:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const sp = request.nextUrl.searchParams;
  const moduleFilter = sp.get("module") ?? "all";
  const q = sp.get("q") ?? undefined;
  const status = sp.get("status") ?? "all";
  const userId = sp.get("userId") ?? "all";
  const startDate = sp.get("start") ?? undefined;
  const endDate = sp.get("end") ?? undefined;
  const page = Math.max(1, Number(sp.get("page") ?? 1) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(sp.get("pageSize") ?? 15) || 15));

  const summary = getAuditSummary(ctx.activeBusiness.id);
  const logs = getAuditLogs(ctx.activeBusiness.id, {
    module: moduleFilter,
    q,
    status,
    userId,
    startDate,
    endDate,
    page,
    pageSize,
  });

  const canViewStaff = assertPermission(ctx, "audit:view_staff");
  const staffSummary = canViewStaff
    ? getStaffActivitySummary(ctx.activeBusiness.id)
    : [];

  return NextResponse.json({
    summary,
    logs,
    staffSummary,
    canViewStaff,
  });
}

export const GET = withTelemetry(_GET);
