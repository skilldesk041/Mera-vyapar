import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { FirestoreUnavailableError, shouldAutoSyncFirestore } from "@/lib/firestore-sync";
import { getFirestoreDb } from "@/lib/firestore-admin";
import { NextRequest, NextResponse } from "next/server";
import { hydrateDbFromFirestore, syncDbToFirestore } from "@/lib/db";
import {
  verifyRazorpayWebhookSignature,
  handleRazorpayWebhook,
  RazorpayConfigError,
} from "@/lib/billing-service";

async function _POST(req: NextRequest) {
  try {
    const signature = req.headers.get("x-razorpay-signature") || "";
    if (!/^[a-f0-9]{64}$/.test(signature)) {
      return NextResponse.json({ error: "Invalid webhook signature." }, { status: 400 });
    }
    const rawBody = await req.text();
    if (!rawBody) return NextResponse.json({ error: "Empty webhook." }, { status: 400 });
    // A cold instance only needs the signing secret to reject invalid deliveries.
    if (shouldAutoSyncFirestore() && !globalThis.__mvFirestoreHydrated) {
      const settings = await getFirestoreDb().collection("platform_settings")
        .doc("razorpay_webhook_secret").get();
      const secret = String(settings.data()?.value || process.env.RAZORPAY_WEBHOOK_SECRET || "").trim();
      if (!secret) return NextResponse.json({ error: "Webhook not configured." }, { status: 503 });
      if (!verifyRazorpayWebhookSignature(rawBody, signature, secret)) {
        return NextResponse.json({ error: "Invalid webhook signature." }, { status: 400 });
      }
    }
    await hydrateDbFromFirestore();
    const res = handleRazorpayWebhook(rawBody, signature);
    await syncDbToFirestore();
    return NextResponse.json(res);
  } catch (err) {
    if (err instanceof FirestoreUnavailableError) throw err;
    if (err instanceof RazorpayConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Webhook verification failed." },
      { status: 400 }
    );
  }
}

export const POST = withTelemetry(_POST);
