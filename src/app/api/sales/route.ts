import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import type { DateRangePreset } from "@/lib/dashboard-service";
import { getDb, withFirestoreFlush } from "@/lib/db";
import {
  createSalesInvoice,
  getSalesSummary,
  getSalesTransactions,
  searchSaleProducts,
  type CreateSaleInput,
} from "@/lib/sales-service";

async function _GET(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "sales:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q") ?? "";
  const category = searchParams.get("category") ?? "all";
  const range = (searchParams.get("range") as DateRangePreset) ?? "thisMonth";
  const startDate = searchParams.get("startDate") ?? undefined;
  const endDate = searchParams.get("endDate") ?? undefined;

  const bizId = ctx.activeBusiness.id;
  const db = getDb();

  const summary = getSalesSummary(bizId, range, startDate, endDate);
  const transactions = getSalesTransactions(bizId, range, startDate, endDate);
  const { products, categories } = searchSaleProducts(bizId, q, category);

  const customers = (
    db
      .prepare(
        "SELECT id, name, phone, gstin FROM customers WHERE business_id = ? ORDER BY name ASC"
      )
      .all(bizId) as Array<{
      id: string;
      name: string;
      phone: string | null;
      gstin: string | null;
    }>
  ).map((c) => ({ ...c }));

  const bizRow = db
    .prepare(
      `SELECT COALESCE(enabled_payment_methods, '["cash","upi","card","bank_transfer"]') as methods,
              favorite_payment_methods as fav_methods,
              COALESCE(round_off_enabled, 1) as round_off_enabled,
              COALESCE(allow_negative_stock, 0) as allow_negative_stock,
              COALESCE(gst_enabled, 1) as gst_enabled
       FROM businesses WHERE id = ?`
    )
    .get(bizId) as
    | {
        methods: string;
        fav_methods: string | null;
        round_off_enabled: number;
        allow_negative_stock: number;
        gst_enabled: number;
      }
    | undefined;

  let enabledPaymentMethods = ["cash", "upi", "card", "bank_transfer", "credit"];
  try {
    if (bizRow?.methods) enabledPaymentMethods = JSON.parse(bizRow.methods);
    if (!bizRow?.fav_methods && !enabledPaymentMethods.includes("credit")) {
      enabledPaymentMethods.push("credit");
    }
  } catch {
    // keep default
  }

  let favoritePaymentMethods: string[] = enabledPaymentMethods.slice(0, 5);
  try {
    if (bizRow?.fav_methods) favoritePaymentMethods = JSON.parse(bizRow.fav_methods);
  } catch {
    // keep default
  }

  return NextResponse.json({
    summary,
    transactions,
    products,
    categories,
    customers,
    settings: {
      enabledPaymentMethods,
      favoritePaymentMethods,
      roundOffEnabled: Boolean(bizRow?.round_off_enabled ?? 1),
      allowNegativeStock: Boolean(bizRow?.allow_negative_stock ?? 0),
      gstEnabled: Boolean(bizRow?.gst_enabled ?? 1),
    },
  });
}

async function _POST(req: Request) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "sales:create")) {
    return NextResponse.json({ error: "Permission denied." }, { status: 403 });
  }

  try {
    const body = (await req.json()) as CreateSaleInput & {
      productId?: string;
      itemName?: string;
      quantity?: number;
      unitPrice?: number;
      gstRate?: number;
    };

    const db = getDb();
    const bizId = ctx.activeBusiness.id;

    // Support both full POS cart payload and quick-sale single-item payload
    let normalized: CreateSaleInput = body;
    if (!Array.isArray(body.items) && (body.productId || body.itemName)) {
      let itemName = body.itemName || "Product";
      let unitPrice = Number(body.unitPrice ?? 0);
      let gstRate = Number(body.gstRate ?? 0);

      if (body.productId) {
        const prod = db
          .prepare("SELECT name, sale_price, COALESCE(gst_rate, 0) as gst_rate FROM products WHERE id = ? AND business_id = ?")
          .get(body.productId, bizId) as { name: string; sale_price: number; gst_rate: number } | undefined;
        if (prod) {
          itemName = prod.name;
          if (!body.unitPrice) unitPrice = Number(prod.sale_price || 0);
          if (body.gstRate === undefined) gstRate = Number(prod.gst_rate || 0);
        }
      }

      normalized = {
        ...body,
        items: [
          {
            productId: body.productId,
            name: itemName,
            quantity: Number(body.quantity ?? 1),
            unitPrice,
            gstRate,
          },
        ],
      };
    }

    const result = createSalesInvoice(
      bizId,
      ctx.user.id,
      ctx.user.name,
      normalized,
      {
        canDiscount: assertPermission(ctx, "sales:discount"),
        canPriceOverride: assertPermission(ctx, "sales:price_override"),
      }
    );

    return NextResponse.json({ ok: true, ...result }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create invoice." },
      { status: 400 }
    );
  }
  });
}

export const GET = withTelemetry(_GET);
export const POST = withTelemetry(_POST);
