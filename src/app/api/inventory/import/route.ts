import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import { getDb, withFirestoreFlush } from "@/lib/db";
import {
  createProduct,
  updateProduct,
  type CreateProductInput,
} from "@/lib/inventory-service";

async function _POST(req: Request) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (
    !assertPermission(ctx, "inventory:import") &&
    !assertPermission(ctx, "inventory:manage")
  ) {
    return NextResponse.json({ error: "Permission denied." }, { status: 403 });
  }

  const body = (await req.json()) as {
    rows?: Array<Partial<CreateProductInput>>;
    conflictStrategy?: "skip" | "update";
  };

  const rows = Array.isArray(body.rows) ? body.rows : [];
  const strategy = body.conflictStrategy === "update" ? "update" : "skip";

  if (rows.length === 0) {
    return NextResponse.json(
      { error: "No rows provided for import." },
      { status: 400 }
    );
  }

  const db = getDb();
  let importedRows = 0;
  let updatedRows = 0;
  let skippedRows = 0;
  let validRows = 0;
  const failures: Array<{ row: number; error: string }> = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const rowNum = i + 1;
    const name = r.name?.trim();
    const salePrice = Number(r.salePrice);

    if (!name || !Number.isFinite(salePrice) || salePrice <= 0) {
      failures.push({
        row: rowNum,
        error: "Missing valid product name or selling price (> 0).",
      });
      continue;
    }
    validRows++;

    const sku = r.sku?.trim();
    const existing = sku
      ? (db
          .prepare(
            "SELECT id FROM products WHERE business_id = ? AND sku = ? AND is_active = 1 LIMIT 1"
          )
          .get(ctx.activeBusiness.id, sku) as { id: string } | undefined)
      : undefined;

    if (existing) {
      if (strategy === "skip") {
        skippedRows++;
        continue;
      }
      try {
        updateProduct(ctx.activeBusiness.id, existing.id, {
          name,
          description: r.description,
          category: r.category,
          brand: r.brand,
          unit: r.unit,
          hsnCode: r.hsnCode,
          gstRate: r.gstRate,
          salePrice,
          costPrice: r.costPrice,
          lowStockThreshold: r.lowStockThreshold,
        });
        updatedRows++;
      } catch (err) {
        failures.push({
          row: rowNum,
          error: err instanceof Error ? err.message : "Update failed.",
        });
      }
      continue;
    }

    try {
      createProduct(ctx.activeBusiness.id, ctx.user.id, ctx.user.name, {
        name,
        description: r.description,
        category: r.category,
        brand: r.brand,
        sku,
        barcode: r.barcode,
        unit: r.unit,
        hsnCode: r.hsnCode,
        gstRate: r.gstRate,
        salePrice,
        costPrice: r.costPrice,
        openingStock: r.openingStock,
        lowStockThreshold: r.lowStockThreshold,
      });
      importedRows++;
    } catch (err) {
      failures.push({
        row: rowNum,
        error: err instanceof Error ? err.message : "Import failed.",
      });
    }
  }

  return NextResponse.json({
    totalRows: rows.length,
    validRows,
    invalidRows: rows.length - validRows,
    importedRows,
    updatedRows,
    skippedRows,
    failures,
  });
  });
}

export const POST = withTelemetry(_POST);
