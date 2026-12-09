import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextRequest, NextResponse } from "next/server";
import { hydrateDbFromFirestore, syncDbToFirestore } from "@/lib/db";
import {
  getRazorpayConfigForAdmin,
  getSuperAdminSession,
  listPlatformBusinessesAndPayments,
  saveRazorpayConfig,
  testRazorpayConnection,
} from "@/lib/su-service";

async function _GET() {
  const su = await getSuperAdminSession();
  if (!su) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await hydrateDbFromFirestore();

  const razorpay = getRazorpayConfigForAdmin();
  const data = listPlatformBusinessesAndPayments();
  return NextResponse.json({
    adminEmail: su.email,
    razorpay,
    ...data,
  });
}

async function _POST(req: NextRequest) {
  const su = await getSuperAdminSession();
  if (!su) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await hydrateDbFromFirestore();

  try {
    const body = (await req.json()) as {
      action?: string;
      keyId?: string;
      keySecret?: string;
      webhookSecret?: string;
    };

    if (body.action === "save_razorpay") {
      const razorpay = saveRazorpayConfig({
        keyId: String(body.keyId || ""),
        keySecret: body.keySecret !== undefined ? String(body.keySecret) : undefined,
        webhookSecret:
          body.webhookSecret !== undefined ? String(body.webhookSecret) : undefined,
      });
      await syncDbToFirestore();
      return NextResponse.json({ success: true, razorpay });
    }

    if (body.action === "test_razorpay") {
      const test = await testRazorpayConnection();
      return NextResponse.json({ success: true, test });
    }

    return NextResponse.json({ error: "Unsupported Super Admin action." }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Operation failed." },
      { status: 400 }
    );
  }
}

export const GET = withTelemetry(_GET);
export const POST = withTelemetry(_POST);
