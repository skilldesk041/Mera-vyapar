import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { withFirestoreFlush } from "@/lib/db";
import { NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import {
  createPurchase,
  deleteOrReversePurchase,
  getPurchaseDetails,
  processPurchaseReturn,
  recordPurchasePayment,
  type CreatePurchaseInput,
} from "@/lib/purchase-service";
import type { PaymentMethod } from "@/lib/sales-service";

async function _GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "purchase:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await context.params;
  const details = getPurchaseDetails(ctx.activeBusiness.id, id);
  if (!details) {
    return NextResponse.json({ error: "Purchase bill not found." }, { status: 404 });
  }
  return NextResponse.json(details);
}

async function _PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "purchase:edit")) {
    return NextResponse.json({ error: "Permission denied." }, { status: 403 });
  }

  try {
    const { id } = await context.params;
    const body = (await req.json()) as CreatePurchaseInput;

    // Reverse original purchase effects, then create updated purchase cleanly
    deleteOrReversePurchase(ctx.activeBusiness.id, ctx.user.id, ctx.user.name, id);
    const created = createPurchase(
      ctx.activeBusiness.id,
      ctx.user.id,
      ctx.user.name,
      body
    );

    return NextResponse.json({ ok: true, ...created });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update purchase." },
      { status: 400 }
    );
  }
  });
}

async function _DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "purchase:delete")) {
    return NextResponse.json({ error: "Permission denied." }, { status: 403 });
  }

  try {
    const { id } = await context.params;
    const res = deleteOrReversePurchase(
      ctx.activeBusiness.id,
      ctx.user.id,
      ctx.user.name,
      id
    );
    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete purchase." },
      { status: 400 }
    );
  }
  });
}

async function _POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const body = (await req.json()) as {
    action?: "payment" | "return";
    amount?: number;
    paymentMethod?: PaymentMethod;
    referenceNo?: string;
    accountName?: string;
    itemId?: string;
    quantity?: number;
    reason?: string;
  };

  try {
    if (body.action === "payment") {
      if (!assertPermission(ctx, "purchase:manage_payments")) {
        return NextResponse.json({ error: "Permission denied." }, { status: 403 });
      }
      const res = recordPurchasePayment(
        ctx.activeBusiness.id,
        ctx.user.id,
        ctx.user.name,
        id,
        {
          amount: Number(body.amount ?? 0),
          paymentMethod: body.paymentMethod ?? "cash",
          referenceNo: body.referenceNo,
          accountName: body.accountName,
        }
      );
      return NextResponse.json({ ok: true, ...res });
    }

    if (body.action === "return") {
      if (!assertPermission(ctx, "purchase:return")) {
        return NextResponse.json({ error: "Permission denied." }, { status: 403 });
      }
      if (!body.itemId) {
        return NextResponse.json({ error: "itemId is required." }, { status: 400 });
      }
      const res = processPurchaseReturn(
        ctx.activeBusiness.id,
        ctx.user.id,
        ctx.user.name,
        id,
        {
          itemId: body.itemId,
          quantity: Number(body.quantity ?? 0),
          reason: body.reason,
        }
      );
      return NextResponse.json({ ok: true, ...res });
    }

    return NextResponse.json({ error: "Unsupported action." }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Operation failed." },
      { status: 400 }
    );
  }
  });
}

export const GET = withTelemetry(_GET);
export const PATCH = withTelemetry(_PATCH);
export const DELETE = withTelemetry(_DELETE);
export const POST = withTelemetry(_POST);
