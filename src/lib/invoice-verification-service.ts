import crypto from "node:crypto";
import { getDb } from "./db";
import { recordAuditEvent } from "./audit-service";
import { roundMoney } from "./sales-calc";

function sha256(val: string): string {
  return crypto.createHash("sha256").update(val).digest("hex");
}

export function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
}

export function ensureInvoiceVerificationToken(businessId: string, invoiceId: string): string {
  const db = getDb();
  const existing = db
    .prepare(
      "SELECT token FROM invoice_verification_tokens WHERE business_id = ? AND invoice_id = ?"
    )
    .get(businessId, invoiceId) as { token: string } | undefined;
  if (existing) return existing.token;

  const token = crypto.randomBytes(24).toString("base64url");
  db.prepare(
    `INSERT INTO invoice_verification_tokens (id, business_id, invoice_id, token)
     VALUES (?, ?, ?, ?)`
  ).run(`ivt_${crypto.randomUUID()}`, businessId, invoiceId, token);
  return token;
}

export function revokeInvoiceVerificationToken(
  businessId: string,
  userId: string,
  userName: string,
  invoiceId: string,
  reason: string
) {
  const db = getDb();
  db.prepare(
    `UPDATE invoice_verification_tokens
     SET is_revoked = 1, revoked_reason = ?, revoked_at = datetime('now')
     WHERE business_id = ? AND invoice_id = ?`
  ).run(reason || "Revoked by issuer", businessId, invoiceId);

  recordAuditEvent(db, {
    businessId,
    userId,
    userName,
    module: "sales",
    actionType: "invoice_token_revoked",
    entityType: "sales_invoice",
    entityId: invoiceId,
    description: `Revoked public QR verification token: ${reason}`,
  });
}

export interface PublicVerificationSummary {
  valid: boolean;
  verificationStatus: "VERIFIED" | "CANCELLED" | "REVOKED" | "INVALID";
  message: string;
  token?: string;
  businessName?: string;
  businessGstin?: string | null;
  invoiceNo?: string;
  invoiceDate?: string;
  totalAmount?: number;
  invoiceStatus?: string;
}

export function getPublicInvoiceVerification(token: string): PublicVerificationSummary {
  if (!token || token.length < 16) {
    return {
      valid: false,
      verificationStatus: "INVALID",
      message: "Invalid or unrecognized verification token.",
    };
  }
  const db = getDb();
  const row = db
    .prepare(
      `SELECT t.is_revoked, t.revoked_reason,
              b.name as business_name, b.gstin as business_gstin,
              inv.invoice_no, inv.invoice_date, inv.total_amount, inv.status, inv.payment_status
       FROM invoice_verification_tokens t
       JOIN businesses b ON b.id = t.business_id
       JOIN sales_invoices inv ON inv.id = t.invoice_id
       WHERE t.token = ?`
    )
    .get(token) as Record<string, unknown> | undefined;

  return summarizeInvoice(token, row);
}

export function summarizeInvoice(token: string, row?: Record<string, unknown>): PublicVerificationSummary {
  if (!row) {
    return {
      valid: false,
      verificationStatus: "INVALID",
      message: "No invoice found for this verification token.",
    };
  }

  if (Number(row.is_revoked || 0) === 1) {
    return {
      valid: false,
      verificationStatus: "REVOKED",
      message: `Verification token has been revoked by the issuing business.`,
      token,
      businessName: String(row.business_name),
      invoiceNo: String(row.invoice_no),
      invoiceDate: String(row.invoice_date),
    };
  }

  if (String(row.status) === "cancelled") {
    return {
      valid: false,
      verificationStatus: "CANCELLED",
      message: "This invoice has been CANCELLED by the issuing business.",
      token,
      businessName: String(row.business_name),
      businessGstin: (row.business_gstin as string | null) ?? null,
      invoiceNo: String(row.invoice_no),
      invoiceDate: String(row.invoice_date),
      totalAmount: roundMoney(Number(row.total_amount || 0)),
      invoiceStatus: "cancelled",
    };
  }

  return {
    valid: true,
    verificationStatus: "VERIFIED",
    message: "This invoice is verified against the issuing business's records.",
    token,
    businessName: String(row.business_name),
    businessGstin: (row.business_gstin as string | null) ?? null,
    invoiceNo: String(row.invoice_no),
    invoiceDate: String(row.invoice_date),
    totalAmount: roundMoney(Number(row.total_amount || 0)),
    invoiceStatus: String(row.payment_status || row.status || "confirmed"),
  };
}

