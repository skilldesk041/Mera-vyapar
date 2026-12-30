import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { getFirestoreDb } from "@/lib/firestore-admin";
import { shouldAutoSyncFirestore } from "@/lib/firestore-sync";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { processCloudInvoiceAccess, sendInvoiceCode } from "@/lib/invoice-access";
import { NextRequest, NextResponse } from "next/server";
import {
  getAuthorizedInvoiceDetails,
  getPublicInvoiceVerification,
  summarizeInvoice,
  manualLookupPublicInvoice,
  requestInvoiceOtp,
  verifyInvoiceOtp,
} from "@/lib/invoice-verification-service";

async function lookupCloudInvoice(token: string, invoiceNo: string, gstin: string) {
  const db = getFirestoreDb();
  const tokens = db.collection("invoice_verification_tokens");
  const invoices = db.collection("sales_invoices");
  const businesses = db.collection("businesses");
  let link;
  if (token) {
    const links = await tokens.where("token", "==", token).limit(1).get();
    link = links.docs[0]?.data();
  } else {
    // Many shops reuse the same invoice numbers. Scope the lookup to the issuer first.
    const issuers = await businesses.where("gstin", "in", [gstin, gstin.toLowerCase()])
      .select("id").limit(10).get();
    const invoiceNumbers = [...new Set([invoiceNo, invoiceNo.toUpperCase(), invoiceNo.toLowerCase()])];
    for (const issuer of issuers.docs) {
      const matches = await invoices.where("business_id", "==", issuer.data().id)
        .where("invoice_no", "in", invoiceNumbers).select("id").limit(1).get();
      if (matches.empty) continue;
      const links = await tokens.where("invoice_id", "==", matches.docs[0].data().id).limit(1).get();
      link = links.docs[0]?.data();
      if (link?.business_id === issuer.data().id) break;
      link = undefined;
    }
    if (!link?.token) return summarizeInvoice("");
    token = link.token;
  }
  if (!link?.invoice_id || !link.business_id) return summarizeInvoice(token);
  const [invoiceDoc, businessDoc] = await db.getAll(
    invoices.doc(encodeURIComponent(link.invoice_id)),
    businesses.doc(encodeURIComponent(link.business_id))
  );
  const invoice = invoiceDoc.data();
  const business = businessDoc.data();
  if (!business || !invoice || invoice.business_id !== link.business_id) return summarizeInvoice(token);
  return summarizeInvoice(token, {
    is_revoked: link.is_revoked, business_name: business.name, business_gstin: business.gstin,
    invoice_no: invoice.invoice_no, invoice_date: invoice.invoice_date, status: invoice.status,
    total_amount: invoice.total_amount, payment_status: invoice.payment_status,
  });
}

async function _GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const token = sp.get("token")?.trim() || "";
  const invoiceNo = sp.get("invoiceNo")?.trim() || "";
  const gstin = sp.get("gstin")?.trim().toUpperCase() || "";
  const validLookup = token
    ? /^[A-Za-z0-9_-]{16,128}$/.test(token)
    : invoiceNo.length > 0 && invoiceNo.length <= 100 && /^[A-Z0-9]{15}$/.test(gstin);
  if (!validLookup) {
    return NextResponse.json({ result: summarizeInvoice("") }, { status: 400 });
  }
  if (!checkRateLimit(`invoice:lookup:${getClientIp(req)}`, 30, 60_000).allowed) {
    return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  }
  const result = shouldAutoSyncFirestore()
    ? await lookupCloudInvoice(token, invoiceNo, gstin)
    : token ? getPublicInvoiceVerification(token) : manualLookupPublicInvoice(invoiceNo, gstin);
  return NextResponse.json({ result }, { headers: { "Cache-Control": "private, no-store" } });
}

async function _POST(req: NextRequest) {
  if (!checkRateLimit(`invoice:access:${getClientIp(req)}`, 15, 60_000).allowed) {
    return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  }
  const configured = process.env.INVOICE_SMS_URL?.startsWith("https://") && process.env.INVOICE_SMS_SECRET;
  if (process.env.NODE_ENV !== "test" && !configured) {
    return NextResponse.json({ error: "SMS verification is currently unavailable. Contact the invoice issuer." }, { status: 503 });
  }
  try {
    const body = (await req.json()) as {
      action?: "request_otp" | "verify_otp" | "authorized_details";
      token?: string;
      phone?: string;
      otp?: string;
      accessToken?: string;
    };

    if (typeof body.token !== "string" || !/^[A-Za-z0-9_-]{16,128}$/.test(body.token)) {
      return NextResponse.json({ error: "Invalid invoice token." }, { status: 400 });
    }
    if (shouldAutoSyncFirestore()) {
      return NextResponse.json(await processCloudInvoiceAccess(body.token, body));
    }
    if (body.action === "request_otp") {
      let delivery: Promise<void> | undefined;
      const res = requestInvoiceOtp(body.token, body.phone || "", (phone, code) => {
        delivery = sendInvoiceCode(phone, code);
      });
      await delivery;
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
  } catch {
    return NextResponse.json(
      { error: "Verification failed. Check your details or request a fresh code." },
      { status: 400 }
    );
  }
}

export const GET = withTelemetry(_GET);
export const POST = withTelemetry(_POST);
