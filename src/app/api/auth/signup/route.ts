import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { createSession, hashPassword, setSessionCookie } from "@/lib/auth";
import { initializeBusinessAccounting } from "@/lib/accounting-engine";
import { recordAuditEvent } from "@/lib/audit-service";
import { getDb, hydrateDbFromFirestore } from "@/lib/db";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

async function _POST(req: Request) {
  const requestId = `req_${crypto.randomUUID().slice(0, 8)}`;
  const rl = checkRateLimit(`signup:${getClientIp(req)}`, 15, 10 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many signup attempts. Please try again later." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec), "X-Request-Id": requestId } }
    );
  }

  try {
    const body = (await req.json()) as {
      name?: string;
      businessName?: string;
      businessType?: string;
      email?: string;
      phone?: string;
      businessPhone?: string;
      businessEmail?: string;
      address?: string;
      state?: string;
      pincode?: string;
      password?: string;
      plan?: string;
    };

    const name = body.name?.trim();
    const businessName = body.businessName?.trim();
    const email = body.email?.trim().toLowerCase();
    const password = body.password ?? "";
    const plan = body.plan === "pro" ? "pro" : "free";

    if (!name || !businessName || !email || password.length < 6) {
      return NextResponse.json(
        {
          error:
            "Name, business name, valid email, and password (min 6 characters) are required.",
        },
        { status: 400, headers: { "X-Request-Id": requestId } }
      );
    }

    if (body.pincode && !/^\d{6}$/.test(body.pincode.trim())) {
      return NextResponse.json(
        { error: "PIN code must be 6 digits." },
        { status: 400, headers: { "X-Request-Id": requestId } }
      );
    }

    await hydrateDbFromFirestore();
    const db = getDb();
    const existing = db
      .prepare("SELECT id FROM users WHERE email = ?")
      .get(email);
    if (existing) {
      return NextResponse.json(
        { error: "An account with this email already exists." },
        { status: 409, headers: { "X-Request-Id": requestId } }
      );
    }

    const userId = `usr_${crypto.randomUUID()}`;
    const businessId = `biz_${crypto.randomUUID()}`;
    const memberId = `mem_${crypto.randomUUID()}`;

    db.exec("BEGIN");
    try {
      db.prepare(
        "INSERT INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?)"
      ).run(userId, name, email, hashPassword(password));

      db.prepare(
        `INSERT INTO businesses (
           id, name, plan, owner_name, business_type, phone, email, address, state, pincode
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        businessId,
        businessName,
        plan,
        name,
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
        `Welcome to ${businessName}. Add your first product or create a bill to get started.`
      );
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }

    const sessionId = createSession(userId, businessId);
    await setSessionCookie(sessionId, true);

    recordAuditEvent(db, {
      businessId,
      userId,
      userName: name,
      userRole: "owner",
      module: "security",
      actionType: "Account Registered",
      entityType: "business",
      entityId: businessId,
      description: `New business ${businessName} registered (${requestId})`,
    });

    return NextResponse.json(
      { ok: true, redirectTo: "/dashboard" },
      { headers: { "X-Request-Id": requestId } }
    );
  } catch (err) {
    console.error(`[auth/signup][${requestId}]`, err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: "Failed to create account." },
      { status: 500, headers: { "X-Request-Id": requestId } }
    );
  }
}

export const POST = withTelemetry(_POST);
