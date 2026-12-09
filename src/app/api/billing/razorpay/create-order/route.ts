import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { withFirestoreFlush } from "@/lib/db";
import { NextRequest, NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import {
  createRazorpayOrder,
  RazorpayConfigError,
  type PaidPlanId,
} from "@/lib/billing-service";

async function _POST(req: NextRequest) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "settings:manage_billing")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = (await req.json()) as { planId?: PaidPlanId };
    const planId = body.planId;
    if (planId !== "starter_499" && planId !== "pro_999") {
      return NextResponse.json(
        { error: "Invalid plan selected. Choose starter_499 or pro_999." },
        { status: 400 }
      );
    }

    const order = await createRazorpayOrder(
      ctx.activeBusiness.id,
      ctx.user.id,
      planId
    );
    return NextResponse.json({ success: true, ...order });
  } catch (err) {
    if (err instanceof RazorpayConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to create Razorpay order.",
      },
      { status: 400 }
    );
  }
  });
}

export const POST = withTelemetry(_POST);
