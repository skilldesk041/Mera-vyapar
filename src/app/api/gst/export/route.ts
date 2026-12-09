import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextRequest, NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import { getGstReport, type GstReportKey } from "@/lib/gst-service";

function escapeCsvCell(val: string | number): string {
  const s = String(val ?? "");
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function escapeHtml(val: string | number): string {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function _GET(request: NextRequest) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "gst:export")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const sp = request.nextUrl.searchParams;
  const reportKey = (sp.get("reportKey") || "gst_sales_register") as GstReportKey;
  const fy = sp.get("fy") || "2026-27";
  const period = sp.get("period") || "full_year";
  const format = sp.get("format") === "excel" ? "excel" : "csv";

  const report = getGstReport(ctx.activeBusiness.id, reportKey, fy, period, 1, 5000);
  const generatedAt = new Date().toISOString();

  if (format === "excel") {
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8" /></head><body>
<table border="1" cellspacing="0" cellpadding="4">
<tr><th colspan="${report.columns.length}" style="text-align:left;">${escapeHtml(ctx.activeBusiness.name)} — ${escapeHtml(report.title)}</th></tr>
<tr><td colspan="${report.columns.length}">Period: ${escapeHtml(report.periodLabel)} | Generated: ${escapeHtml(generatedAt)}</td></tr>
<tr>${report.columns.map((c) => `<th>${escapeHtml(c)}</th>`).join("")}</tr>
${report.rows.map((r) => `<tr>${r.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("")}
</table></body></html>`;

    return new NextResponse(html, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.ms-excel; charset=utf-8",
        "Content-Disposition": `attachment; filename="${reportKey}-${fy}.xls"`,
      },
    });
  }

  const lines = [
    [escapeCsvCell(ctx.activeBusiness.name), escapeCsvCell(report.title)].join(","),
    [escapeCsvCell(`Period: ${report.periodLabel}`), escapeCsvCell(`Generated: ${generatedAt}`)].join(","),
    "",
    report.columns.map(escapeCsvCell).join(","),
    ...report.rows.map((r) => r.map(escapeCsvCell).join(",")),
  ];

  return new NextResponse(lines.join("\r\n"), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${reportKey}-${fy}.csv"`,
    },
  });
}

export const GET = withTelemetry(_GET);
