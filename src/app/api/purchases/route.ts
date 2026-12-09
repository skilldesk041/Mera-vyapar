import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { assertPermission, getSessionContext } from "@/lib/auth";
import type { DateRangePreset } from "@/lib/dashboard-service";
import { getDb, withFirestoreFlush } from "@/lib/db";
import {
  createPurchase,
  getPurchaseBills,
  getPurchaseSummary,
  type CreatePurchaseInput,
  type PurchaseTab,
} from "@/lib/purchase-service";
import { searchSaleProducts } from "@/lib/sales-service";

async function _GET(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "purchase:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const tab = (searchParams.get("tab") as PurchaseTab) ?? "all";
  const q = searchParams.get("q") ?? "";
  const range = (searchParams.get("range") as DateRangePreset) ?? "thisMonth";
  const startDate = searchParams.get("startDate") ?? undefined;
  const endDate = searchParams.get("endDate") ?? undefined;
  const page = Number(searchParams.get("page") ?? 1);
  const pageSize = Number(searchParams.get("pageSize") ?? 10);

  const bizId = ctx.activeBusiness.id;
  const db = getDb();

  const summary = getPurchaseSummary(bizId, range, startDate, endDate);
  const bills = getPurchaseBills(bizId, {
    tab,
    q,
    preset: range,
    startDate,
    endDate,
    page,
    pageSize,
  });

  const { products, categories } = searchSaleProducts(bizId, "", "all");
  const suppliers = (
    db
      .prepare(
        "SELECT id, name, phone, gstin, address, state, balance FROM suppliers WHERE business_id = ? ORDER BY name ASC"
      )
      .all(bizId) as Array<{
      id: string;
      name: string;
      phone: string | null;
      gstin: string | null;
      address: string | null;
      state: string | null;
      balance: number;
    }>
  ).map((s) => ({ ...s }));

  return NextResponse.json({
    summary,
    ...bills,
    products,
    categories,
    suppliers,
  });
}

async function _POST(req: Request) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "purchase:create")) {
    return NextResponse.json({ error: "Permission denied." }, { status: 403 });
  }

  try {
    const body = (await req.json()) as CreatePurchaseInput & {
      productId?: string;
      itemName?: string;
      supplierName?: string;
      supplierPhone?: string;
      quantity?: number;
      unitCost?: number;
      salePrice?: number;
      gstRate?: number;
    };

    const db = getDb();
    const bizId = ctx.activeBusiness.id;
    let normalized: CreatePurchaseInput = body;

    if (!Array.isArray(body.items)) {
      let resolvedSupplierId = body.supplierId;
      if (!resolvedSupplierId) {
        const supName = (body.supplierName || "Direct Supplier").trim();
        const existingSup = db
          .prepare("SELECT id FROM suppliers WHERE business_id = ? AND LOWER(name) = LOWER(?) LIMIT 1")
          .get(bizId, supName) as { id: string } | undefined;
        if (existingSup) {
          resolvedSupplierId = existingSup.id;
        } else {
          resolvedSupplierId = `sup_${crypto.randomUUID()}`;
          db.prepare(
            `INSERT INTO suppliers (id, business_id, name, phone, status, balance)
             VALUES (?, ?, ?, ?, 'active', 0)`
          ).run(resolvedSupplierId, bizId, supName, body.supplierPhone || null);
        }
      }

      let resolvedProductId = body.productId || undefined;
      let resolvedItemName = (body.itemName || "Purchased Item").trim();
      const unitCost = Number(body.unitCost ?? 0);
      const gstRate = Number(body.gstRate ?? 0);

      if (!resolvedProductId && body.itemName) {
        resolvedProductId = `prd_${crypto.randomUUID()}`;
        const salePrice = Number(body.salePrice || unitCost);
        db.prepare(
          `INSERT INTO products (id, business_id, name, sale_price, cost_price, stock_qty, gst_rate, is_active)
           VALUES (?, ?, ?, ?, ?, 0, ?, 1)`
        ).run(resolvedProductId, bizId, resolvedItemName, salePrice, unitCost, gstRate);
      } else if (resolvedProductId) {
        const prod = db
          .prepare("SELECT name FROM products WHERE id = ? AND business_id = ?")
          .get(resolvedProductId, bizId) as { name: string } | undefined;
        if (prod) resolvedItemName = prod.name;
      }

      normalized = {
        ...body,
        supplierId: resolvedSupplierId,
        items: [
          {
            productId: resolvedProductId,
            name: resolvedItemName,
            quantity: Number(body.quantity ?? 1),
            unitRate: unitCost,
            gstRate,
          },
        ],
        amountPaid: Number(body.amountPaid ?? 0),
        paymentMethod: body.paymentMethod ?? "cash",
      };
    }

    const result = createPurchase(
      bizId,
      ctx.user.id,
      ctx.user.name,
      normalized
    );

    return NextResponse.json({ ok: true, ...result }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create purchase." },
      { status: 400 }
    );
  }
  });
}

export const GET = withTelemetry(_GET);
export const POST = withTelemetry(_POST);
