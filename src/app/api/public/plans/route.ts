import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextResponse } from "next/server";
import { hydrateDbFromFirestore } from "@/lib/db";
import { listPublicPlansAndAnnouncements } from "@/lib/su-control-service";

async function _GET() {
  await hydrateDbFromFirestore();
  const data = listPublicPlansAndAnnouncements();
  return NextResponse.json(data, {
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}

export const GET = withTelemetry(_GET);
