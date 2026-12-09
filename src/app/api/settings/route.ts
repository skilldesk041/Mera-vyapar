import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { withFirestoreFlush } from "@/lib/db";
import { NextRequest, NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import {
  getBusinessPreferences,
  getBusinessProfile,
  getNotificationProviderStatus,
  getSubscriptionAndUsage,
  getUserPreferences,
  updateBusinessPreferences,
  updateBusinessProfile,
  updateUserPreferences,
} from "@/lib/settings-service";

async function _GET() {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "settings:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  return NextResponse.json({
    profile: getBusinessProfile(ctx.activeBusiness.id),
    preferences: getBusinessPreferences(ctx.activeBusiness.id, false),
    userPreferences: getUserPreferences(ctx.user.id),
    notificationsStatus: getNotificationProviderStatus(),
    subscription: getSubscriptionAndUsage(ctx.activeBusiness.id),
  });
}

async function _PATCH(request: NextRequest) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = (await request.json()) as {
      scope: "profile" | "preferences" | "user_preferences";
      data: Record<string, unknown>;
    };

    if (body.scope === "user_preferences") {
      const userPreferences = updateUserPreferences(ctx.user.id, body.data || {});
      return NextResponse.json({ userPreferences });
    }

    if (!assertPermission(ctx, "settings:manage")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    if (body.scope === "profile") {
      const profile = updateBusinessProfile(
        ctx.activeBusiness.id,
        ctx.user.id,
        ctx.user.name,
        ctx.activeBusiness.role,
        body.data || {}
      );
      return NextResponse.json({ profile });
    }

    if (body.scope === "preferences") {
      const preferences = updateBusinessPreferences(
        ctx.activeBusiness.id,
        ctx.user.id,
        ctx.user.name,
        ctx.activeBusiness.role,
        body.data || {}
      );
      return NextResponse.json({ preferences });
    }

    return NextResponse.json({ error: "Invalid settings scope" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save settings" },
      { status: 400 }
    );
  }
  });
}

export const GET = withTelemetry(_GET);
export const PATCH = withTelemetry(_PATCH);
