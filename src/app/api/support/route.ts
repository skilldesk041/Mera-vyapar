import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getFirestoreDb } from "@/lib/firestore-admin";
import { shouldAutoSyncFirestore } from "@/lib/firestore-sync";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

async function _POST(req: Request) {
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

    const id = `qry_${crypto.randomUUID()}`;
    const queryNo = `QRY-${crypto.randomBytes(8).toString("hex").toUpperCase()}`;

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || name.length > 120 || email.length > 254 ||
        (phone?.length ?? 0) > 30 || subject.length > 200 || message.length > 5000) {
      return NextResponse.json({ error: "Invalid contact details or message length." }, { status: 400 });
    }

    if (shouldAutoSyncFirestore()) {
      const timestamp = new Date().toISOString().slice(0, 19).replace("T", " ");
      await getFirestoreDb().collection("public_support_queries").doc(id).create({
        id, query_no: queryNo, name, email, phone, subject, message, status: "open",
        admin_note: null, created_at: timestamp, updated_at: timestamp,
      });
    } else {
      if (process.env.VERCEL && process.env.NODE_ENV === "production") {
        return NextResponse.json({ error: "Support unavailable." }, { status: 503 });
      }
      getDb().prepare(
        `INSERT INTO public_support_queries (id, query_no, name, email, phone, subject, message, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'open')`
      ).run(id, queryNo, name, email, phone, subject, message);
    }
    return NextResponse.json({ ok: true, id, queryNo }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Unable to submit your query. Please retry." },
      { status: 503 }
    );
  }
}

export const POST = withTelemetry(_POST);
