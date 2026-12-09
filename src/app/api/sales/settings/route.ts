import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import { getDb, withFirestoreFlush } from "@/lib/db";

async function _PATCH(req: Request) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (
    !assertPermission(ctx, "sales:manage_payments") &&
    !assertPermission(ctx, "settings:manage")
  ) {
    return NextResponse.json({ error: "Permission denied." }, { status: 403 });
  }

  const body = (await req.json()) as {
    enabledPaymentMethods?: string[];
    favoritePaymentMethods?: string[];
    roundOffEnabled?: boolean;
  };

  const methods = Array.isArray(body.enabledPaymentMethods)
    ? Array.from(
        new Set(
          body.enabledPaymentMethods
            .map((m) => String(m).trim())
            .filter((m) => m.length > 0 && m.length <= 40)
        )
      )
    : undefined;

  if (methods && methods.length === 0) {
    return NextResponse.json(
      { error: "At least one payment method must remain enabled." },
      { status: 400 }
    );
  }

  const favorites = Array.isArray(body.favoritePaymentMethods)
    ? Array.from(
        new Set(
          body.favoritePaymentMethods
            .map((m) => String(m).trim())
            .filter((m) => m.length > 0 && (!methods || methods.includes(m)))
        )
      )
    : undefined;

  const db = getDb();
  if (methods) {
    db.prepare(
      "UPDATE businesses SET enabled_payment_methods = ? WHERE id = ?"
    ).run(JSON.stringify(methods), ctx.activeBusiness.id);
  }
  if (favorites !== undefined) {
    db.prepare(
      "UPDATE businesses SET favorite_payment_methods = ? WHERE id = ?"
    ).run(JSON.stringify(favorites), ctx.activeBusiness.id);
  }
  if (typeof body.roundOffEnabled === "boolean") {
    db.prepare(
      "UPDATE businesses SET round_off_enabled = ? WHERE id = ?"
    ).run(body.roundOffEnabled ? 1 : 0, ctx.activeBusiness.id);
  }

  return NextResponse.json({ ok: true });
  });
}

export const PATCH = withTelemetry(_PATCH);
