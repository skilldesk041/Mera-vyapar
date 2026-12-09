import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import { getCustomers, type CustomerTab } from "@/lib/customer-service";

function esc(v: string | number | null | undefined): string {
  const s = v === null || v === undefined ? "" : String(v);
  return s.includes(",") || s.includes('"') || s.includes("\n")
    ? `"${s.replace(/"/g, '""')}"`
    : s;
}

async function _GET(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "customers:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const { items } = getCustomers(ctx.activeBusiness.id, {
    tab: (searchParams.get("tab") as CustomerTab) ?? "all",
    q: searchParams.get("q") ?? "",
    page: 1,
    pageSize: 5000,
  });

  const headers = [
    "Customer ID",
    "Name",
    "Mobile",
    "Email",
    "Type",
    "GSTIN",
    "Total Sales",
    "Total Received",
    "Outstanding Balance",
    "Status",
  ];
  const lines = [
    headers.join(","),
    ...items.map((c) =>
      [
        esc(c.customer_code),
        esc(c.name),
        esc(c.phone),
        esc(c.email),
        esc(c.customer_type),
        esc(c.gstin),
        esc(c.total_sales),
        esc(c.total_received),
        esc(c.balance),
        esc(c.status),
      ].join(",")
    ),
  ];

  return new NextResponse(lines.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="mera-vyapar-customers.csv"`,
    },
  });
}

export const GET = withTelemetry(_GET);
