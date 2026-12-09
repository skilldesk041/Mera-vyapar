import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextRequest, NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import { withFirestoreFlush } from "@/lib/db";
import {
  addPaymentFollowUp,
  getCustomerFollowUpDetail,
  getPaymentFollowUpsDashboard,
  updateFollowUpReminder,
  type FollowUpFilter,
  type FollowUpStatus,
  type FollowUpType,
} from "@/lib/follow-ups-service";

async function _GET(req: NextRequest) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "customers:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const sp = req.nextUrl.searchParams;
  const customerId = sp.get("customerId");
  if (customerId) {
    const detail = getCustomerFollowUpDetail(ctx.activeBusiness.id, customerId);
    if (!detail) return NextResponse.json({ error: "Customer not found" }, { status: 404 });
    return NextResponse.json({ detail });
  }

  const data = getPaymentFollowUpsDashboard(ctx.activeBusiness.id, {
    filter: (sp.get("filter") || "all") as FollowUpFilter,
    search: sp.get("search") || "",
    customDate: sp.get("customDate") || undefined,
    startDate: sp.get("startDate") || undefined,
    endDate: sp.get("endDate") || undefined,
    sortBy: (sp.get("sortBy") || "due_date") as "due_date" | "outstanding" | "last_follow_up",
  });

  return NextResponse.json({ data, businessName: ctx.activeBusiness.name });
}

async function _POST(req: NextRequest) {
  return withFirestoreFlush(async () => {
    const ctx = await getSessionContext();
    if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!assertPermission(ctx, "customers:view")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    try {
      const body = (await req.json()) as Record<string, unknown>;
      const action = String(body.action || "add");

      if (action === "add") {
        const record = addPaymentFollowUp(ctx.activeBusiness.id, ctx.user.id, ctx.user.name, {
          customerId: String(body.customerId || ""),
          invoiceId: body.invoiceId ? String(body.invoiceId) : null,
          followUpType: (body.followUpType || "call") as FollowUpType,
          message: String(body.message || ""),
          followUpDate: body.followUpDate ? String(body.followUpDate) : undefined,
          nextFollowUpDate: body.nextFollowUpDate ? String(body.nextFollowUpDate) : null,
          status: (body.status || "pending") as FollowUpStatus,
          whatsappStatus: body.whatsappStatus
            ? (String(body.whatsappStatus) as "prepared" | "opened_by_user" | "sent_confirmed")
            : null,
          idempotencyKey: body.idempotencyKey ? String(body.idempotencyKey) : undefined,
        });
        return NextResponse.json({ record });
      }

      if (action === "complete" || action === "reschedule") {
        const record = updateFollowUpReminder(
          ctx.activeBusiness.id,
          ctx.user.id,
          ctx.user.name,
          String(body.followUpId || ""),
          action,
          body.nextFollowUpDate ? String(body.nextFollowUpDate) : undefined
        );
        return NextResponse.json({ record });
      }

      return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Follow-up action failed" },
        { status: 400 }
      );
    }
  });
}

export const GET = withTelemetry(_GET);
export const POST = withTelemetry(_POST);
