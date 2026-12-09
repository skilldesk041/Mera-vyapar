import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { withFirestoreFlush } from "@/lib/db";
import { NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import { activateFreeTrial } from "@/lib/billing-service";

async function _POST() {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "settings:manage_billing")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const subscription = activateFreeTrial(
      ctx.activeBusiness.id,
      ctx.user.id,
      ctx.user.name
    );
    return NextResponse.json({ success: true, subscription });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Unable to activate free trial.",
      },
      { status: 400 }
    );
  }
  });
}

export const POST = withTelemetry(_POST);
