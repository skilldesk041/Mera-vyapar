import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import { getDb, withFirestoreFlush } from "@/lib/db";
import type { LiveSyncPayload } from "@/lib/live-calc";

async function _POST(req: Request) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "settings:manage_backup")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = (await req.json()) as Partial<LiveSyncPayload>;
    const bizId = ctx.activeBusiness.id;
    if (body.businessId && body.businessId !== bizId) {
      return NextResponse.json(
        { error: "Cross-tenant restore payload rejected." },
        { status: 403 }
      );
    }
    const db = getDb();

    const restoredCounts = {
      products: 0,
      customers: 0,
      suppliers: 0,
      sales: 0,
      purchases: 0,
    };

    db.exec("BEGIN");
    try {
      const insertProduct = db.prepare(
        `INSERT OR IGNORE INTO products
         (id, business_id, name, sku, category, unit, sale_price, cost_price, gst_rate, stock_qty, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      );
      for (const p of body.products ?? []) {
        const res = insertProduct.run(
          p.id,
          bizId,
          p.name,
          p.sku || `SKU-${String(p.id).slice(0, 6)}`,
          p.category || "General",
          p.unit || "pcs",
          Number(p.sale_price || 0),
          Number(p.cost_price || 0),
          Number(p.gst_rate || 0),
          Number(p.stock_qty || 0)
        );
        if (res.changes > 0) restoredCounts.products++;
      }

      const insertCustomer = db.prepare(
        `INSERT OR IGNORE INTO customers
         (id, business_id, customer_code, name, phone, email, customer_type, business_name, gstin, category, state, balance, credit_limit, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const c of body.customers ?? []) {
        const res = insertCustomer.run(
          c.id,
          bizId,
          c.customer_code ?? null,
          c.name,
          c.phone ?? null,
          c.email ?? null,
          c.customer_type || "retail",
          c.business_name ?? null,
          c.gstin ?? null,
          c.category || "General",
          c.state ?? null,
          Number(c.balance || 0),
          Number(c.credit_limit || 0),
          c.status || "active"
        );
        if (res.changes > 0) restoredCounts.customers++;
      }

      const insertSupplier = db.prepare(
        `INSERT OR IGNORE INTO suppliers
         (id, business_id, name, phone, email, gstin, address, state, balance, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const s of body.suppliers ?? []) {
        const res = insertSupplier.run(
          s.id,
          bizId,
          s.name,
          s.phone ?? null,
          s.email ?? null,
          s.gstin ?? null,
          s.address ?? null,
          s.state ?? null,
          Number(s.balance || 0),
          s.status || "active"
        );
        if (res.changes > 0) restoredCounts.suppliers++;
      }

      const insertSale = db.prepare(
        `INSERT OR IGNORE INTO sales_invoices
         (id, business_id, invoice_no, customer_id, customer_name, invoice_date, subtotal, tax_amount, discount_amount, total_amount, paid_amount, balance_due, payment_method, payment_status, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const s of body.sales ?? []) {
        const res = insertSale.run(
          s.id,
          bizId,
          s.invoice_no,
          s.customer_id ?? null,
          s.customer_name || "Walk-in Customer",
          s.invoice_date,
          Number(s.subtotal || 0),
          Number(s.tax_amount || 0),
          Number(s.discount_amount || 0),
          Number(s.total_amount || 0),
          Number(s.paid_amount || 0),
          Number(s.balance_due || 0),
          s.payment_method || "cash",
          s.payment_status || "paid",
          s.status || "confirmed"
        );
        if (res.changes > 0) restoredCounts.sales++;
      }

      const insertPurchase = db.prepare(
        `INSERT OR IGNORE INTO purchase_invoices
         (id, business_id, bill_no, supplier_id, supplier_name, bill_date, subtotal, tax_amount, discount_amount, total_amount, paid_amount, balance_due, payment_status, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const p of body.purchases ?? []) {
        const res = insertPurchase.run(
          p.id,
          bizId,
          p.bill_no,
          p.supplier_id ?? null,
          p.supplier_name || "Direct Supplier",
          p.bill_date,
          Number(p.subtotal || 0),
          Number(p.tax_amount || 0),
          Number(p.discount_amount || 0),
          Number(p.total_amount || 0),
          Number(p.paid_amount || 0),
          Number(p.balance_due || 0),
          p.payment_status || "unpaid",
          p.status || "confirmed"
        );
        if (res.changes > 0) restoredCounts.purchases++;
      }

      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }

    return NextResponse.json({ ok: true, restored: restoredCounts });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to restore snapshot." },
      { status: 500 }
    );
  }
  });
}

export const POST = withTelemetry(_POST);
