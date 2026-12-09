import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextResponse } from "next/server";
import { getSessionContext, setSessionCookie } from "@/lib/auth";
import { recordAuditEvent } from "@/lib/audit-service";
import { getDb, syncDbToFirestore } from "@/lib/db";

async function _POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await req.json()) as { businessId?: string };
  const targetId = body.businessId?.trim();
  if (!targetId) {
    return NextResponse.json({ error: "businessId is required" }, { status: 400 });
  }

  const targetBusiness = ctx.businesses.find((b) => b.id === targetId);
  if (!targetBusiness) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const db = getDb();
  db.prepare("UPDATE sessions SET active_business_id = ? WHERE id = ?").run(
    targetId,
    ctx.sessionId
  );

  // Re-sign the session cookie with the new active business and role
  await setSessionCookie(ctx.sessionId);

  recordAuditEvent(db, {
    businessId: targetId,
    userId: ctx.user.id,
    userName: ctx.user.name,
    userRole: targetBusiness.role,
    module: "security",
    actionType: "Workspace Switched",
    entityType: "session",
    entityId: ctx.sessionId,
    description: `${ctx.user.name} switched active workspace to ${targetBusiness.name}`,
  });

  await syncDbToFirestore();
  return NextResponse.json({ ok: true, activeBusinessId: targetId });
}

export const POST = withTelemetry(_POST);
