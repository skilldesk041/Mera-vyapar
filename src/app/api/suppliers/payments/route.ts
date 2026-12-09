import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { withFirestoreFlush } from "@/lib/db";
import { NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import type { PaymentMethod } from "@/lib/sales-service";
import { recordSupplierPayment } from "@/lib/supplier-service";

async function _POST(req: Request) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (
    !assertPermission(ctx, "suppliers:manage") &&
    !assertPermission(ctx, "purchase:manage_payments")
  ) {
    return NextResponse.json({ error: "Permission denied." }, { status: 403 });
  }

  try {
    const body = (await req.json()) as {
      supplierId?: string;
      amount?: number;
      paymentMethod?: PaymentMethod;
      paymentDate?: string;
      sourceAccount?: string;
      referenceNo?: string;
      notes?: string;
      allocations?: Array<{ purchaseId: string; amount: number }>;
      idempotencyKey?: string;
    };

    if (!body.supplierId) {
      return NextResponse.json({ error: "supplierId is required." }, { status: 400 });
    }

    const res = recordSupplierPayment(
      ctx.activeBusiness.id,
      ctx.user.id,
      ctx.user.name,
      {
        supplierId: body.supplierId,
        amount: Number(body.amount ?? 0),
        paymentMethod: body.paymentMethod ?? "bank_transfer",
        paymentDate: body.paymentDate,
        sourceAccount: body.sourceAccount,
        referenceNo: body.referenceNo,
        notes: body.notes,
        allocations: body.allocations,
        idempotencyKey: body.idempotencyKey,
      }
    );

    return NextResponse.json({ ok: true, ...res }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Payment failed." },
      { status: 400 }
    );
  }
  });
}

export const POST = withTelemetry(_POST);
