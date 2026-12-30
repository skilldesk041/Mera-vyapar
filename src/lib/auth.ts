import crypto from "node:crypto";
import { cache } from "react";
import { setTelemetryActor } from "./telemetry/context";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getDb, hydrateDbFromFirestore, syncDbToFirestore } from "./db";
import { checkRemoteSession, shouldAutoSyncFirestore } from "./firestore-sync";
import {
  type BusinessRole,
  type Permission,
  hasPermission,
} from "./permissions";

export const SESSION_COOKIE_NAME = "mv_session";
const SESSION_DAYS = 7;

declare global {
  var __mvDevSessionSecret: string | undefined;
}

export function getSessionSigningSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 32) {
    return envSecret;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "SESSION_SECRET environment variable is required (minimum 32 characters) in production."
    );
  }
  if (!globalThis.__mvDevSessionSecret) {
    globalThis.__mvDevSessionSecret = crypto.randomBytes(32).toString("hex");
  }
  return envSecret || globalThis.__mvDevSessionSecret;
}

export function buildSessionCookieOptions(isHttps: boolean, maxAgeSeconds: number, origin = "") {
  const isLocalHttp =
    origin.startsWith("http://localhost") || origin.startsWith("http://127.0.0.1");
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure: isHttps || (process.env.NODE_ENV === "production" && !isLocalHttp),
    maxAge: maxAgeSeconds,
  };
}

interface SignedSessionPayload {
  sid: string;
  uid: string;
  un: string;
  ue: string;
  bid: string;
  bn: string;
  role: BusinessRole;
  cur: string;
  exp: number;
}

export function signSessionToken(payload: SignedSessionPayload): string {
  const b64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSessionSigningSecret())
    .update(b64)
    .digest("base64url");
  return `${payload.sid}.${b64}.${sig}`;
}

export function verifySignedSessionToken(rawCookie: string): SignedSessionPayload | null {
  const parts = rawCookie.split(".");
  if (parts.length !== 3) return null;
  const [sid, b64, sig] = parts;
  const expected = crypto
    .createHmac("sha256", getSessionSigningSecret())
    .update(b64)
    .digest("base64url");
  const bufA = Buffer.from(sig, "utf8");
  const bufB = Buffer.from(expected, "utf8");
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    return null;
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(b64, "base64url").toString("utf8")
    ) as SignedSessionPayload;
    if (!parsed || parsed.sid !== sid || !Number.isFinite(parsed.exp) || Date.now() >= parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export interface BusinessSummaryInfo {
  id: string;
  name: string;
  gstin: string | null;
  plan: string;
  currency: string;
  allow_negative_stock: number;
  subscription_plan: string;
  subscription_status: string;
  trial_ends_at: string | null;
  plan_expires_at: string | null;
  role: BusinessRole;
}

export interface SessionContext {
  sessionId: string;
  user: {
    id: string;
    name: string;
    email: string;
  };
  activeBusiness: BusinessSummaryInfo;
  businesses: BusinessSummaryInfo[];
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, key] = storedHash.split(":");
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, "hex");
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function createSession(userId: string, activeBusinessId: string): string {
  const db = getDb();
  if (process.env.NODE_ENV === "production" && userId === "usr_demo_owner") {
    throw new Error("Demo access is disabled.");
  }
  const sessionId = `ses_${crypto.randomUUID()}`;
  const expiresAt = new Date(
    Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000
  ).toISOString();

  db.prepare(
    "INSERT INTO sessions (id, user_id, active_business_id, expires_at) VALUES (?, ?, ?, ?)"
  ).run(sessionId, userId, activeBusinessId, expiresAt);

  return sessionId;
}

export async function setSessionCookie(sessionId: string, rememberMe = true) {
  const cookieStore = await cookies();
  const h = await headers();
  const proto = h.get("x-forwarded-proto") || "";
  const origin = h.get("origin") || h.get("referer") || "";
  const isHttps = proto === "https" || origin.startsWith("https://");
  const maxAge = rememberMe ? 30 * 24 * 60 * 60 : SESSION_DAYS * 24 * 60 * 60;

  const db = getDb();
  const row = db
    .prepare(
      `SELECT s.id as sid, s.user_id as uid, u.name as un, u.email as ue,
              s.active_business_id as bid, b.name as bn,
              COALESCE(b.currency, 'INR') as cur,
              m.role as role
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       JOIN businesses b ON b.id = s.active_business_id
       JOIN business_members m ON m.business_id = b.id AND m.user_id = u.id AND COALESCE(m.is_active, 1) = 1
       WHERE s.id = ? AND COALESCE(b.verification_status, 'verified') NOT IN ('suspended', 'rejected')`
    )
    .get(sessionId) as
    | {
        sid: string;
        uid: string;
        un: string;
        ue: string;
        bid: string;
        bn: string;
        cur: string;
        role: BusinessRole;
      }
    | undefined;

  if (!row) {
    throw new Error("Cannot issue session cookie for inactive or non-existent membership.");
  }

  const cookieValue = signSessionToken({
    ...row,
    exp: Date.now() + maxAge * 1000,
  });

  await syncDbToFirestore();
  cookieStore.set(
    SESSION_COOKIE_NAME,
    cookieValue,
    buildSessionCookieOptions(isHttps, maxAge, origin)
  );
}

