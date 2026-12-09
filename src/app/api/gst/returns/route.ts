import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextRequest, NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import { prepareGstr1, prepareGstr3b } from "@/lib/gst-service";

async function _GET(request: NextRequest) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "gst:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const sp = request.nextUrl.searchParams;
  const fy = sp.get("fy") || "2026-27";
  const period = sp.get("period") || "full_year";
  const download = sp.get("download");

  const gstr1 = prepareGstr1(ctx.activeBusiness.id, fy, period);
  const gstr3b = prepareGstr3b(ctx.activeBusiness.id, fy, period);

  if (download === "gstr1_json") {
    if (!assertPermission(ctx, "gst:export")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return new NextResponse(JSON.stringify(gstr1.gstnJson, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="GSTR1-DRAFT-${fy}-${period}.json"`,
      },
    });
  }

  return NextResponse.json({ gstr1, gstr3b });
}

export const GET = withTelemetry(_GET);
