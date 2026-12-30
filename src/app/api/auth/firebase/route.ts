import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { createSession, hashPassword, setSessionCookie } from "@/lib/auth";
import { initializeBusinessAccounting } from "@/lib/accounting-engine";
import { recordAuditEvent } from "@/lib/audit-service";
import { getDb, hydrateDbFromFirestore } from "@/lib/db";
import { verifyFirebaseIdToken } from "@/lib/firebase-admin";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

async function _POST(req: Request) {
  const requestId = `req_${crypto.randomUUID().slice(0, 8)}`;
  const ip = getClientIp(req);
  const rl = checkRateLimit(`fb_auth:${ip}`, 25, 5 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many authentication attempts. Please wait a few minutes." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec), "X-Request-Id": requestId } }
    );
  }

  try {
    const body = (await req.json()) as {
      idToken?: string;
      name?: string;
      phone?: string;
      businessName?: string;
      businessType?: string;
      businessPhone?: string;
      businessEmail?: string;
      address?: string;
      state?: string;
      pincode?: string;
      plan?: string;
      rememberMe?: boolean;
    };

    const idToken = body.idToken?.trim();
    if (!idToken) {
      return NextResponse.json(
        { error: "Firebase ID token is required." },
        { status: 400, headers: { "X-Request-Id": requestId } }
      );
    }

    let decoded;
    try {
      decoded = await verifyFirebaseIdToken(idToken);
    } catch (tokenErr) {
      const msg = tokenErr instanceof Error ? tokenErr.message : "Invalid Firebase token";
      console.error(`[auth/firebase][${requestId}] token verification failed:`, msg);
      return NextResponse.json(
        { error: "Invalid or expired Firebase authentication token." },
        { status: 401, headers: { "X-Request-Id": requestId } }
      );
    }
    if (!decoded.email) {
      return NextResponse.json(
        { error: "Verified Firebase account does not include an email." },
        { status: 400, headers: { "X-Request-Id": requestId } }
      );
    }

    const email = decoded.email.toLowerCase();
    const firebaseUserId = `fb_${decoded.uid}`;
    if (process.env.NODE_ENV === "production" && email === "demo@meravyapar.in") {
      return NextResponse.json({ error: "Demo access is disabled." }, { status: 403 });
    }
    const displayName =
      body.name?.trim() ||
      (typeof decoded.name === "string" ? decoded.name.trim() : "") ||
      email.split("@")[0] ||
      "Business Owner";

    await hydrateDbFromFirestore();
    const db = getDb();
    let user = db
      .prepare("SELECT id, name, email FROM users WHERE email = ?")
      .get(email) as { id: string; name: string; email: string } | undefined;

    // Linking an existing local account requires proof of email ownership.
    if (user && user.id !== firebaseUserId && decoded.email_verified !== true) {
      return NextResponse.json({ error: "Verify your email before linking this account." }, { status: 403 });
    }

    let businessId: string | undefined;
    let isNewUser = false;

    if (!user) {
      isNewUser = true;
      const userId = firebaseUserId;
      businessId = `biz_${crypto.randomUUID()}`;
      const memberId = `mem_${crypto.randomUUID()}`;
      const bizName = body.businessName?.trim() || `${displayName}'s Business`;
      const plan = "free";

      db.exec("BEGIN");
      try {
        db.prepare(
          "INSERT INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?)"
        ).run(userId, displayName, email, hashPassword(crypto.randomUUID()));

        db.prepare(
          `INSERT INTO businesses (
             id, name, plan, owner_name, business_type, phone, email, address, state, pincode
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          businessId,
          bizName,
          plan,
          displayName,
          body.businessType?.trim() || "retail",
          body.businessPhone?.trim() || body.phone?.trim() || null,
          body.businessEmail?.trim() || email,
          body.address?.trim() || null,
          body.state?.trim() || null,
          body.pincode?.trim() || null
        );

        db.prepare(
          "INSERT INTO business_members (id, business_id, user_id, role, is_active) VALUES (?, ?, ?, 'owner', 1)"
        ).run(memberId, businessId, userId);

        initializeBusinessAccounting(db, businessId);

        db.prepare(
          "INSERT INTO notifications (id, business_id, title, message, category) VALUES (?, ?, ?, ?, 'info')"
        ).run(
          `not_${crypto.randomUUID()}`,
          businessId,
          "Workspace Ready",
          `Welcome to ${bizName}. Complete your business setup or create your first invoice.`
        );
        db.exec("COMMIT");
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }

      user = { id: userId, name: displayName, email };
    } else {
      const memberships = db
        .prepare(
          `SELECT m.business_id, COALESCE(m.is_active, 1) as is_active
           FROM business_members m
           JOIN businesses b ON b.id = m.business_id
           LEFT JOIN company_branches cb ON cb.shop_business_id = b.id
           WHERE m.user_id = ?
             AND (COALESCE(b.account_model, 'standalone') != 'company_shop' OR COALESCE(cb.status, 'inactive') = 'active')
           ORDER BY m.rowid ASC`
        )
        .all(user.id) as Array<{ business_id: string; is_active: number }>;

      const activeMembership = memberships.find((m) => m.is_active === 1);
      if (memberships.length > 0 && !activeMembership) {
        return NextResponse.json(
          { error: "Your workspace access has been suspended or deactivated. Contact your business owner." },
          { status: 403, headers: { "X-Request-Id": requestId } }
        );
      }
      businessId = activeMembership?.business_id;
    }

    if (!businessId) {
      return NextResponse.json(
        { error: "No business workspace linked to this account.", redirectTo: "/onboarding" },
        { status: 403, headers: { "X-Request-Id": requestId } }
      );
    }

    const sessionId = createSession(user.id, businessId);
    await setSessionCookie(sessionId, body.rememberMe ?? true);

    recordAuditEvent(db, {
      businessId,
      userId: user.id,
      userName: user.name,
      userRole: "owner",
      module: "security",
      actionType: isNewUser ? "Firebase Account Registered" : "Firebase Login Successful",
      entityType: "session",
      entityId: sessionId,
      description: `${user.email} authenticated via Firebase (${requestId})`,
    });

    return NextResponse.json(
      {
        ok: true,
        isNewUser,
        redirectTo: isNewUser && !body.businessName?.trim() ? "/onboarding" : "/dashboard",
      },
      { headers: { "X-Request-Id": requestId, "Cache-Control": "no-store, private" } }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Authentication failed";
    console.error(`[auth/firebase][${requestId}]`, msg);
    return NextResponse.json(
      { error: "Unable to complete sign-in on server. Please try again." },
      { status: 500, headers: { "X-Request-Id": requestId } }
    );
  }
}

export const POST = withTelemetry(_POST);
