import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit-service";
import { clearSessionCookie, getSessionContext } from "@/lib/auth";
import { getDb } from "@/lib/db";

async function _POST() {
  const ctx = await getSessionContext();
  if (ctx) {
    recordAuditEvent(getDb(), {
      businessId: ctx.activeBusiness.id,
      userId: ctx.user.id,
      userName: ctx.user.name,
      userRole: ctx.activeBusiness.role,
      module: "security",
      actionType: "Logout",
      entityType: "user",
      entityId: ctx.user.id,
      description: `${ctx.user.name} signed out`,
    });
  }
  await clearSessionCookie();
  return NextResponse.json({ ok: true, redirectTo: "/login" });
}

export const POST = withTelemetry(_POST);
