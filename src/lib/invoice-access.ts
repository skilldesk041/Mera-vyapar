import crypto from "node:crypto";
import { getFirestoreDb } from "./firestore-admin";
import { getSessionSigningSecret } from "./auth";
import { normalizePhone } from "./invoice-verification-service";

export async function sendInvoiceCode(phone: string, otp: string) {
  const url = process.env.INVOICE_SMS_URL;
  const secret = process.env.INVOICE_SMS_SECRET;
  if (!url?.startsWith("https://") || !secret) throw new Error("SMS delivery unavailable.");
  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json" },
    body: JSON.stringify({ phone, otp }),
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
  if (!response.ok) throw new Error("SMS delivery failed.");
}

function digest(value: string) {
  return crypto.createHmac("sha256", getSessionSigningSecret()).update(value).digest("hex");
}

interface InvoiceAccessRequest {
  action?: string;
  phone?: string;
  otp?: string;
  accessToken?: string;
}

const sent = { sent: true, message: "If the number matches, check your phone for an OTP." };
const minute = 60_000;

// Keep the challenge in a single transactional document across serverless instances.
// Only the invoice issuer's token and the linked customer's number can authorize access.
export async function processCloudInvoiceAccess(token: string, input: InvoiceAccessRequest) {
  const db = getFirestoreDb();
  const session = db.collection("invoice_access").doc(digest(token));
  const phone = normalizePhone(typeof input.phone === "string" ? input.phone : "");
  const requesting = input.action === "request_otp";
  const verifying = input.action === "verify_otp";
  if (!requesting && !verifying && input.action !== "authorized_details") throw new Error("Invalid action");
  if ((requesting || verifying) && phone.length !== 10) throw new Error("Invalid phone");
  if (verifying && !/^\d{6}$/.test(input.otp ?? "")) throw new Error("Invalid code");
  if (!requesting && !verifying && (typeof input.accessToken !== "string" || input.accessToken.length !== 32)) throw new Error("Missing access token");

  const links = await db.collection("invoice_verification_tokens").where("token", "==", token).limit(1).get();
  const link = links.docs[0]?.data();
  if (!link || Number(link.is_revoked) !== 0) {
    if (requesting) return sent;
    throw new Error("Invalid link");
  }
  const invoiceRef = db.collection("sales_invoices").doc(encodeURIComponent(link.invoice_id));
  if (requesting) {
    const invoice = (await invoiceRef.get()).data();
    if (!invoice || invoice.business_id !== link.business_id) return sent;
    let recipient = invoice.customer_phone;
    if (!recipient && invoice.customer_id) {
      const customer = (await db.collection("customers").doc(encodeURIComponent(invoice.customer_id)).get()).data();
      if (customer?.business_id === link.business_id) recipient = customer?.phone;
    }
    if (normalizePhone(String(recipient || "")) !== phone) return sent;
    const code = String(crypto.randomInt(100000, 1000000));
    await db.runTransaction(async (tx) => {
      const current = (await tx.get(session)).data();
      const now = Date.now();
      const requests = ((current?.requests ?? []) as number[]).filter((time) => time > now - 15 * minute);
      if (requests.length >= 5 || requests.some((time) => time > now - minute)) {
        throw new Error("Request limit reached");
      }
      tx.set(session, {
        requests: [...requests, now], attempts: 0, expiresAt: new Date(now + 10 * minute),
        proof: digest(JSON.stringify([token, phone, code])),
      });
    });
    await sendInvoiceCode(phone, code);
    return sent;
  }

  if (verifying) {
    const accessToken = crypto.randomBytes(24).toString("base64url");
    const expiresAt = new Date(Date.now() + 15 * minute);
    const accepted = await db.runTransaction(async (tx) => {
      const current = (await tx.get(session)).data();
      if (!current?.proof || current.attempts >= 5 || current.expiresAt.toMillis() <= Date.now()) return false;
      if (current.proof !== digest(JSON.stringify([token, phone, input.otp]))) {
        tx.update(session, { attempts: current.attempts + 1 });
        return false;
      }
      tx.set(session, { requests: current.requests, access: digest(accessToken), expiresAt });
      return true;
    });
    if (!accepted) throw new Error("Invalid or expired code");
    return { accessToken, expiresAt: expiresAt.toISOString() };
  }

  const grant = (await session.get()).data();
  if (!grant?.access || grant.access !== digest(input.accessToken!) || grant.expiresAt.toMillis() <= Date.now()) {
    throw new Error("Access expired");
  }
  const itemFields = ["product_name", "hsn_code", "unit", "quantity", "unit_price",
    "discount_amount", "gst_rate", "tax_amount", "line_total"];
  const [invoice, business, items] = await Promise.all([
    invoiceRef.get(),
    db.collection("businesses").doc(encodeURIComponent(link.business_id)).get(),
    db.collection("sales_items").where("invoice_id", "==", link.invoice_id)
      .select("business_id", ...itemFields).get(),
  ]);
  const row = invoice.data();
  if (!row || row.business_id !== link.business_id) throw new Error("Invalid invoice");
  const project = (data: Record<string, unknown>, fields: string[]) =>
    Object.fromEntries(fields.map((key) => [key, data[key] ?? null]));
  return { details: {
    invoice: project(row, [
      "invoice_no", "invoice_date", "customer_name", "customer_gstin", "subtotal", "discount_amount",
      "cgst_amount", "sgst_amount", "igst_amount", "tax_amount", "shipping_charges", "total_amount",
      "paid_amount", "balance_due", "payment_status", "status",
    ]),
    business: project(business.data() ?? {}, ["name", "gstin", "address", "phone", "email"]),
    items: items.docs.filter((doc) => doc.data().business_id === link.business_id)
      .map((doc) => project(doc.data(), itemFields)),
  } };
}
