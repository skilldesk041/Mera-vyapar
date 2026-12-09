import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextResponse } from "next/server";
import {
  createSession,
  setSessionCookie,
  verifyPassword,
} from "@/lib/auth";
import { getDb, hydrateDbFromFirestore } from "@/lib/db";
import { recordAuditEvent } from "@/lib/audit-service";

async function _POST(req: Request) {
  try {
    const body = (await req.json()) as { email?: string; password?: string };
    const email = body.email?.trim().toLowerCase();
    const password = body.password ?? "";

    if (!email || !password) {
      return NextResponse.json(
        { error: "Email and password are required." },
        { status: 400 }
      );
    }

    await hydrateDbFromFirestore();
    const db = getDb();
    const user = db
      .prepare("SELECT id, name, email, password_hash FROM users WHERE email = ?")
      .get(email) as
      | { id: string; name: string; email: string; password_hash: string }
      | undefined;

    if (!user || !verifyPassword(password, user.password_hash)) {
      return NextResponse.json(
        { error: "Invalid email or password." },
        { status: 401 }
      );
    }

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

    const membership = memberships.find((m) => m.is_active === 1);

    if (!membership) {
      return NextResponse.json(
        {
          error:
            memberships.length > 0
              ? "Your workspace access has been suspended or deactivated. Contact your business owner."
              : "No active business found for this account.",
        },
        { status: 403 }
      );
    }

    const sessionId = createSession(user.id, membership.business_id);
    await setSessionCookie(sessionId);

    recordAuditEvent(db, {
      businessId: membership.business_id,
      userId: user.id,
      userName: user.name,
      module: "security",
      actionType: "Login Successful",
      entityType: "user",
      entityId: user.id,
      description: `${user.name} signed in`,
      status: "success",
    });

    return NextResponse.json({ ok: true, redirectTo: "/dashboard" });
  } catch {
    return NextResponse.json(
      { error: "Unable to sign in right now." },
      { status: 500 }
    );
  }
}

export const POST = withTelemetry(_POST);
