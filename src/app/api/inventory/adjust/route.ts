import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { withFirestoreFlush } from "@/lib/db";
import { NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import { adjustProductStock } from "@/lib/inventory-service";

async function _POST(req: Request) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (
    !assertPermission(ctx, "inventory:adjust_stock") &&
    !assertPermission(ctx, "inventory:manage")
  ) {
    return NextResponse.json({ error: "Permission denied." }, { status: 403 });
  }

  try {
    const body = (await req.json()) as {
      productId?: string;
      adjustmentType?: "increase" | "decrease" | "set_physical";
      quantity?: number;
      reason?: string;
      notes?: string;
    };

    if (!body.productId || !body.adjustmentType) {
      return NextResponse.json(
        { error: "productId and adjustmentType are required." },
        { status: 400 }
      );
    }

    const res = adjustProductStock(
      ctx.activeBusiness.id,
      ctx.user.id,
      ctx.user.name,
      {
        productId: body.productId,
        adjustmentType: body.adjustmentType,
        quantity: Number(body.quantity ?? 0),
        reason: body.reason ?? "Manual stock adjustment",
        notes: body.notes,
      }
    );

    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Stock adjustment failed." },
      { status: 400 }
    );
  }
  });
}

export const POST = withTelemetry(_POST);
