import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { withFirestoreFlush } from "@/lib/db";
import { NextRequest, NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import {
  completeRazorpayPayment,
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
    const body = (await req.json()) as {
      planId?: PaidPlanId;
      razorpay_order_id?: string;
      razorpay_payment_id?: string;
      razorpay_signature?: string;
    };

    if (
      (body.planId !== "starter_499" && body.planId !== "pro_999") ||
      !body.razorpay_order_id ||
      !body.razorpay_payment_id ||
      !body.razorpay_signature
    ) {
      return NextResponse.json(
        { error: "Incomplete Razorpay payment verification payload." },
        { status: 400 }
      );
    }

    const subscription = await completeRazorpayPayment(
      ctx.activeBusiness.id,
      ctx.user.id,
      ctx.user.name,
      {
        planId: body.planId,
        razorpay_order_id: body.razorpay_order_id,
        razorpay_payment_id: body.razorpay_payment_id,
        razorpay_signature: body.razorpay_signature,
      }
    );

    return NextResponse.json({ success: true, subscription });
  } catch (err) {
    if (err instanceof RazorpayConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Razorpay signature verification failed.",
      },
      { status: 400 }
    );
  }
  });
}

export const POST = withTelemetry(_POST);
