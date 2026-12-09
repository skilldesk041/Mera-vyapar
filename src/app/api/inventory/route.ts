import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { withFirestoreFlush } from "@/lib/db";
import { NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import type { DateRangePreset } from "@/lib/dashboard-service";
import {
  createProduct,
  getInventorySummary,
  getProducts,
  getStockAlerts,
  getTopSellingInventoryProducts,
  type CreateProductInput,
  type ProductQueryFilters,
  type StockStatus,
} from "@/lib/inventory-service";

async function _GET(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "inventory:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const statusParam = searchParams.get("status") ?? "all";
  const status: "all" | StockStatus =
    statusParam === "in_stock" ||
    statusParam === "low_stock" ||
    statusParam === "out_of_stock"
      ? statusParam
      : "all";

  const filters: ProductQueryFilters = {
    q: searchParams.get("q") ?? undefined,
    status,
    category: searchParams.get("category") ?? "all",
    brand: searchParams.get("brand") ?? "all",
    productType: searchParams.get("productType") ?? "all",
    sortBy: (searchParams.get("sortBy") as ProductQueryFilters["sortBy"]) ?? "created_at",
    sortDir: searchParams.get("sortDir") === "asc" ? "asc" : "desc",
    page: Number(searchParams.get("page") ?? 1),
    pageSize: Number(searchParams.get("pageSize") ?? 10),
  };

  const preset = (searchParams.get("range") as DateRangePreset) ?? "thisMonth";
  const customStart = searchParams.get("startDate") ?? undefined;
  const customEnd = searchParams.get("endDate") ?? undefined;

  const includeCost = assertPermission(ctx, "inventory:view_cost");
  const bizId = ctx.activeBusiness.id;

  const summary = getInventorySummary(bizId, includeCost);
  const productPage = getProducts(bizId, filters);
  if (!includeCost) {
    productPage.items = productPage.items.map((p) => ({ ...p, cost_price: 0 }));
  }

  const alerts = getStockAlerts(bizId, 8);
  const topSelling = getTopSellingInventoryProducts(
    bizId,
    preset,
    customStart,
    customEnd,
    5
  );

  return NextResponse.json({
    summary,
    ...productPage,
    alerts,
    topSelling,
  });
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

  try {
    const body = (await req.json()) as CreateProductInput;
    const created = createProduct(
      ctx.activeBusiness.id,
      ctx.user.id,
      ctx.user.name,
      body
    );
    return NextResponse.json({ ok: true, product: created }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create product." },
      { status: 400 }
    );
  }
  });
}

export const GET = withTelemetry(_GET);
export const POST = withTelemetry(_POST);
