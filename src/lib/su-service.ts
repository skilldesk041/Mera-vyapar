import crypto from "node:crypto";
import { cookies, headers } from "next/headers";
import { buildSessionCookieOptions, getSessionSigningSecret } from "./auth";
import { getDb } from "./db";

const SU_SESSION_COOKIE = "mv_su_session";

function getSuCredentials() {
  const email = process.env.SUPERADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SUPERADMIN_PASSWORD;
  const pin = process.env.SUPERADMIN_SECRET_PIN;

  if (!email || !password || !pin) {
    throw new Error(
      "SUPERADMIN_EMAIL, SUPERADMIN_PASSWORD, and SUPERADMIN_SECRET_PIN are required for super-admin access."
    );
  }

  return {
    email,
    password,
    pin,
    signingSecret: getSessionSigningSecret(),
  };
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function signToken(payload: Record<string, unknown>, secret: string): string {
  const b64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(b64).digest("base64url");
  return `${b64}.${sig}`;
}

function verifyToken(
  token: string,
  secret: string
): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [b64, sig] = parts;
  const expected = crypto
    .createHmac("sha256", secret)
    .update(b64)
    .digest("base64url");
  if (!safeEqual(sig, expected)) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(b64, "base64url").toString("utf8")
    ) as Record<string, unknown>;
    if (typeof parsed.exp === "number" && Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function verifySuperAdminStep1(email: string, password: string): string {
  const creds = getSuCredentials();
  const normEmail = email.trim().toLowerCase();
  if (!safeEqual(normEmail, creds.email) || !safeEqual(password, creds.password)) {
    throw new Error("Invalid Super Admin email or password.");
  }
  return signToken(
    {
      kind: "su_challenge",
      email: normEmail,
      exp: Date.now() + 5 * 60 * 1000,
    },
    creds.signingSecret
  );
}

export function verifySuperAdminPin(challengeToken: string, pin: string): string {
  const creds = getSuCredentials();
  const payload = verifyToken(challengeToken, creds.signingSecret);
  if (!payload || payload.kind !== "su_challenge" || payload.email !== creds.email) {
    throw new Error("Challenge expired. Please sign in with email & password again.");
  }
  if (!safeEqual(pin.trim(), creds.pin)) {
    throw new Error("Invalid Secret PIN.");
  }
  return signToken(
    {
      kind: "su_session",
      email: payload.email,
      exp: Date.now() + 12 * 60 * 60 * 1000,
    },
    creds.signingSecret
  );
}

export async function setSuperAdminCookie(sessionToken: string) {
  const cookieStore = await cookies();
  const h = await headers();
  const proto = h.get("x-forwarded-proto") || "";
  const origin = h.get("origin") || h.get("referer") || "";
  const isHttps = proto === "https" || origin.startsWith("https://");

  cookieStore.set(
    SU_SESSION_COOKIE,
    sessionToken,
    buildSessionCookieOptions(isHttps, 12 * 60 * 60, origin)
  );
}

export async function clearSuperAdminCookie() {
  const cookieStore = await cookies();
  cookieStore.delete(SU_SESSION_COOKIE);
}

export async function getSuperAdminSession(): Promise<{ email: string } | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SU_SESSION_COOKIE)?.value;
  if (!token) return null;
  const creds = getSuCredentials();
  const payload = verifyToken(token, creds.signingSecret);
  if (!payload || payload.kind !== "su_session" || payload.email !== creds.email) return null;
  return { email: creds.email };
}

function maskSecret(val: string | undefined | null): string {
  if (!val) return "";
  if (val.length <= 8) return "••••••••";
  return `${val.slice(0, 6)}••••${val.slice(-4)}`;
}

export function getRazorpayCredentials(): {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
} {
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT key, value FROM platform_settings WHERE key IN ('razorpay_key_id', 'razorpay_key_secret', 'razorpay_webhook_secret')"
    )
    .all() as Array<{ key: string; value: string }>;
  const map = new Map(rows.map((r) => [r.key, r.value]));

  return {
    keyId: (map.get("razorpay_key_id") || process.env.RAZORPAY_KEY_ID || "").trim(),
    keySecret: (
      map.get("razorpay_key_secret") ||
      process.env.RAZORPAY_KEY_SECRET ||
      ""
    ).trim(),
    webhookSecret: (
      map.get("razorpay_webhook_secret") ||
      process.env.RAZORPAY_WEBHOOK_SECRET ||
      ""
    ).trim(),
  };
}

export function getRazorpayConfigForAdmin() {
  const creds = getRazorpayCredentials();
  return {
    keyId: creds.keyId,
    keySecretMasked: maskSecret(creds.keySecret),
    webhookSecretMasked: maskSecret(creds.webhookSecret),
    hasKeySecret: Boolean(creds.keySecret),
    hasWebhookSecret: Boolean(creds.webhookSecret),
    isConfigured: Boolean(creds.keyId && creds.keySecret),
  };
}

export function saveRazorpayConfig(input: {
  keyId: string;
  keySecret?: string;
  webhookSecret?: string;
}) {
  const db = getDb();
  const upsert = db.prepare(
    `INSERT INTO platform_settings (key, value, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
  );

  const keyId = input.keyId.trim();
  if (!keyId) {
    throw new Error("Razorpay Key ID is required.");
  }
  upsert.run("razorpay_key_id", keyId);

  if (input.keySecret !== undefined) {
    const sec = input.keySecret.trim();
    if (sec && !sec.includes("••••")) {
      upsert.run("razorpay_key_secret", sec);
    }
  }
  if (input.webhookSecret !== undefined) {
    const wh = input.webhookSecret.trim();
    if (wh && !wh.includes("••••")) {
      upsert.run("razorpay_webhook_secret", wh);
    }
  }

  return getRazorpayConfigForAdmin();
}

export async function testRazorpayConnection() {
  const creds = getRazorpayCredentials();
  if (!creds.keyId || !creds.keySecret) {
    throw new Error("Please save both Razorpay Key ID and Key Secret first.");
  }

  const authHeader = Buffer.from(`${creds.keyId}:${creds.keySecret}`).toString("base64");
  const res = await fetch("https://api.razorpay.com/v1/orders?count=1", {
    headers: { Authorization: `Basic ${authHeader}` },
    cache: "no-store",
  });

  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Razorpay API rejected credentials (${res.status}): ${txt}`);
  }

  return {
    connected: true,
    mode: creds.keyId.startsWith("rzp_live_") ? "live" : "test",
    message: "Razorpay API connection verified successfully!",
  };
}

export function listPlatformBusinessesAndPayments() {
  const db = getDb();
  const businesses = db
    .prepare(
      `SELECT id, name, owner_name, email, phone, account_model,
              COALESCE(subscription_plan, 'none') as subscription_plan,
              COALESCE(subscription_status, 'pending') as subscription_status,
              trial_ends_at, plan_expires_at, created_at
       FROM businesses
       ORDER BY created_at DESC LIMIT 100`
    )
    .all() as Array<Record<string, unknown>>;

  const payments = db
    .prepare(
      `SELECT sp.*, b.name as business_name
       FROM subscription_payments sp
       LEFT JOIN businesses b ON b.id = sp.business_id
       ORDER BY sp.created_at DESC LIMIT 100`
    )
    .all() as Array<Record<string, unknown>>;

  return {
    businesses: businesses.map((b) => ({ ...b })),
    payments: payments.map((p) => ({ ...p })),
  };
}
