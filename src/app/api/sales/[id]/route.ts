import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import QRCode from "qrcode";
import { getDb, syncDbToFirestore, withFirestoreFlush } from "@/lib/db";
import { NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import { ensureInvoiceVerificationToken } from "@/lib/invoice-verification-service";
import { getSiteUrl } from "@/lib/seo-engine";
import {
  cancelSalesInvoice,
  getInvoiceDetails,
  recordInvoicePayment,
  type PaymentMethod,
} from "@/lib/sales-service";

async function _GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "sales:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await context.params;
  const details = getInvoiceDetails(ctx.activeBusiness.id, id);
  if (!details) {
    return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
  }
  const prefs = getDb()
    .prepare(
      `SELECT invoice_template_id, invoice_primary_color, invoice_secondary_color, invoice_paper_size,
              show_hsn, show_tax_breakdown, show_bank_details, show_upi_qr, show_signature,
              invoice_footer, default_terms, bank_name, account_number, ifsc, upi_id
       FROM business_preferences WHERE business_id = ?`
    )
    .get(ctx.activeBusiness.id) as Record<string, unknown> | undefined;

  const verificationToken = ensureInvoiceVerificationToken(ctx.activeBusiness.id, id);
  await syncDbToFirestore();
  const reqHost = _req.headers.get("x-forwarded-host") || _req.headers.get("host");
  const reqProto = _req.headers.get("x-forwarded-proto") || (reqHost?.includes("localhost") ? "http" : "https");
  const origin = reqHost ? `${reqProto}://${reqHost}` : getSiteUrl();
  const verificationUrl = `${origin.replace(/\/$/, "")}/verify/invoice/${verificationToken}`;
  const qrDataUrl = await QRCode.toDataURL(verificationUrl, { margin: 1, width: 140 }).catch(() => null);

  return NextResponse.json({
    ...details,
    verificationToken,
    verificationUrl,
    qrDataUrl,
    customization: {
      templateId: prefs?.invoice_template_id ?? undefined,
      primaryColor: prefs?.invoice_primary_color ?? undefined,
      secondaryColor: prefs?.invoice_secondary_color ?? undefined,
      paperSize: prefs?.invoice_paper_size ?? undefined,
      showHsn: Boolean(prefs?.show_hsn ?? 1),
      showTaxBreakdown: Boolean(prefs?.show_tax_breakdown ?? 1),
      showBankDetails: Boolean(prefs?.show_bank_details ?? 0),
      showUpiQr: Boolean(prefs?.show_upi_qr ?? 0),
      showSignature: Boolean(prefs?.show_signature ?? 1),
      signatureUrl: (details.business as { signature_url?: string | null } | null)?.signature_url ?? null,
      logoUrl: (details.business as { logo_url?: string | null } | null)?.logo_url ?? null,
      footerText: prefs?.invoice_footer ?? undefined,
      termsText: prefs?.default_terms ?? undefined,
      bankName: prefs?.bank_name ?? undefined,
      accountNumber: prefs?.account_number ?? undefined,
      ifsc: prefs?.ifsc ?? undefined,
      upiId: prefs?.upi_id ?? undefined,
    },
  });
}

async function _POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const body = (await req.json()) as {
    action?: "payment" | "cancel";
    amount?: number;
    paymentMethod?: PaymentMethod;
    referenceNo?: string;
    reason?: string;
  };

  try {
    if (body.action === "payment") {
      if (!assertPermission(ctx, "sales:manage_payments") && !assertPermission(ctx, "sales:create")) {
        return NextResponse.json({ error: "Permission denied." }, { status: 403 });
      }
      const res = recordInvoicePayment(
        ctx.activeBusiness.id,
        ctx.user.id,
        ctx.user.name,
        id,
        {
          amount: Number(body.amount ?? 0),
          paymentMethod: body.paymentMethod ?? "cash",
          referenceNo: body.referenceNo,
        }
      );
      return NextResponse.json({ ok: true, ...res });
    }

    if (body.action === "cancel") {
      if (!assertPermission(ctx, "sales:cancel")) {
        return NextResponse.json({ error: "Permission denied." }, { status: 403 });
      }
      const res = cancelSalesInvoice(
        ctx.activeBusiness.id,
        ctx.user.id,
        ctx.user.name,
        id,
        body.reason
      );
      return NextResponse.json({ ok: true, ...res });
    }

    return NextResponse.json({ error: "Unsupported action." }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Operation failed." },
      { status: 400 }
    );
  }
  });
}

export const GET = withTelemetry(_GET);
export const POST = withTelemetry(_POST);
