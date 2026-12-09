import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { withFirestoreFlush } from "@/lib/db";
import { NextRequest, NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import {
  syncAndListItcRecords,
  updateItcClassification,
} from "@/lib/gst-service";

async function _GET(request: NextRequest) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "gst:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const fy = request.nextUrl.searchParams.get("fy") || "2026-27";
  const period = request.nextUrl.searchParams.get("period") || "full_year";
  return NextResponse.json({
    items: syncAndListItcRecords(ctx.activeBusiness.id, fy, period),
  });
}

async function _PATCH(request: NextRequest) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "gst:manage_itc")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = (await request.json()) as {
      itcId: string;
      eligibility: "eligible" | "ineligible" | "pending_review" | "reversed";
      reversalAmount?: number;
      reason: string;
      fy?: string;
      period?: string;
    };
    updateItcClassification(
      ctx.activeBusiness.id,
      ctx.user.id,
      ctx.user.name,
      ctx.activeBusiness.role,
      body.itcId,
      body
    );
    return NextResponse.json({
      items: syncAndListItcRecords(
        ctx.activeBusiness.id,
        body.fy || "2026-27",
        body.period || "full_year"
      ),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update ITC record" },
      { status: 400 }
    );
  }
  });
}

export const GET = withTelemetry(_GET);
export const PATCH = withTelemetry(_PATCH);
