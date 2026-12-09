import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import { globalSearch } from "@/lib/dashboard-service";

async function _GET(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q") ?? "";
  const allGroups = globalSearch(ctx.activeBusiness.id, q);
  const groups = allGroups.filter((g) => {
    switch (g.category) {
      case "Products":
        return assertPermission(ctx, "inventory:view");
      case "Sales Invoices":
        return assertPermission(ctx, "sales:view");
      case "Purchase Bills":
        return assertPermission(ctx, "purchase:view");
      case "Customers":
        return assertPermission(ctx, "customers:view");
      case "Suppliers":
        return assertPermission(ctx, "suppliers:view");
      default:
        return assertPermission(ctx, "dashboard:view");
    }
  });

  return NextResponse.json({ groups });
}

export const GET = withTelemetry(_GET);
