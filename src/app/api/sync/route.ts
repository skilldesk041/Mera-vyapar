import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import {
  getAccountsDashboard,
  listAccountGroups,
  listCostCentres,
  listExpenses,
  listLedgers,
} from "@/lib/accounting-service";
import { getAuditLogs, getAuditSummary, getStaffActivitySummary } from "@/lib/audit-service";
import { getDb } from "@/lib/db";
import { listAllTransactions } from "@/lib/transactions-service";

async function _GET() {
  try {
    const ctx = await getSessionContext();
    if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const bizId = ctx.activeBusiness.id;
  const db = getDb();

  const canDashboard = assertPermission(ctx, "dashboard:view");
  const canSales = assertPermission(ctx, "sales:view");
  const canPurchase = assertPermission(ctx, "purchase:view");
  const canInventory = assertPermission(ctx, "inventory:view");
  const canViewCost = assertPermission(ctx, "inventory:view_cost");
  const canCustomers = assertPermission(ctx, "customers:view");
  const canSuppliers = assertPermission(ctx, "suppliers:view");

  const transactions = canDashboard
    ? listAllTransactions(bizId, { limit: 200 }).filter((t) => {
        if (t.category === "sale" && !canSales) return false;
        if (t.category === "purchase" && !canPurchase) return false;
        if (t.category === "expense" && !assertPermission(ctx, "accounts:view")) return false;
        return true;
      })
    : [];

  const sales = canSales
    ? db
        .prepare(
          `SELECT id, invoice_no, customer_id, customer_name, invoice_date,
                  subtotal, tax_amount, discount_amount, total_amount, paid_amount, balance_due,
                  COALESCE(payment_status, 'unpaid') as payment_method, payment_status, status, created_at
           FROM sales_invoices
           WHERE business_id = ? AND status != 'cancelled'
           ORDER BY invoice_date DESC, created_at DESC LIMIT 200`
        )
        .all(bizId)
    : [];

  const purchases = canPurchase
    ? db
        .prepare(
          `SELECT id, bill_no, supplier_id, supplier_name, bill_date,
                  subtotal, tax_amount, discount_amount, total_amount, paid_amount, balance_due,
                  payment_status, status, created_at
           FROM purchase_invoices
           WHERE business_id = ? AND status != 'cancelled'
           ORDER BY bill_date DESC, created_at DESC LIMIT 200`
        )
        .all(bizId)
    : [];

  const products = canInventory
    ? db
        .prepare(
          `SELECT id, name, sku, category, sale_price,
                  ${canViewCost ? "cost_price" : "0 as cost_price"},
                  stock_qty,
                  COALESCE(gst_rate, 0) as gst_rate, COALESCE(unit, 'pcs') as unit,
                  COALESCE(is_active, 1) as is_active
           FROM products
           WHERE business_id = ? AND COALESCE(is_active, 1) = 1
           ORDER BY name ASC`
        )
        .all(bizId)
    : [];

  const customers = canCustomers
    ? db
        .prepare(
          `SELECT id, customer_code, name, phone, email, customer_type, business_name,
                  gstin, category, state, balance, credit_limit, status, created_at
           FROM customers
           WHERE business_id = ?
           ORDER BY created_at DESC`
        )
        .all(bizId)
    : [];

  const suppliers = canSuppliers
    ? db
        .prepare(
          `SELECT id, name, phone, email, gstin, address, state, balance, status, created_at
           FROM suppliers
           WHERE business_id = ?
           ORDER BY created_at DESC`
        )
        .all(bizId)
    : [];

  const accounts = assertPermission(ctx, "accounts:view")
    ? {
        dashboard: getAccountsDashboard(bizId),
        groups: listAccountGroups(bizId),
        ledgers: listLedgers(bizId),
        expenses: listExpenses(bizId),
        costCentres: listCostCentres(bizId),
      }
    : null;

  const audit = assertPermission(ctx, "audit:view")
    ? {
        summary: getAuditSummary(bizId),
        logs: getAuditLogs(bizId, { pageSize: 40 }).items,
        staffSummary: assertPermission(ctx, "audit:view_staff")
          ? getStaffActivitySummary(bizId)
          : [],
      }
    : null;

  return NextResponse.json(
    {
      businessId: bizId,
      syncedAt: new Date().toISOString(),
      transactions,
      sales,
      purchases,
      products,
      customers,
      suppliers,
      accounts,
      audit,
    },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    }
  );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to sync workspace data.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export const GET = withTelemetry(_GET);
