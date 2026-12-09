import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { withFirestoreFlush } from "@/lib/db";
import { NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import {
  getSupplierDetail,
  getSupplierStatement,
  linkSupplierProduct,
  updateSupplier,
  type CreateSupplierInput,
} from "@/lib/supplier-service";

async function _GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "suppliers:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await context.params;
  const { searchParams } = new URL(req.url);
  const startDate = searchParams.get("startDate");
  const endDate = searchParams.get("endDate");

  if (startDate && endDate) {
    const stmt = getSupplierStatement(ctx.activeBusiness.id, id, startDate, endDate);
    if (!stmt) return NextResponse.json({ error: "Supplier not found." }, { status: 404 });
    return NextResponse.json({ statement: stmt });
  }

  const includeBank = assertPermission(ctx, "suppliers:view_bank");
  const detail = getSupplierDetail(ctx.activeBusiness.id, id, includeBank);
  if (!detail) {
    return NextResponse.json({ error: "Supplier not found." }, { status: 404 });
  }
  return NextResponse.json(detail);
}

async function _PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "suppliers:manage")) {
    return NextResponse.json({ error: "Permission denied." }, { status: 403 });
  }

  try {
    const { id } = await context.params;
    const body = (await req.json()) as Partial<CreateSupplierInput>;
    updateSupplier(ctx.activeBusiness.id, id, body);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update supplier." },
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
  if (!assertPermission(ctx, "suppliers:manage")) {
    return NextResponse.json({ error: "Permission denied." }, { status: 403 });
  }

  try {
    const { id } = await context.params;
    const body = (await req.json()) as {
      productId?: string;
      supplierSku?: string;
      lastPurchaseRate?: number;
      minOrderQty?: number;
      isPreferred?: boolean;
    };
    if (!body.productId) {
      return NextResponse.json({ error: "productId is required." }, { status: 400 });
    }
    const res = linkSupplierProduct(ctx.activeBusiness.id, id, {
      productId: body.productId,
      supplierSku: body.supplierSku,
      lastPurchaseRate: body.lastPurchaseRate,
      minOrderQty: body.minOrderQty,
      isPreferred: body.isPreferred,
    });
    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to link product." },
      { status: 400 }
    );
  }
  });
}

export const GET = withTelemetry(_GET);
export const PATCH = withTelemetry(_PATCH);
export const POST = withTelemetry(_POST);
