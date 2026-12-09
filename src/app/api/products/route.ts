import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import { getDb, withFirestoreFlush } from "@/lib/db";

async function _GET() {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "inventory:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const db = getDb();
  const includeCost = assertPermission(ctx, "inventory:view_cost");
  const products = db
    .prepare(
      `SELECT id, name, sku, unit, sale_price, ${includeCost ? "cost_price" : "0 as cost_price"}, gst_rate, stock_qty, is_active, created_at
       FROM products
       WHERE business_id = ? AND is_active = 1
       ORDER BY created_at DESC`
    )
    .all(ctx.activeBusiness.id);

  return NextResponse.json({ products });
}

async function _POST(req: Request) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (
    !assertPermission(ctx, "inventory:create") &&
    !assertPermission(ctx, "inventory:manage")
  ) {
    return NextResponse.json({ error: "Permission denied." }, { status: 403 });
  }

  const body = (await req.json()) as {
    name?: string;
    sku?: string;
    unit?: string;
    salePrice?: number;
    costPrice?: number;
    gstRate?: number;
    stockQty?: number;
  };

  const name = body.name?.trim();
  const sku = body.sku?.trim() || `SKU-${Date.now().toString().slice(-5)}`;
  const unit = body.unit?.trim() || "pcs";
  const salePrice = Number(body.salePrice);
  const costPrice = Number(body.costPrice ?? 0);
  const gstRate = Number(body.gstRate ?? 18);
  const stockQty = Math.max(0, Math.floor(Number(body.stockQty ?? 0)));

  if (!name || !Number.isFinite(salePrice) || salePrice <= 0) {
    return NextResponse.json(
      { error: "Product name and a valid sale price are required." },
      { status: 400 }
    );
  }

  const id = `prd_${crypto.randomUUID()}`;
  const db = getDb();

  db.exec("BEGIN");
  try {
    db.prepare(
      `INSERT INTO products (id, business_id, name, sku, unit, sale_price, cost_price, gst_rate, stock_qty)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, ctx.activeBusiness.id, name, sku, unit, salePrice, costPrice, gstRate, stockQty);

    db.prepare(
      `INSERT INTO activities (id, business_id, type, title, entity_name, amount)
       VALUES (?, ?, 'stock', 'Product Added', ?, ?)`
    ).run(`act_${crypto.randomUUID()}`, ctx.activeBusiness.id, `${name} (${stockQty} ${unit})`, salePrice);

    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return NextResponse.json({ ok: true, id }, { status: 201 });
  });
}

export const GET = withTelemetry(_GET);
export const POST = withTelemetry(_POST);
