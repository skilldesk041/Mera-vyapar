import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import { getDuesAndDefaulters } from "@/lib/dues-service";

async function _GET() {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "customers:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const data = getDuesAndDefaulters(ctx.activeBusiness.id);
  return NextResponse.json(data, {
    headers: { "Cache-Control": "no-store, no-cache, must-revalidate" },
  });
}

export const GET = withTelemetry(_GET);
