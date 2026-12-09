import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import {
  clearSuperAdminCookie,
  setSuperAdminCookie,
  verifySuperAdminPin,
  verifySuperAdminStep1,
} from "@/lib/su-service";

async function _POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const rl = checkRateLimit(`su:auth:${ip}`, 15, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many Super Admin attempts. Please wait a minute." },
        { status: 429 }
      );
    }

    const body = (await req.json()) as {
      action?: string;
      email?: string;
      password?: string;
      challengeToken?: string;
      pin?: string;
    };

    if (body.action === "logout") {
      await clearSuperAdminCookie();
      return NextResponse.json({ success: true });
    }

    if (body.action === "step1") {
      const challengeToken = verifySuperAdminStep1(
        String(body.email || ""),
        String(body.password || "")
      );
      return NextResponse.json({ success: true, challengeToken });
    }

    if (body.action === "verify_pin") {
      const sessionToken = verifySuperAdminPin(
        String(body.challengeToken || ""),
        String(body.pin || "")
      );
      await setSuperAdminCookie(sessionToken);
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: "Invalid Super Admin auth action." }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Authentication failed." },
      { status: 401 }
    );
  }
}

export const POST = withTelemetry(_POST);
