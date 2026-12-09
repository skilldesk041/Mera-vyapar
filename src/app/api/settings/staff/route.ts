import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { withFirestoreFlush } from "@/lib/db";
import { NextRequest, NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import {
  inviteOrUpdateStaff,
  listStaffMembers,
  toggleStaffStatus,
} from "@/lib/settings-service";

async function _GET() {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "settings:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  return NextResponse.json({ items: listStaffMembers(ctx.activeBusiness.id) });
}

async function _POST(request: NextRequest) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "settings:manage_staff")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = await request.json();
    const items = inviteOrUpdateStaff(
      ctx.activeBusiness.id,
      ctx.user.id,
      ctx.user.name,
      ctx.activeBusiness.role,
      body
    );
    return NextResponse.json({ items });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save staff member" },
      { status: 400 }
    );
  }
  });
}

async function _PATCH(request: NextRequest) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "settings:manage_staff")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = (await request.json()) as { memberId: string; isActive: boolean };
    const items = toggleStaffStatus(
      ctx.activeBusiness.id,
      ctx.user.id,
      ctx.user.name,
      ctx.activeBusiness.role,
      body.memberId,
      Boolean(body.isActive)
    );
    return NextResponse.json({ items });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update staff status" },
      { status: 400 }
    );
  }
  });
}

export const GET = withTelemetry(_GET);
export const POST = withTelemetry(_POST);
export const PATCH = withTelemetry(_PATCH);