export function manualLookupPublicInvoice(
  invoiceNo: string,
  businessGstin: string
): PublicVerificationSummary {
  const cleanInv = invoiceNo.trim();
  const cleanGstin = businessGstin.trim().toUpperCase();
  if (!cleanInv || !cleanGstin) {
    return {
      valid: false,
      verificationStatus: "INVALID",
      message: "Both Invoice Number and Business GSTIN are required.",
    };
  }

  const db = getDb();
  const row = db
    .prepare(
      `SELECT inv.id as invoice_id, inv.business_id
       FROM sales_invoices inv
       JOIN businesses b ON b.id = inv.business_id
       WHERE UPPER(inv.invoice_no) = UPPER(?) AND UPPER(COALESCE(b.gstin, '')) = ?
       LIMIT 1`
    )
    .get(cleanInv, cleanGstin) as { invoice_id: string; business_id: string } | undefined;

  if (!row) {
    return {
      valid: false,
      verificationStatus: "INVALID",
      message: "No matching invoice found for the provided Invoice Number and GSTIN.",
    };
  }

  const token = ensureInvoiceVerificationToken(row.business_id, row.invoice_id);
  return getPublicInvoiceVerification(token);
}

export function requestInvoiceOtp(token: string, phone: string, deliver?: (phone: string, otp: string) => void): {
  sent: boolean;
  message: string;
  testOtp?: string;
} {
  const db = getDb();
  const tokenRow = db
    .prepare(
      `SELECT t.id as token_id, t.business_id, t.invoice_id, t.is_revoked,
              inv.customer_phone, c.phone as linked_phone
       FROM invoice_verification_tokens t
       JOIN sales_invoices inv ON inv.id = t.invoice_id
       LEFT JOIN customers c ON c.id = inv.customer_id
       WHERE t.token = ?`
    )
    .get(token) as Record<string, unknown> | undefined;

  const genericOk = {
    sent: true,
    message:
      "If the entered phone number matches the customer record on this invoice, an OTP has been issued.",
  };

  if (!tokenRow || Number(tokenRow.is_revoked || 0) === 1) {
    return genericOk;
  }

  // Rate limit: max 5 OTP requests in last 15 minutes per token
  const recentCount = (
    db
      .prepare(
        `SELECT COUNT(*) as cnt FROM invoice_otp_sessions
         WHERE token_id = ? AND created_at >= datetime('now', '-15 minutes')`
      )
      .get(String(tokenRow.token_id)) as { cnt: number }
  ).cnt;
  if (recentCount >= 5) {
    throw new Error("Too many OTP requests. Please try again after 15 minutes.");
  }

  const normInput = normalizePhone(phone);
  const normInv = normalizePhone(String(tokenRow.customer_phone || tokenRow.linked_phone || ""));

  // Anti-enumeration: do not reveal mismatch, simply do not create valid OTP if phone doesn't match
  if (!normInput || normInput.length < 10 || !normInv || normInput !== normInv) {
    return genericOk;
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const sessionId = `ios_${crypto.randomUUID()}`;
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  db.prepare(
    `INSERT INTO invoice_otp_sessions (
       id, token_id, business_id, invoice_id, phone_hash, otp_hash, otp_expires_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    sessionId,
    String(tokenRow.token_id),
    String(tokenRow.business_id),
    String(tokenRow.invoice_id),
    sha256(normInput),
    sha256(otp),
    expiresAt
  );

  if (deliver) deliver(normInput, otp);
  else if (process.env.NODE_ENV === "test") {
    return { ...genericOk, testOtp: otp };
  }

  return genericOk;
}

export function verifyInvoiceOtp(token: string, phone: string, otp: string) {
  const db = getDb();
  const normPhone = normalizePhone(phone);
  if (!normPhone || !otp.trim()) {
    throw new Error("Invalid phone number or OTP.");
  }

  const session = db
    .prepare(
      `SELECT s.*
       FROM invoice_otp_sessions s
       JOIN invoice_verification_tokens t ON t.id = s.token_id
       WHERE t.token = ? AND s.phone_hash = ? AND t.is_revoked = 0
       ORDER BY s.created_at DESC LIMIT 1`
    )
    .get(token, sha256(normPhone)) as Record<string, unknown> | undefined;

  if (!session || Number(session.verified) === 1) {
    throw new Error("Invalid or expired OTP.");
  }
  if (Number(session.attempts || 0) >= 5) {
    throw new Error("Maximum OTP attempts exceeded. Please request a new OTP.");
  }
  if (new Date(String(session.otp_expires_at)).getTime() < Date.now()) {
    throw new Error("OTP has expired. Please request a new one.");
  }

  const expected = Buffer.from(String(session.otp_hash), "hex");
  const actual = Buffer.from(sha256(otp.trim()), "hex");
  const match = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);

  if (!match) {
    db.prepare("UPDATE invoice_otp_sessions SET attempts = attempts + 1 WHERE id = ?").run(
      String(session.id)
    );
    throw new Error("Invalid or expired OTP.");
  }

  const accessToken = crypto.randomBytes(24).toString("base64url");
  const accessExpiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  const updated = db.prepare(
    `UPDATE invoice_otp_sessions
     SET verified = 1, access_token = ?, access_expires_at = ?
     WHERE id = ? AND verified = 0`
  ).run(accessToken, accessExpiresAt, String(session.id));

  if (updated.changes !== 1) throw new Error("Invalid or expired OTP.");
  return { accessToken, expiresAt: accessExpiresAt };
}

export function getAuthorizedInvoiceDetails(token: string, accessToken: string) {
  if (!token || !accessToken) {
    throw new Error("Authorization required.");
  }
  const db = getDb();
  const session = db
    .prepare(
      `SELECT s.invoice_id, s.business_id, s.access_expires_at, t.is_revoked
       FROM invoice_otp_sessions s
       JOIN invoice_verification_tokens t ON t.id = s.token_id
       WHERE t.token = ? AND s.access_token = ? AND s.verified = 1`
    )
    .get(token, accessToken) as Record<string, unknown> | undefined;

  if (!session || Number(session.is_revoked || 0) === 1) {
    throw new Error("Invalid or revoked access session.");
  }
  if (new Date(String(session.access_expires_at)).getTime() < Date.now()) {
    throw new Error("Temporary access has expired. Please verify OTP again.");
  }

  const inv = db
    .prepare(
      `SELECT invoice_no, invoice_date, customer_name, customer_gstin,
              subtotal, discount_amount, cgst_amount, sgst_amount, igst_amount, tax_amount,
              shipping_charges, total_amount, paid_amount, balance_due, payment_status, status
       FROM sales_invoices
       WHERE id = ? AND business_id = ?`
    )
    .get(String(session.invoice_id), String(session.business_id)) as Record<string, unknown> | undefined;

  if (!inv) throw new Error("Invoice not found.");

  // Explicitly project ONLY customer-facing item columns (NEVER cost_price or margin!)
  const items = db
    .prepare(
      `SELECT product_name, hsn_code, unit, quantity, unit_price, discount_amount, gst_rate, tax_amount, line_total
       FROM sales_items
       WHERE invoice_id = ? AND business_id = ?`
    )
    .all(String(session.invoice_id), String(session.business_id)) as Array<Record<string, unknown>>;

  const biz = db
    .prepare("SELECT name, gstin, address, phone, email FROM businesses WHERE id = ?")
    .get(String(session.business_id)) as Record<string, unknown> | undefined;

  return {
    invoice: inv,
    business: biz || null,
    items,
  };
}
