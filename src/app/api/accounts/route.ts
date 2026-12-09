import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { withFirestoreFlush } from "@/lib/db";
import { NextRequest, NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import {
  createCostCentre,
  getAccountsDashboard,
  getBalanceSheet,
  getCashFlowStatement,
  getDayBook,
  getProfitAndLoss,
  getTrialBalance,
  listCostCentres,
  listExpenses,
  listIncomeExpenseCategories,
  recordExpense,
  recordIncome,
} from "@/lib/accounting-service";

async function _GET(request: NextRequest) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "accounts:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const sp = request.nextUrl.searchParams;
  const mode = sp.get("mode") || "dashboard";
  const start = sp.get("start") || undefined;
  const end = sp.get("end") || undefined;
  const businessId = ctx.activeBusiness.id;

  if (mode === "reports") {
    if (!assertPermission(ctx, "accounts:view_reports")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json({
      trialBalance: getTrialBalance(businessId, start, end),
      profitAndLoss: getProfitAndLoss(businessId, start, end),
      balanceSheet: getBalanceSheet(businessId),
      cashFlow: getCashFlowStatement(businessId, start, end),
    });
  }

  if (mode === "day_book") {
    return NextResponse.json({
      dayBook: getDayBook(businessId, {
        startDate: start,
        endDate: end,
        voucherType: sp.get("voucherType") || "all",
        ledgerId: sp.get("ledgerId") || "all",
        search: sp.get("search") || "",
        page: Number(sp.get("page") || 1),
        pageSize: Number(sp.get("pageSize") || 50),
      }),
    });
  }

  if (mode === "income_expenses") {
    return NextResponse.json({
      expenses: listExpenses(businessId),
      incomeCategories: listIncomeExpenseCategories(businessId, "income"),
      expenseCategories: listIncomeExpenseCategories(businessId, "expense"),
      costCentres: listCostCentres(businessId),
    });
  }

  return NextResponse.json({
    dashboard: getAccountsDashboard(businessId),
  });
}

async function _POST(request: NextRequest) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "accounts:create_voucher")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = await request.json();
    const action = body.action as string;

    if (action === "record_income") {
      const res = recordIncome(
        ctx.activeBusiness.id,
        ctx.user.id,
        ctx.user.name,
        ctx.activeBusiness.role,
        body
      );
      return NextResponse.json({ ok: true, voucher: res });
    }

    if (action === "record_expense") {
      const res = recordExpense(
        ctx.activeBusiness.id,
        ctx.user.id,
        ctx.user.name,
        ctx.activeBusiness.role,
        body
      );
      return NextResponse.json({ ok: true, voucher: res });
    }

    if (action === "create_cost_centre") {
      if (!assertPermission(ctx, "accounts:manage_masters")) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      const res = createCostCentre(
        ctx.activeBusiness.id,
        ctx.user.id,
        ctx.user.name,
        ctx.activeBusiness.role,
        body
      );
      return NextResponse.json({ ok: true, ...res, costCentres: listCostCentres(ctx.activeBusiness.id) });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Operation failed" },
      { status: 400 }
    );
  }
  });
}

export const GET = withTelemetry(_GET);
export const POST = withTelemetry(_POST);
