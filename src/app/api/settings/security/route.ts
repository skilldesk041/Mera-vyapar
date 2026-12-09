import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { withFirestoreFlush } from "@/lib/db";
import { NextRequest, NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import {
  changeUserPassword,
  listActiveSessions,
  revokeOtherSessions,
} from "@/lib/settings-service";

async function _GET() {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({
    sessions: listActiveSessions(ctx.user.id, ctx.sessionId),
  });
}

async function _POST(request: NextRequest) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = (await request.json()) as {
      action: "change_password" | "revoke_other_sessions";
      currentPassword?: string;
      newPassword?: string;
    };

    if (body.action === "change_password") {
      changeUserPassword(
        ctx.activeBusiness.id,
        ctx.user.id,
        ctx.user.name,
        ctx.activeBusiness.role,
        body.currentPassword || "",
        body.newPassword || ""
      );
      return NextResponse.json({ ok: true });
    }

    if (body.action === "revoke_other_sessions") {
      if (!assertPermission(ctx, "settings:manage_security") && ctx.user.id === "") {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      const revoked = revokeOtherSessions(
        ctx.activeBusiness.id,
        ctx.user.id,
        ctx.user.name,
        ctx.activeBusiness.role,
        ctx.sessionId
      );
      return NextResponse.json({
        ok: true,
        revoked,
        sessions: listActiveSessions(ctx.user.id, ctx.sessionId),
      });
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Security operation failed" },
      { status: 400 }
    );
  }
  });
}

export const GET = withTelemetry(_GET);
export const POST = withTelemetry(_POST);
