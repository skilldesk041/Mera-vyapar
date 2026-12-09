import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextRequest, NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import { withFirestoreFlush } from "@/lib/db";
import { buildReportXlsxBuffer } from "@/lib/excel-export";
import {
  deleteSavedCustomReport,
  duplicateSavedCustomReport,
  executeCustomReport,
  listSavedCustomReports,
  saveCustomReport,
  updateSavedCustomReport,
  type CustomReportConfig,
} from "@/lib/reports-library";

async function _GET() {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "reports:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  return NextResponse.json({ items: listSavedCustomReports(ctx.activeBusiness.id) });
}

async function _POST(req: NextRequest) {
  return withFirestoreFlush(async () => {
    const ctx = await getSessionContext();
    if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!assertPermission(ctx, "reports:view")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    try {
      const body = (await req.json()) as {
        action?: "preview" | "save" | "update" | "duplicate" | "delete" | "export_xlsx";
        reportId?: string;
        config?: CustomReportConfig;
        page?: number;
        pageSize?: number;
      };
      const bizId = ctx.activeBusiness.id;

      if (body.action === "preview" && body.config) {
        const result = executeCustomReport(bizId, body.config, body.page || 1, body.pageSize || 25);
        return NextResponse.json({ result });
      }

      if (body.action === "export_xlsx" && body.config) {
        if (!assertPermission(ctx, "reports:export")) {
          return NextResponse.json({ error: "Export permission required" }, { status: 403 });
        }
        const result = executeCustomReport(bizId, body.config, 1, 5000);
        const buf = await buildReportXlsxBuffer(ctx.activeBusiness.name, result);
        return new NextResponse(Buffer.from(buf), {
          headers: {
            "Content-Type":
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "Content-Disposition": `attachment; filename="Custom-${result.key}.xlsx"`,
          },
        });
      }

      if (body.action === "save" && body.config) {
        const item = saveCustomReport(bizId, ctx.user.id, ctx.user.name, body.config);
        return NextResponse.json({ item, items: listSavedCustomReports(bizId) });
      }

      if (body.action === "update" && body.reportId && body.config) {
        const item = updateSavedCustomReport(bizId, body.reportId, body.config);
        return NextResponse.json({ item, items: listSavedCustomReports(bizId) });
      }

      if (body.action === "duplicate" && body.reportId) {
        const item = duplicateSavedCustomReport(bizId, body.reportId, ctx.user.id, ctx.user.name);
        return NextResponse.json({ item, items: listSavedCustomReports(bizId) });
      }

      if (body.action === "delete" && body.reportId) {
        deleteSavedCustomReport(bizId, body.reportId);
        return NextResponse.json({ ok: true, items: listSavedCustomReports(bizId) });
      }

      return NextResponse.json({ error: "Invalid action" }, { status: 400 });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Custom report error" },
        { status: 400 }
      );
    }
  });
}

export const GET = withTelemetry(_GET);
export const POST = withTelemetry(_POST);
