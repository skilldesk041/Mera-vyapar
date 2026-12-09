import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import { getDb, withFirestoreFlush } from "@/lib/db";

async function _PATCH(req: Request) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "inventory:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = (await req.json()) as { id?: string; markAll?: boolean };
  const db = getDb();

  if (body.markAll) {
    db.prepare("UPDATE stock_alerts SET is_read = 1 WHERE business_id = ?").run(
      ctx.activeBusiness.id
    );
  } else if (body.id) {
    db.prepare(
      "UPDATE stock_alerts SET is_read = 1 WHERE id = ? AND business_id = ?"
    ).run(body.id, ctx.activeBusiness.id);
  }

  return NextResponse.json({ ok: true });
  });
}

export const PATCH = withTelemetry(_PATCH);
