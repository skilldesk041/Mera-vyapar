import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { withFirestoreFlush } from "@/lib/db";
import { NextRequest, NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import {
  createCompanyBranch,
  listCompanyBranches,
  toggleBranchAccess,
} from "@/lib/company-service";

async function _GET() {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "company:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const branches = listCompanyBranches(ctx.activeBusiness.id);
  return NextResponse.json({ branches });
}

async function _POST(req: NextRequest) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "company:manage_branches")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const created = createCompanyBranch(
      ctx.activeBusiness.id,
      ctx.user.id,
      ctx.user.name,
      ctx.activeBusiness.role,
      {
        shopName: String(body.shopName || ""),
        shopCode: body.shopCode ? String(body.shopCode) : undefined,
        shopType: body.shopType ? String(body.shopType) : undefined,
        branchManager: body.branchManager ? String(body.branchManager) : undefined,
        phone: body.phone ? String(body.phone) : undefined,
        email: body.email ? String(body.email) : undefined,
        address: body.address ? String(body.address) : undefined,
        city: body.city ? String(body.city) : undefined,
        state: body.state ? String(body.state) : undefined,
        pincode: body.pincode ? String(body.pincode) : undefined,
        assignedWarehouseId: body.assignedWarehouseId
          ? String(body.assignedWarehouseId)
          : undefined,
        employeeId: body.employeeId ? String(body.employeeId) : undefined,
        password: String(body.password || ""),
      }
    );

    return NextResponse.json({ success: true, branch: created }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create shop branch." },
      { status: 400 }
    );
  }
  });
}

async function _PATCH(req: NextRequest) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "company:manage_branches")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = (await req.json()) as { branchId?: string; active?: boolean };
    const branchId = String(body.branchId || "");
    if (!branchId) {
      return NextResponse.json({ error: "branchId is required." }, { status: 400 });
    }
    const result = toggleBranchAccess(
      ctx.activeBusiness.id,
      ctx.user.id,
      ctx.user.name,
      ctx.activeBusiness.role,
      branchId,
      Boolean(body.active)
    );
    return NextResponse.json({ success: true, result });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update branch access." },
      { status: 400 }
    );
  }
  });
}

export const GET = withTelemetry(_GET);
export const POST = withTelemetry(_POST);
export const PATCH = withTelemetry(_PATCH);
