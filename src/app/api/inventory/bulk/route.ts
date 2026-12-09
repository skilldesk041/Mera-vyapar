import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import { getDb, withFirestoreFlush } from "@/lib/db";
import { archiveOrDeleteProduct } from "@/lib/inventory-service";

async function _POST(req: Request) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await req.json()) as {
    action?: "delete" | "category" | "activate" | "deactivate";
    productIds?: string[];
    category?: string;
  };

  const ids = Array.isArray(body.productIds) ? body.productIds : [];
  if (ids.length === 0 || !body.action) {
    return NextResponse.json(
      { error: "action and productIds are required." },
      { status: 400 }
    );
  }

  if (
    body.action === "delete" &&
    !assertPermission(ctx, "inventory:delete") &&
    !assertPermission(ctx, "inventory:manage")
  ) {
    return NextResponse.json({ error: "Permission denied." }, { status: 403 });
  }

  if (
    body.action !== "delete" &&
    !assertPermission(ctx, "inventory:update") &&
    !assertPermission(ctx, "inventory:manage")
  ) {
    return NextResponse.json({ error: "Permission denied." }, { status: 403 });
  }

  const db = getDb();
  const succeeded: string[] = [];
  const failed: Array<{ id: string; error: string }> = [];

  for (const id of ids) {
    try {
      if (body.action === "delete") {
        archiveOrDeleteProduct(
          ctx.activeBusiness.id,
          ctx.user.id,
          ctx.user.name,
          id
        );
      } else if (body.action === "category") {
        const cat = body.category?.trim();
        if (!cat) throw new Error("Category is required.");
        db.prepare(
          "UPDATE products SET category = ?, updated_at = datetime('now') WHERE id = ? AND business_id = ?"
        ).run(cat, id, ctx.activeBusiness.id);
      } else if (body.action === "activate" || body.action === "deactivate") {
        const nextStatus = body.action === "activate" ? "active" : "inactive";
        db.prepare(
          "UPDATE products SET status = ?, updated_at = datetime('now') WHERE id = ? AND business_id = ?"
        ).run(nextStatus, id, ctx.activeBusiness.id);
      }
      succeeded.push(id);
    } catch (err) {
      failed.push({
        id,
        error: err instanceof Error ? err.message : "Operation failed",
      });
    }
  }

  return NextResponse.json({
    ok: failed.length === 0,
    succeededCount: succeeded.length,
    failedCount: failed.length,
    failed,
  });
  });
}

export const POST = withTelemetry(_POST);
