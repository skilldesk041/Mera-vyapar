import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { withFirestoreFlush } from "@/lib/db";
import { NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import { recordCustomerPayment } from "@/lib/customer-service";
import type { PaymentMethod } from "@/lib/sales-service";

async function _POST(req: Request) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (
    !assertPermission(ctx, "customers:manage") &&
    !assertPermission(ctx, "sales:manage_payments")
  ) {
    return NextResponse.json({ error: "Permission denied." }, { status: 403 });
  }

  try {
    const body = (await req.json()) as {
      customerId?: string;
      amount?: number;
      paymentMethod?: PaymentMethod;
      paymentDate?: string;
      depositAccount?: string;
      referenceNo?: string;
      notes?: string;
      allocations?: Array<{ invoiceId: string; amount: number }>;
      idempotencyKey?: string;
    };

    if (!body.customerId) {
      return NextResponse.json({ error: "customerId is required." }, { status: 400 });
    }

    const res = recordCustomerPayment(
      ctx.activeBusiness.id,
      ctx.user.id,
      ctx.user.name,
      {
        customerId: body.customerId,
        amount: Number(body.amount ?? 0),
        paymentMethod: body.paymentMethod ?? "cash",
        paymentDate: body.paymentDate,
        depositAccount: body.depositAccount,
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
