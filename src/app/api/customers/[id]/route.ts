import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { withFirestoreFlush } from "@/lib/db";
import { NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import {
  getCustomerDetail,
  getCustomerStatement,
  updateCustomer,
  type CreateCustomerInput,
} from "@/lib/customer-service";

async function _GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "customers:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await context.params;
  const { searchParams } = new URL(req.url);
  const startDate = searchParams.get("startDate");
  const endDate = searchParams.get("endDate");

  if (startDate && endDate) {
    const stmt = getCustomerStatement(ctx.activeBusiness.id, id, startDate, endDate);
    if (!stmt) return NextResponse.json({ error: "Customer not found." }, { status: 404 });
    return NextResponse.json({ statement: stmt });
  }

  const detail = getCustomerDetail(ctx.activeBusiness.id, id);
  if (!detail) {
    return NextResponse.json({ error: "Customer not found." }, { status: 404 });
  }
  return NextResponse.json(detail);
}

async function _PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "customers:manage")) {
    return NextResponse.json({ error: "Permission denied." }, { status: 403 });
  }

  try {
    const { id } = await context.params;
    const body = (await req.json()) as Partial<CreateCustomerInput>;
    updateCustomer(ctx.activeBusiness.id, id, body);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update customer." },
      { status: 400 }
    );
  }
  });
}

export const GET = withTelemetry(_GET);
export const PATCH = withTelemetry(_PATCH);
