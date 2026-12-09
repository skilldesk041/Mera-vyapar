import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getDb, withFirestoreFlush } from "@/lib/db";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

async function _POST(req: Request) {
  return withFirestoreFlush(async () => {
    const ip = getClientIp(req);
    const rl = checkRateLimit(`support:${ip}`, 10, 10 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many support submissions. Please wait a few minutes." },
        { status: 429 }
      );
    }

    try {
      const body = (await req.json()) as {
        name?: string;
        email?: string;
        phone?: string;
        subject?: string;
        message?: string;
      };

      const name = body.name?.trim() || "";
      const email = body.email?.trim().toLowerCase() || "";
      const phone = body.phone?.trim() || null;
      const subject = body.subject?.trim() || "Website Support Inquiry";
      const message = body.message?.trim() || "";

      if (!name || !email || !message) {
        return NextResponse.json(
          { error: "Name, email, and message are required." },
          { status: 400 }
        );
      }

      const db = getDb();
      const id = `qry_${crypto.randomUUID()}`;
      const queryNo = `QRY-${crypto.randomInt(10000, 99999)}`;

      db.prepare(
        `INSERT INTO public_support_queries (id, query_no, name, email, phone, subject, message, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'open')`
      ).run(id, queryNo, name, email, phone, subject, message);

      return NextResponse.json({ ok: true, id, queryNo }, { status: 201 });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Failed to submit query." },
        { status: 400 }
      );
    }
  });
}

export const POST = withTelemetry(_POST);
