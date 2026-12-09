import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextRequest, NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import type { DateRangePreset } from "@/lib/dashboard-service";
import { buildReportXlsxBuffer } from "@/lib/excel-export";
import {
  REPORT_LIBRARY,
  runUniversalLibraryReport,
  type UniversalReportResponse,
} from "@/lib/reports-library";

function escapeCsvCell(val: string | number): string {
  const s = String(val ?? "");
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

const LEGACY_TO_LIB_KEY: Record<string, string> = {
  sales_summary: "sales_summary_invoice",
  purchase_summary: "purchase_summary_lib",
  profit_loss: "profit_loss_lib",
  inventory_valuation: "stock_valuation_lib",
  customer_summary: "customer_wise_receivables",
  supplier_summary: "supplier_wise_payables",
  payment_summary: "payment_received",
  expense_summary: "expense_report",
  gst_summary: "gstr3b_support",
};

async function _GET(request: NextRequest) {
  const ctx = await getSessionContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!assertPermission(ctx, "reports:export")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const sp = request.nextUrl.searchParams;
  const rawType = sp.get("key") ?? sp.get("type") ?? "sales_summary_invoice";
  const resolvedKey = LEGACY_TO_LIB_KEY[rawType] ?? rawType;
  const meta = REPORT_LIBRARY.find((r) => r.key === resolvedKey);

  if (meta?.financialOnly && !assertPermission(ctx, "reports:financial")) {
    return NextResponse.json(
      { error: "Financial report permission required" },
      { status: 403 }
    );
  }

  const format = sp.get("format") === "excel" || sp.get("format") === "xlsx" ? "xlsx" : "csv";
  const preset = (sp.get("preset") ?? "thisMonth") as DateRangePreset;
  const customStart = sp.get("start") ?? undefined;
  const customEnd = sp.get("end") ?? undefined;

  const report: UniversalReportResponse = runUniversalLibraryReport(
    ctx.activeBusiness.id,
    resolvedKey,
    preset,
    customStart,
    customEnd,
    1,
    5000
  );

  if (format === "xlsx") {
    const buffer = await buildReportXlsxBuffer(ctx.activeBusiness.name, report);
    return new NextResponse(Buffer.from(buffer), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="MeraVyapar-${report.key}-${report.bounds.start}.xlsx"`,
      },
    });
  }

  const lines = [
    [ctx.activeBusiness.name, report.title, `${report.bounds.start} to ${report.bounds.end}`]
      .map(escapeCsvCell)
      .join(","),
    report.columns.map((c) => escapeCsvCell(c.label)).join(","),
    ...report.rows.map((r) =>
      report.columns.map((c) => escapeCsvCell(r[c.key] ?? "")).join(",")
    ),
  ];

  return new NextResponse(lines.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="MeraVyapar-${report.key}-${report.bounds.start}.csv"`,
    },
  });
}

export const GET = withTelemetry(_GET);
