import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { withFirestoreFlush } from "@/lib/db";
import { NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import {
  approvePurchaseOrder,
  createPurchaseOrder,
  receivePurchaseOrderItems,
} from "@/lib/supplier-service";

async function _POST(req: Request) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await req.json()) as {
    action?: "create" | "approve" | "receive";
    poId?: string;
    supplierId?: string;
    expectedDate?: string;
    terms?: string;
    notes?: string;
    items?: Array<{
      productId?: string;
      name: string;
      unit?: string;
      quantity: number;
      unitRate: number;
      gstRate?: number;
    }>;
    itemsToReceive?: Array<{ poItemId: string; receiveQty: number }>;
  };

  try {
    if (body.action === "approve") {
      if (!assertPermission(ctx, "purchase_orders:approve")) {
        return NextResponse.json({ error: "Permission denied." }, { status: 403 });
      }
      if (!body.poId) return NextResponse.json({ error: "poId required." }, { status: 400 });
      return NextResponse.json(
        approvePurchaseOrder(ctx.activeBusiness.id, ctx.user.id, body.poId)
      );
    }

    if (body.action === "receive") {
      if (!assertPermission(ctx, "purchase:create")) {
        return NextResponse.json({ error: "Permission denied." }, { status: 403 });
      }
      if (!body.poId || !body.itemsToReceive) {
        return NextResponse.json({ error: "poId and itemsToReceive required." }, { status: 400 });
      }
      return NextResponse.json(
        receivePurchaseOrderItems(
          ctx.activeBusiness.id,
          ctx.user.id,
          ctx.user.name,
          body.poId,
          body.itemsToReceive
        )
      );
    }

    if (!assertPermission(ctx, "purchase:create")) {
      return NextResponse.json({ error: "Permission denied." }, { status: 403 });
    }
    const created = createPurchaseOrder(ctx.activeBusiness.id, ctx.user.id, {
      supplierId: body.supplierId ?? "",
      expectedDate: body.expectedDate,
      terms: body.terms,
      notes: body.notes,
      items: body.items ?? [],
    });
    return NextResponse.json({ ok: true, ...created }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "PO operation failed." },
      { status: 400 }
    );
  }
  });
}

export const POST = withTelemetry(_POST);
