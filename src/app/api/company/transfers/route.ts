import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { withFirestoreFlush } from "@/lib/db";
import { NextRequest, NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import {
  approveAndDispatchTransfer,
  createStockTransfer,
  listStockTransfers,
  receiveStockTransfer,
} from "@/lib/company-service";

async function _GET() {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "company:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const transfers = listStockTransfers(ctx.activeBusiness.id);
  return NextResponse.json({ transfers });
}

async function _POST(req: NextRequest) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "company:manage_transfers")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = (await req.json()) as {
      sourceType?: "warehouse" | "shop";
      sourceId?: string;
      destinationType?: "warehouse" | "shop";
      destinationId?: string;
      transferDate?: string;
      notes?: string;
      items?: Array<{ productId: string; quantity: number }>;
    };

    const transfer = createStockTransfer(
      ctx.activeBusiness.id,
      ctx.user.id,
      ctx.user.name,
      ctx.activeBusiness.role,
      {
        sourceType: body.sourceType === "shop" ? "shop" : "warehouse",
        sourceId: String(body.sourceId || ""),
        destinationType: body.destinationType === "warehouse" ? "warehouse" : "shop",
        destinationId: String(body.destinationId || ""),
        transferDate: body.transferDate ? String(body.transferDate) : undefined,
        notes: body.notes ? String(body.notes) : undefined,
        items: Array.isArray(body.items) ? body.items : [],
      }
    );

    return NextResponse.json({ success: true, transfer }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create stock transfer." },
      { status: 400 }
    );
  }
  });
}

async function _PATCH(req: NextRequest) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "company:approve_transfers")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = (await req.json()) as {
      action?: "dispatch" | "receive";
      transferId?: string;
      receipts?: Array<{
        transferItemId: string;
        acceptedQty: number;
        damagedQty?: number;
        rejectedQty?: number;
      }>;
    };

    const transferId = String(body.transferId || "");
    if (!transferId) {
      return NextResponse.json({ error: "transferId is required." }, { status: 400 });
    }

    if (body.action === "dispatch") {
      const result = approveAndDispatchTransfer(
        ctx.activeBusiness.id,
        ctx.user.id,
        ctx.user.name,
        ctx.activeBusiness.role,
        transferId
      );
      return NextResponse.json({ success: true, result });
    }

    if (body.action === "receive") {
      const result = receiveStockTransfer(
        ctx.activeBusiness.id,
        ctx.user.id,
        ctx.user.name,
        ctx.activeBusiness.role,
        transferId,
        Array.isArray(body.receipts) ? body.receipts : []
      );
      return NextResponse.json({ success: true, result });
    }

    return NextResponse.json({ error: "Unsupported transfer action." }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update stock transfer." },
      { status: 400 }
    );
  }
  });
}

export const GET = withTelemetry(_GET);
export const POST = withTelemetry(_POST);
export const PATCH = withTelemetry(_PATCH);
