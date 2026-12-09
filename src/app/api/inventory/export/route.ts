import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import { getProducts, type StockStatus } from "@/lib/inventory-service";

function escapeCsv(val: string | number | null | undefined): string {
  const s = val === null || val === undefined ? "" : String(val);
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

async function _GET(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (
    !assertPermission(ctx, "inventory:export") &&
    !assertPermission(ctx, "inventory:manage")
  ) {
    return NextResponse.json({ error: "Permission denied." }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const selectedIdsParam = searchParams.get("ids");
  const selectedIds = selectedIdsParam
    ? new Set(selectedIdsParam.split(",").filter(Boolean))
    : null;

  const statusParam = searchParams.get("status") ?? "all";
  const status: "all" | StockStatus =
    statusParam === "in_stock" ||
    statusParam === "low_stock" ||
    statusParam === "out_of_stock"
      ? statusParam
      : "all";

  const includeCost = assertPermission(ctx, "inventory:view_cost");
  const { items } = getProducts(ctx.activeBusiness.id, {
    q: searchParams.get("q") ?? undefined,
    status,
    category: searchParams.get("category") ?? "all",
    brand: searchParams.get("brand") ?? "all",
    page: 1,
    pageSize: 5000,
  });

  const filtered = selectedIds
    ? items.filter((p) => selectedIds.has(p.id))
    : items;

  const headers = [
    "Product Name",
    "SKU",
    "Barcode",
    "Category",
    "Brand",
    "Unit",
    "Stock Quantity",
    ...(includeCost ? ["Purchase Price"] : []),
    "Selling Price",
    "Tax Rate (%)",
    "Status",
  ];

  const csvRows = [
    headers.join(","),
    ...filtered.map((p) =>
      [
        escapeCsv(p.name),
        escapeCsv(p.sku),
        escapeCsv(p.barcode),
        escapeCsv(p.category),
        escapeCsv(p.brand),
        escapeCsv(p.unit),
        escapeCsv(p.stock_qty),
        ...(includeCost ? [escapeCsv(p.cost_price)] : []),
        escapeCsv(p.sale_price),
        escapeCsv(p.gst_rate),
        escapeCsv(p.stock_status),
      ].join(",")
    ),
  ];

  return new NextResponse(csvRows.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="mera-vyapar-inventory.csv"`,
    },
  });
}

export const GET = withTelemetry(_GET);
