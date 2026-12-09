import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import { getDb, withFirestoreFlush } from "@/lib/db";

async function _GET() {
  const ctx = await getSessionContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = getDb();
  const items = db
    .prepare(
      `SELECT id, title, message, category, is_read, created_at
       FROM notifications
       WHERE business_id = ?
       ORDER BY created_at DESC
       LIMIT 20`
    )
    .all(ctx.activeBusiness.id) as Array<{
    id: string;
    title: string;
    message: string;
    category: string;
    is_read: number;
    created_at: string;
  }>;

  const unreadCount = items.filter((n) => n.is_read === 0).length;
  return NextResponse.json({ items, unreadCount });
}

async function _PATCH(req: Request) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await req.json()) as { id?: string; markAll?: boolean };
  const db = getDb();

  if (body.markAll) {
    db.prepare("UPDATE notifications SET is_read = 1 WHERE business_id = ?").run(
      ctx.activeBusiness.id
    );
  } else if (body.id) {
    db.prepare(
      "UPDATE notifications SET is_read = 1 WHERE id = ? AND business_id = ?"
    ).run(body.id, ctx.activeBusiness.id);
  }

  return NextResponse.json({ ok: true });
  });
}

export const GET = withTelemetry(_GET);
export const PATCH = withTelemetry(_PATCH);
