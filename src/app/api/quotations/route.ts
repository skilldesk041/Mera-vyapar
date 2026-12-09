import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextRequest, NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import { withFirestoreFlush } from "@/lib/db";
import {
  convertQuotationToInvoice,
  createQuotation,
  deleteQuotation,
  duplicateQuotation,
  getQuotationDetails,
  listQuotations,
  updateQuotation,
  updateQuotationStatus,
  type CreateQuotationInput,
  type QuotationStatus,
} from "@/lib/quotation-service";

async function _GET(req: NextRequest) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "sales:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const sp = req.nextUrl.searchParams;
  const id = sp.get("id");
  if (id) {
    const detail = getQuotationDetails(ctx.activeBusiness.id, id);
    if (!detail) return NextResponse.json({ error: "Quotation not found" }, { status: 404 });
    return NextResponse.json({ detail });
  }

  return NextResponse.json({
    items: listQuotations(ctx.activeBusiness.id, {
      status: sp.get("status") || "all",
      search: sp.get("search") || "",
      startDate: sp.get("startDate") || undefined,
      endDate: sp.get("endDate") || undefined,
      customerId: sp.get("customerId") || undefined,
    }),
  });
}

async function _POST(req: NextRequest) {
  return withFirestoreFlush(async () => {
    const ctx = await getSessionContext();
    if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!assertPermission(ctx, "sales:create")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    try {
      const body = (await req.json()) as Record<string, unknown>;
      const action = String(body.action || "create");

      if (action === "create") {
        const created = createQuotation(
          ctx.activeBusiness.id,
          ctx.user.id,
          ctx.user.name,
          body as unknown as CreateQuotationInput
        );
        return NextResponse.json({ detail: created });
      }

      if (action === "update") {
        const updated = updateQuotation(
          ctx.activeBusiness.id,
          ctx.user.id,
          ctx.user.name,
          String(body.quotationId || ""),
          body as unknown as CreateQuotationInput
        );
        return NextResponse.json({ detail: updated });
      }

      if (action === "duplicate") {
        const dup = duplicateQuotation(
          ctx.activeBusiness.id,
          ctx.user.id,
          ctx.user.name,
          String(body.quotationId || "")
        );
        return NextResponse.json({ detail: dup });
      }

      if (action === "delete") {
        deleteQuotation(
          ctx.activeBusiness.id,
          ctx.user.id,
          ctx.user.name,
          String(body.quotationId || "")
        );
        return NextResponse.json({ ok: true });
      }

      if (action === "status") {
        const updated = updateQuotationStatus(
          ctx.activeBusiness.id,
          ctx.user.id,
          ctx.user.name,
          String(body.quotationId || ""),
          String(body.status || "sent") as QuotationStatus
        );
        return NextResponse.json({ detail: updated });
      }

      if (action === "convert") {
        const result = convertQuotationToInvoice(
          ctx.activeBusiness.id,
          ctx.user.id,
          ctx.user.name,
          String(body.quotationId || ""),
          (body.paymentMethod as "cash" | "credit") || "credit",
          Number(body.amountReceived || 0)
        );
        return NextResponse.json(result);
      }

      return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Quotation operation failed" },
        { status: 400 }
      );
    }
  });
}

export const GET = withTelemetry(_GET);
export const POST = withTelemetry(_POST);
