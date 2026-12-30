import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextRequest, NextResponse } from "next/server";
import { setSessionCookie } from "@/lib/auth";
import { hydrateDbFromFirestore } from "@/lib/db";
import {
  authenticateCompanyAdmin,
  authenticateCompanyShop,
  registerCompany,
} from "@/lib/company-service";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

async function _POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const rl = checkRateLimit(`auth:company:${ip}`, 25, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many authentication attempts. Please wait a minute." },
        { status: 429 }
      );
    }

    const body = (await req.json()) as Record<string, unknown>;
    const action = String(body.action || "");
    if (!["register_company", "company_admin_login", "company_shop_login"].includes(action)) {
      return NextResponse.json({ error: "Unsupported company auth action." }, { status: 400 });
    }
    await hydrateDbFromFirestore();
    const rememberMe = Boolean(body.rememberMe);

    if (action === "register_company") {
      const res = registerCompany({
        companyName: String(body.companyName || ""),
        businessType: body.businessType ? String(body.businessType) : undefined,
        ownerName: String(body.ownerName || ""),
        phone: body.phone ? String(body.phone) : undefined,
        email: String(body.email || ""),
        website: body.website ? String(body.website) : undefined,
        gstRegType: body.gstRegType ? String(body.gstRegType) : undefined,
        gstin: body.gstin ? String(body.gstin) : undefined,
        address: body.address ? String(body.address) : undefined,
        city: body.city ? String(body.city) : undefined,
        state: body.state ? String(body.state) : undefined,
        pincode: body.pincode ? String(body.pincode) : undefined,
        country: body.country ? String(body.country) : undefined,
        adminName: String(body.adminName || body.ownerName || ""),
        adminEmail: String(body.adminEmail || body.email || ""),
        adminPhone: body.adminPhone ? String(body.adminPhone) : undefined,
        adminUserId: body.adminUserId ? String(body.adminUserId) : undefined,
        password: String(body.password || ""),
        primaryWarehouseName: body.primaryWarehouseName
          ? String(body.primaryWarehouseName)
          : undefined,
        currency: body.currency ? String(body.currency) : undefined,
        financialYear: body.financialYear ? String(body.financialYear) : undefined,
      });

      await setSessionCookie(res.sessionId, true);
      return NextResponse.json({
        success: true,
        companyId: res.companyId,
        companyCode: res.companyCode,
        warehouseId: res.warehouseId,
        redirectTo: "/company",
      });
    }

    if (action === "company_admin_login") {
      const res = authenticateCompanyAdmin({
        companyCode: String(body.companyCode || ""),
        adminIdOrEmail: String(body.adminIdOrEmail || ""),
        password: String(body.password || ""),
      });
      await setSessionCookie(res.sessionId, rememberMe);
      return NextResponse.json({
        success: true,
        companyId: res.companyId,
        redirectTo: res.redirectTo,
      });
    }

    {
      const res = authenticateCompanyShop({
        companyCode: String(body.companyCode || ""),
        shopOrEmployeeId: String(body.shopOrEmployeeId || ""),
        password: String(body.password || ""),
      });
      await setSessionCookie(res.sessionId, rememberMe);
      return NextResponse.json({
        success: true,
        shopBusinessId: res.shopBusinessId,
        redirectTo: res.redirectTo,
      });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Authentication failed.";
    const isAuthErr =
      message.toLowerCase().includes("invalid") ||
      message.toLowerCase().includes("revoked") ||
      message.toLowerCase().includes("not found");
    return NextResponse.json({ error: message }, { status: isAuthErr ? 401 : 400 });
  }
}

export const POST = withTelemetry(_POST);
