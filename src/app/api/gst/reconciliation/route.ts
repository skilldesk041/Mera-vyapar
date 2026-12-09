import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { withFirestoreFlush } from "@/lib/db";
import { NextRequest, NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import {
  importAndReconcileGstData,
  listReconciliationRecords,
} from "@/lib/gst-service";

async function _GET(request: NextRequest) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "gst:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const sp = request.nextUrl.searchParams;
  const reconType = sp.get("reconType") || "all";
  const period = sp.get("period") || undefined;
  return NextResponse.json({
    items: listReconciliationRecords(ctx.activeBusiness.id, reconType, period),
  });
}

async function _POST(request: NextRequest) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "gst:manage_itc")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = await request.json();
    const summary = importAndReconcileGstData(
      ctx.activeBusiness.id,
      ctx.user.id,
      ctx.user.name,
      ctx.activeBusiness.role,
      body
    );
    return NextResponse.json({
      summary,
      items: listReconciliationRecords(
        ctx.activeBusiness.id,
        body.reconType,
        body.returnPeriod
      ),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Reconciliation failed" },
      { status: 400 }
    );
  }
  });
}

export const GET = withTelemetry(_GET);
export const POST = withTelemetry(_POST);
