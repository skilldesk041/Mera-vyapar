import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { withFirestoreFlush } from "@/lib/db";
import { NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import {
  createSupplier,
  getSuppliers,
  getSupplierSummary,
  type CreateSupplierInput,
  type SupplierTab,
} from "@/lib/supplier-service";

async function _GET(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "suppliers:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const tab = (searchParams.get("tab") as SupplierTab) ?? "all";
  const q = searchParams.get("q") ?? "";
  const supplierType = searchParams.get("supplierType") ?? "all";
  const category = searchParams.get("category") ?? "all";
  const state = searchParams.get("state") ?? "all";
  const sortBy = (searchParams.get("sortBy") as "name" | "balance" | "total_purchases" | "created_at") ?? "created_at";
  const sortDir = searchParams.get("sortDir") === "asc" ? "asc" : "desc";
  const page = Number(searchParams.get("page") ?? 1);
  const pageSize = Number(searchParams.get("pageSize") ?? 10);

  const summary = getSupplierSummary(ctx.activeBusiness.id);
  const list = getSuppliers(ctx.activeBusiness.id, {
    tab,
    q,
    supplierType,
    category,
    state,
    sortBy,
    sortDir,
    page,
    pageSize,
  });

  return NextResponse.json({ summary, ...list });
}

async function _POST(req: Request) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "suppliers:manage")) {
    return NextResponse.json({ error: "Permission denied." }, { status: 403 });
  }

  try {
    const body = (await req.json()) as CreateSupplierInput;
    const created = createSupplier(
      ctx.activeBusiness.id,
      ctx.user.id,
      ctx.user.name,
      body
    );
    return NextResponse.json({ ok: true, ...created }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create supplier." },
      { status: 400 }
    );
  }
  });
}

export const GET = withTelemetry(_GET);
export const POST = withTelemetry(_POST);