export async function clearSessionCookie() {
  const cookieStore = await cookies();
  const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const sessionId = raw && verifySignedSessionToken(raw)?.sid;
  cookieStore.delete(SESSION_COOKIE_NAME);
  if (sessionId) {
    await hydrateDbFromFirestore();
    const db = getDb();
    db.prepare("DELETE FROM sessions WHERE id = ?").run(sessionId);
    await syncDbToFirestore();
  }
}

const checkSessionForRender = cache(checkRemoteSession);

export async function getSessionContext(): Promise<SessionContext | null> {
  const cookieStore = await cookies();
  const rawCookie = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!rawCookie) return null;

  const verified = verifySignedSessionToken(rawCookie);
  if (!verified) return null;

  const warmInstance = globalThis.__mvFirestoreHydrated;
  await hydrateDbFromFirestore();
  const sessionId = verified.sid;
  const db = getDb();
  const row = db
    .prepare(
      `SELECT s.id as session_id, s.active_business_id, s.expires_at,
              u.id as user_id, u.name as user_name, u.email as user_email
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.id = ?`
    )
    .get(sessionId) as
    | {
        session_id: string;
        active_business_id: string;
        expires_at: string;
        user_id: string;
        user_name: string;
        user_email: string;
      }
    | undefined;

  if (!row || row.user_id !== verified.uid || row.active_business_id !== verified.bid) return null;
  if (process.env.NODE_ENV === "production" && row.user_id === "usr_demo_owner") return null;
  if (!Number.isFinite(Date.parse(row.expires_at)) || Date.parse(row.expires_at) <= Date.now()) {
    db.prepare("DELETE FROM sessions WHERE id = ?").run(sessionId);
    return null;
  }

  const memberships = db
    .prepare(
      `SELECT m.id AS member_id, b.id, b.name, b.gstin, b.plan,
              COALESCE(b.currency, 'INR') as currency,
              COALESCE(b.allow_negative_stock, 0) as allow_negative_stock,
              COALESCE(b.subscription_plan, 'none') as subscription_plan,
              COALESCE(b.subscription_status, 'pending') as subscription_status,
              b.trial_ends_at,
              b.plan_expires_at,
              m.role
       FROM business_members m
       JOIN businesses b ON b.id = m.business_id
       LEFT JOIN company_branches cb ON cb.shop_business_id = b.id
       WHERE m.user_id = ?
         AND COALESCE(m.is_active, 1) = 1
         AND COALESCE(b.verification_status, 'verified') NOT IN ('suspended', 'rejected')
         AND (COALESCE(b.account_model, 'standalone') != 'company_shop' OR COALESCE(cb.status, 'inactive') = 'active')
       ORDER BY b.created_at ASC`
    )
    .all(row.user_id) as Array<BusinessSummaryInfo & { member_id: string }>;

  let activeBusiness: BusinessSummaryInfo | undefined;
  const businesses: BusinessSummaryInfo[] = [];
  for (const { member_id: membershipId, ...summary } of memberships) {
    const business = Object.freeze(summary);
    if (business.id === row.active_business_id) {
      if (warmInstance && shouldAutoSyncFirestore() && (process.env.VERCEL || process.env.NODE_ENV === "production")) {
        const valid = await checkSessionForRender(sessionId, row.user_id, business.id, membershipId, business.role);
        if (!valid) return null;
      }
      activeBusiness = business;
    }
    businesses.push(business);
  }
  if (!activeBusiness) return null;

  setTelemetryActor({
    userId: row.user_id,
    businessId: activeBusiness.id,
    userRole: activeBusiness.role,
    sessionId: row.session_id,
    authResult: "authenticated",
    tenantIsolationResult: "verified",
  });

  return Object.freeze({
    sessionId: row.session_id,
    user: Object.freeze({
      id: row.user_id,
      name: row.user_name,
      email: row.user_email,
    }),
    activeBusiness,
    businesses: Object.freeze(businesses) as BusinessSummaryInfo[],
  });
}

export async function requireSession(): Promise<SessionContext> {
  await connection();
  const ctx = await getSessionContext();
  if (!ctx) {
    redirect("/login");
  }
  return ctx;
}

export function assertPermission(
  ctx: SessionContext,
  permission: Permission
): boolean {
  return hasPermission(ctx.activeBusiness.role, permission);
}

/**
 * Centralized server-side tenant & permission resolution for API routes.
 * Never trusts client-supplied businessId, shopId, or role.
 */
export async function resolveTenantAuth(
  required?: Permission | Permission[]
): Promise<
  | { ok: true; ctx: SessionContext }
  | { ok: false; status: 401 | 403; error: string }
> {
  const ctx = await getSessionContext();
  if (!ctx) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }
  if (required) {
    const perms = Array.isArray(required) ? required : [required];
    const allowed = perms.some((p) => assertPermission(ctx, p));
    if (!allowed) {
      return { ok: false, status: 403, error: "Forbidden" };
    }
  }
  return { ok: true, ctx };
}
