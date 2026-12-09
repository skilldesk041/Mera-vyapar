import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { withFirestoreFlush } from "@/lib/db";
import { NextRequest, NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import {
  createCashBankAccount,
  listBankReconciliations,
  listCashBankAccounts,
  reconcileBankEntries,
} from "@/lib/accounting-service";

async function _GET() {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "accounts:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  return NextResponse.json({
    accounts: listCashBankAccounts(ctx.activeBusiness.id),
    reconciliations: listBankReconciliations(ctx.activeBusiness.id),
  });
}

async function _POST(request: NextRequest) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = await request.json();
    if (body.action === "reconcile") {
      if (!assertPermission(ctx, "accounts:reconcile")) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      const res = reconcileBankEntries(
        ctx.activeBusiness.id,
        ctx.user.id,
        ctx.user.name,
        ctx.activeBusiness.role,
        body
      );
      return NextResponse.json({
        ...res,
        reconciliations: listBankReconciliations(ctx.activeBusiness.id),
      });
    }

    if (!assertPermission(ctx, "accounts:manage_masters")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const created = createCashBankAccount(
      ctx.activeBusiness.id,
      ctx.user.id,
      ctx.user.name,
      ctx.activeBusiness.role,
      body
    );
    return NextResponse.json({
      ...created,
      accounts: listCashBankAccounts(ctx.activeBusiness.id),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Cash/Bank operation failed" },
      { status: 400 }
    );
  }
  });
}

export const GET = withTelemetry(_GET);
export const POST = withTelemetry(_POST);
