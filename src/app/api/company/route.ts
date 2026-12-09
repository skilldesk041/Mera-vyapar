import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { withFirestoreFlush } from "@/lib/db";
import { NextRequest, NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import {
  adjustWarehouseStock,
  createWarehouse,
  getCentralInventory,
  getCompanyOverview,
  listWarehouses,
} from "@/lib/company-service";

async function _GET(req: NextRequest) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "company:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const mode = req.nextUrl.searchParams.get("mode") || "overview";
  const businessId = ctx.activeBusiness.id;

  if (mode === "warehouses") {
    return NextResponse.json({ warehouses: listWarehouses(businessId) });
  }
  if (mode === "inventory") {
    return NextResponse.json({ inventory: getCentralInventory(businessId) });
  }

  const overview = getCompanyOverview(businessId);
  return NextResponse.json({
    overview,
    warehouses: listWarehouses(businessId),
    inventory: getCentralInventory(businessId),
  });
}

async function _POST(req: NextRequest) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "company:manage_warehouse")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = (await req.json()) as {
      action?: string;
      name?: string;
      code?: string;
      address?: string;
      city?: string;
      state?: string;
      warehouseId?: string;
      productId?: string;
      quantityChange?: number;
      reason?: string;
    };

    if (body.action === "create_warehouse") {
      const warehouse = createWarehouse(
        ctx.activeBusiness.id,
        ctx.user.id,
        ctx.user.name,
        ctx.activeBusiness.role,
        {
          name: String(body.name || ""),
          code: body.code ? String(body.code) : undefined,
          address: body.address ? String(body.address) : undefined,
          city: body.city ? String(body.city) : undefined,
          state: body.state ? String(body.state) : undefined,
        }
      );
      return NextResponse.json({ success: true, warehouse }, { status: 201 });
    }

    const result = adjustWarehouseStock(
      ctx.activeBusiness.id,
      ctx.user.id,
      ctx.user.name,
      ctx.activeBusiness.role,
      {
        warehouseId: String(body.warehouseId || ""),
        productId: String(body.productId || ""),
        quantityChange: Number(body.quantityChange || 0),
        reason: body.reason ? String(body.reason) : undefined,
      }
    );

    return NextResponse.json({ success: true, result });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update warehouse stock." },
      { status: 400 }
    );
  }
  });
}

export const GET = withTelemetry(_GET);
export const POST = withTelemetry(_POST);
