import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import { getSuppliers, type SupplierTab } from "@/lib/supplier-service";

function esc(v: string | number | null | undefined): string {
  const s = v === null || v === undefined ? "" : String(v);
  return s.includes(",") || s.includes('"') || s.includes("\n")
    ? `"${s.replace(/"/g, '""')}"`
    : s;
}

async function _GET(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "suppliers:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const { items } = getSuppliers(ctx.activeBusiness.id, {
    tab: (searchParams.get("tab") as SupplierTab) ?? "all",
    q: searchParams.get("q") ?? "",
    page: 1,
    pageSize: 5000,
  });

  const headers = [
    "Supplier ID",
    "Name",
    "Contact Person",
    "Mobile",
    "Email",
    "GSTIN",
    "Total Purchases",
    "Total Paid",
    "Outstanding Payable",
    "Status",
  ];
  const lines = [
    headers.join(","),
    ...items.map((s) =>
      [
        esc(s.supplier_code),
        esc(s.name),
        esc(s.contact_person),
        esc(s.phone),
        esc(s.email),
        esc(s.gstin),
        esc(s.total_purchases),
        esc(s.total_paid),
        esc(s.balance),
        esc(s.status),
      ].join(",")
    ),
  ];

  return new NextResponse(lines.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="mera-vyapar-suppliers.csv"`,
    },
  });
}

export const GET = withTelemetry(_GET);
