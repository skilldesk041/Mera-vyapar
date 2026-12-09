import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextRequest, NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import { withFirestoreFlush } from "@/lib/db";
import {
  createBusinessBackupExport,
  eraseBusinessDataAndResetOnboarding,
  listBackups,
} from "@/lib/settings-service";

async function _GET(request: NextRequest) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "settings:manage_backup")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const download = request.nextUrl.searchParams.get("download");
  if (download === "json") {
    const payload = createBusinessBackupExport(
      ctx.activeBusiness.id,
      ctx.user.id,
      ctx.user.name,
      ctx.activeBusiness.role
    );
    return new NextResponse(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="mera-vyapar-backup-${new Date().toISOString().slice(0, 10)}.json"`,
      },
    });
  }

  return NextResponse.json({ items: listBackups(ctx.activeBusiness.id) });
}

async function _POST(request: NextRequest) {
  return withFirestoreFlush(async () => {
    const ctx = await getSessionContext();
    if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!assertPermission(ctx, "settings:manage_backup")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = (await request.json()) as {
      action?: string;
      confirmText?: string;
    };

    if (body.action === "erase_everything") {
      if (ctx.activeBusiness.role !== "owner" && ctx.activeBusiness.role !== "admin") {
        return NextResponse.json(
          { error: "Only the Business Owner or Admin can erase all business data." },
          { status: 403 }
        );
      }
      if (String(body.confirmText || "").trim().toUpperCase() !== "ERASE EVERYTHING") {
        return NextResponse.json(
          { error: 'Please type "ERASE EVERYTHING" to confirm.' },
          { status: 400 }
        );
      }

      const result = eraseBusinessDataAndResetOnboarding(
        ctx.activeBusiness.id,
        ctx.user.id,
        ctx.user.name,
        ctx.activeBusiness.role
      );
      return NextResponse.json(result);
    }

    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  });
}

export const GET = withTelemetry(_GET);
export const POST = withTelemetry(_POST);
