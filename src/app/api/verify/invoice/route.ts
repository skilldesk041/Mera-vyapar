import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextRequest, NextResponse } from "next/server";
import {
  getAuthorizedInvoiceDetails,
  getPublicInvoiceVerification,
  manualLookupPublicInvoice,
  requestInvoiceOtp,
  verifyInvoiceOtp,
} from "@/lib/invoice-verification-service";

async function _GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const token = sp.get("token");
  if (token) {
    return NextResponse.json({ result: getPublicInvoiceVerification(token) });
  }
  const invoiceNo = sp.get("invoiceNo") || "";
  const gstin = sp.get("gstin") || "";
  return NextResponse.json({ result: manualLookupPublicInvoice(invoiceNo, gstin) });
}

async function _POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action?: "request_otp" | "verify_otp" | "authorized_details";
      token?: string;
      phone?: string;
      otp?: string;
      accessToken?: string;
    };

    if (body.action === "request_otp") {
      const res = requestInvoiceOtp(body.token || "", body.phone || "");
      return NextResponse.json(res);
    }

    if (body.action === "verify_otp") {
      const res = verifyInvoiceOtp(body.token || "", body.phone || "", body.otp || "");
      return NextResponse.json(res);
    }

    if (body.action === "authorized_details") {
      const details = getAuthorizedInvoiceDetails(body.token || "", body.accessToken || "");
      return NextResponse.json({ details });
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Verification failed" },
      { status: 400 }
    );
  }
}

export const GET = withTelemetry(_GET);
export const POST = withTelemetry(_POST);
