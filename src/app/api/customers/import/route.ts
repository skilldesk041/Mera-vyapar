import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { withFirestoreFlush } from "@/lib/db";
import { NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import {
  createCustomer,
  type CreateCustomerInput,
} from "@/lib/customer-service";

async function _POST(req: Request) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "customers:manage")) {
    return NextResponse.json({ error: "Permission denied." }, { status: 403 });
  }

  const body = (await req.json()) as { rows?: Array<Partial<CreateCustomerInput>> };
  const rows = Array.isArray(body.rows) ? body.rows : [];
  if (rows.length === 0) {
    return NextResponse.json({ error: "No rows provided." }, { status: 400 });
  }

  let imported = 0;
  const failures: Array<{ row: number; error: string }> = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    try {
      createCustomer(ctx.activeBusiness.id, ctx.user.id, ctx.user.name, {
        name: r.name ?? "",
        phone: r.phone,
        email: r.email,
        gstin: r.gstin,
        customerType: r.customerType,
        city: r.city,
        state: r.state,
        creditLimit: r.creditLimit,
      });
      imported++;
    } catch (err) {
      failures.push({
        row: i + 1,
        error: err instanceof Error ? err.message : "Import failed.",
      });
    }
  }

  return NextResponse.json({
    totalRows: rows.length,
    importedRows: imported,
    failedRows: failures.length,
    failures,
  });
  });
}

export const POST = withTelemetry(_POST);
