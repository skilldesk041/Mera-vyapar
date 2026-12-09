import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { withFirestoreFlush } from "@/lib/db";
import { NextRequest, NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import {
  deleteTransactionEverywhere,
  getTransactionDetails,
  listAllTransactions,
  type UnifiedTransactionCategory,
} from "@/lib/transactions-service";

async function _GET(req: NextRequest) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "dashboard:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const sp = req.nextUrl.searchParams;
  if (sp.get("mode") === "detail") {
    const id = sp.get("id") || "";
    const category = sp.get("category") as UnifiedTransactionCategory;
    if (!id || !category) {
      return NextResponse.json({ error: "id and category are required." }, { status: 400 });
    }
    const detail = getTransactionDetails(ctx.activeBusiness.id, id, category);
    return NextResponse.json({ detail });
  }

  const items = listAllTransactions(ctx.activeBusiness.id, {
    type: sp.get("type") || "all",
    search: sp.get("search") || "",
  });
  return NextResponse.json({ items });
}

async function _DELETE(req: NextRequest) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (
    !assertPermission(ctx, "sales:cancel") &&
    !assertPermission(ctx, "accounts:reverse_voucher")
  ) {
    return NextResponse.json(
      { error: "You do not have permission to delete transactions." },
      { status: 403 }
    );
  }

  try {
    const body = (await req.json()) as {
      id?: string;
      category?: UnifiedTransactionCategory;
      reason?: string;
    };
    if (!body.id || !body.category) {
      return NextResponse.json(
        { error: "Transaction id and category are required." },
        { status: 400 }
      );
    }

    const result = deleteTransactionEverywhere(
      ctx.activeBusiness.id,
      ctx.user.id,
      ctx.user.name,
      ctx.activeBusiness.role,
      {
        id: body.id,
        category: body.category,
        reason: body.reason,
      }
    );

    return NextResponse.json({ success: true, result });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to delete transaction.",
      },
      { status: 400 }
    );
  }
  });
}

export const GET = withTelemetry(_GET);
export const DELETE = withTelemetry(_DELETE);
