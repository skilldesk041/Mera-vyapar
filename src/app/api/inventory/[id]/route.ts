import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { withFirestoreFlush } from "@/lib/db";
import { NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import {
  archiveOrDeleteProduct,
  getProductById,
  updateProduct,
  type CreateProductInput,
} from "@/lib/inventory-service";

async function _GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "inventory:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await context.params;
  const includeCost = assertPermission(ctx, "inventory:view_cost");
  const detail = getProductById(ctx.activeBusiness.id, id, includeCost);

  if (!detail) {
    return NextResponse.json({ error: "Product not found." }, { status: 404 });
  }

  if (!assertPermission(ctx, "inventory:view_stock_history")) {
    detail.movements = [];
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
  if (
    !assertPermission(ctx, "inventory:update") &&
    !assertPermission(ctx, "inventory:manage")
  ) {
    return NextResponse.json({ error: "Permission denied." }, { status: 403 });
  }

  try {
    const { id } = await context.params;
    const body = (await req.json()) as Partial<CreateProductInput>;
    const updated = updateProduct(ctx.activeBusiness.id, id, body);
    return NextResponse.json({ ok: true, product: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update product." },
      { status: 400 }
    );
  }
  });
}

async function _DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (
    !assertPermission(ctx, "inventory:delete") &&
    !assertPermission(ctx, "inventory:manage")
  ) {
    return NextResponse.json({ error: "Permission denied." }, { status: 403 });
  }

  try {
    const { id } = await context.params;
    const res = archiveOrDeleteProduct(
      ctx.activeBusiness.id,
      ctx.user.id,
      ctx.user.name,
      id
    );
    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete product." },
      { status: 400 }
    );
  }
  });
}

export const GET = withTelemetry(_GET);
export const PATCH = withTelemetry(_PATCH);
export const DELETE = withTelemetry(_DELETE);
