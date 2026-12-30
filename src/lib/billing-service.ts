import crypto from "node:crypto";
import { recordAuditEvent } from "./audit-service";
import { getDb } from "./db";
import { getRazorpayCredentials } from "./su-service";
import {
  ensurePlatformCatalogSeeded,
  validateAndReserveCoupon,
} from "./su-control-service";

export type SubscriptionPlanId = "none" | "trial" | "starter_499" | "pro_999";
export type PaidPlanId = "starter_499" | "pro_999";
export type SubscriptionStatus = "pending" | "trialing" | "active" | "expired";

export interface PlanDefinition {
  id: Exclude<SubscriptionPlanId, "none">;
  name: string;
  priceInr: number;
  amountPaise: number;
  durationDays: number;
  gstAllowed: boolean;
  badge: string;
  description: string;
  features: string[];
}

export const SUBSCRIPTION_PLANS: Record<
  Exclude<SubscriptionPlanId, "none">,
  PlanDefinition
> = {
  trial: {
    id: "trial",
    name: "7-Day Free Trial",
    priceInr: 0,
    amountPaise: 0,
    durationDays: 7,
    gstAllowed: true,
    badge: "1 Week Free",
    description: "Try all Mera Vyapar billing, inventory, accounting & GST features free for 7 days.",
    features: [
      "Full Dashboard, Sales, Purchase & Inventory",
      "Double-Entry Accounts, Cash & Bank",
      "GST & Tax Reports included during trial",
      "Single-use 7-day trial per business",
    ],
  },
  starter_499: {
    id: "starter_499",
    name: "Starter Plan (Without GST)",
    priceInr: 499,
    amountPaise: 49900,
    durationDays: 30,
    gstAllowed: false,
    badge: "₹499 / month",
    description: "Ideal for non-GST retail shops, traders & service businesses.",
    features: [
      "Unlimited Non-GST Sales & Purchase Bills",
      "Inventory, Stock Ledger & Barcode Billing",
      "Customers, Suppliers & Payment Tracking",
      "Double-Entry Accounts, Cash/Bank & Transactions",
    ],
  },
  pro_999: {
    id: "pro_999",
    name: "Pro Plan (With GST & All Reports)",
    priceInr: 999,
    amountPaise: 99900,
    durationDays: 30,
    gstAllowed: true,
    badge: "₹999 / month",
    description: "Complete GST compliance, GSTR-1/3B, E-Invoice, Multi-Shop & PDF Exports.",
    features: [
      "Everything in Starter Plan",
      "Full GST Billing, CGST / SGST / IGST & HSN/SAC",
      "GSTR-1, GSTR-3B, ITC & GSTR-2B Reconciliation",
      "GST PDF Exports, E-Invoice/E-Way Bill & Company Admin",
    ],
  },
};

export class RazorpayConfigError extends Error {
  constructor(message = "Razorpay API keys (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured.") {
    super(message);
    this.name = "RazorpayConfigError";
  }
}

export interface SubscriptionState {
  plan: SubscriptionPlanId;
  status: SubscriptionStatus;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  planExpiresAt: string | null;
  trialDaysRemaining: number;
  trialEligible: boolean;
  gstAllowed: boolean;
  needsPlanSelection: boolean;
  isExpired: boolean;
}

export function getSubscriptionState(businessId: string): SubscriptionState {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT COALESCE(subscription_plan, 'none') as subscription_plan,
              COALESCE(subscription_status, 'pending') as subscription_status,
              trial_started_at, trial_ends_at, plan_expires_at
       FROM businesses WHERE id = ?`
    )
    .get(businessId) as
    | {
        subscription_plan: SubscriptionPlanId;
        subscription_status: SubscriptionStatus;
        trial_started_at: string | null;
        trial_ends_at: string | null;
        plan_expires_at: string | null;
      }
    | undefined;

  if (!row) {
    throw new Error("Business not found.");
  }

  const nowMs = Date.now();
  const plan = row.subscription_plan;
  let status = row.subscription_status;

  if (status === "trialing" && row.trial_ends_at) {
    const endMs = new Date(row.trial_ends_at).getTime();
    if (Number.isFinite(endMs) && nowMs > endMs) {
      status = "expired";
      db.prepare(
        "UPDATE businesses SET subscription_status = 'expired' WHERE id = ?"
      ).run(businessId);
    }
  } else if (status === "active" && row.plan_expires_at) {
    const endMs = new Date(row.plan_expires_at).getTime();
    if (Number.isFinite(endMs) && nowMs > endMs) {
      status = "expired";
      db.prepare(
        "UPDATE businesses SET subscription_status = 'expired' WHERE id = ?"
      ).run(businessId);
    }
  }

  let trialDaysRemaining = 0;
  if (status === "trialing" && row.trial_ends_at) {
    const diff = new Date(row.trial_ends_at).getTime() - nowMs;
    trialDaysRemaining = Math.max(0, Math.ceil(diff / (24 * 60 * 60 * 1000)));
  }

  const trialEligible = !row.trial_started_at;
  const gstAllowed =
    plan === "pro_999" || (plan === "trial" && status === "trialing");
  const isExpired = status === "expired";
  const needsPlanSelection =
    plan === "none" || status === "pending" || status === "expired";

  return {
    plan,
    status,
    trialStartedAt: row.trial_started_at,
    trialEndsAt: row.trial_ends_at,
    planExpiresAt: row.plan_expires_at,
    trialDaysRemaining,
    trialEligible,
    gstAllowed,
    needsPlanSelection,
    isExpired,
  };
}

export function activateFreeTrial(
  businessId: string,
  userId: string,
  userName: string
): SubscriptionState {
  const db = getDb();
  const cur = db
    .prepare("SELECT trial_started_at FROM businesses WHERE id = ?")
    .get(businessId) as { trial_started_at: string | null } | undefined;

  if (!cur) throw new Error("Business not found.");
  if (cur.trial_started_at) {
    throw new Error(
      "Free 7-day trial has already been used for this business. Please choose a monthly plan."
    );
  }

  const now = new Date();
  const ends = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const startIso = now.toISOString();
  const endIso = ends.toISOString();

  db.exec("BEGIN");
  try {
    db.prepare(
      `UPDATE businesses
       SET subscription_plan = 'trial',
           subscription_status = 'trialing',
           plan = 'trial',
           trial_started_at = ?,
           trial_ends_at = ?,
           gst_enabled = 1
       WHERE id = ?`
    ).run(startIso, endIso, businessId);

    db.prepare(
      `INSERT INTO subscription_payments (
         id, business_id, user_id, plan_id, amount_paise, currency,
         status, period_start, period_end
       ) VALUES (?, ?, ?, 'trial', 0, 'INR', 'paid', ?, ?)`
    ).run(`sub_${crypto.randomUUID()}`, businessId, userId, startIso, endIso);

    recordAuditEvent(db, {
      businessId,
      userId,
      userName,
      module: "settings",
      actionType: "Free Trial Activated",
      entityType: "subscription",
      entityId: businessId,
      description: `Activated 7-day free trial (expires ${endIso.slice(0, 10)})`,
    });

    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return getSubscriptionState(businessId);
}

export type BillingCycle = "monthly" | "quarterly" | "half_yearly" | "annual";

export function resolvePlanPricing(
  planId: string,
  billingCycle: BillingCycle = "monthly"
): { name: string; priceInr: number; amountPaise: number; basePriceInr: number; gstAmountInr: number; gstEnabled: boolean; gstRate: number } {
  ensurePlatformCatalogSeeded();
  const db = getDb();
  const row = db
    .prepare(
      `SELECT name, monthly_price, quarterly_price, half_yearly_price, annual_price,
              COALESCE(gst_enabled, 0) as gst_enabled, COALESCE(gst_rate, 18) as gst_rate
       FROM saas_plans WHERE slug = ? AND is_active = 1 LIMIT 1`
    )
    .get(planId) as
    | {
        name: string;
        monthly_price: number;
        quarterly_price: number;
        half_yearly_price: number;
        annual_price: number;
        gst_enabled: number;
        gst_rate: number;
      }
    | undefined;

  if (row) {
    const basePriceInr =
      billingCycle === "annual"
        ? Number(row.annual_price || row.monthly_price * 12)
        : billingCycle === "half_yearly"
        ? Number(row.half_yearly_price || row.monthly_price * 6)
        : billingCycle === "quarterly"
        ? Number(row.quarterly_price || row.monthly_price * 3)
        : Number(row.monthly_price);
    const gstEnabled = Number(row.gst_enabled || 0) === 1;
    const gstRate = Math.max(0, Number(row.gst_rate ?? 18));
    const gstAmountInr = gstEnabled ? Math.round(basePriceInr * (gstRate / 100)) : 0;
    const priceInr = basePriceInr + gstAmountInr;
    return {
      name: row.name,
      basePriceInr,
      gstAmountInr,
      gstEnabled,
      gstRate,
      priceInr,
      amountPaise: Math.round(priceInr * 100),
    };
  }

  const fallback = SUBSCRIPTION_PLANS[planId as Exclude<SubscriptionPlanId, "none">];
  if (!fallback) {
    throw new Error("Invalid paid subscription plan selected.");
  }
  return {
    name: fallback.name,
    basePriceInr: fallback.priceInr,
    gstAmountInr: 0,
    gstEnabled: false,
    gstRate: 18,
    priceInr: fallback.priceInr,
    amountPaise: fallback.amountPaise,
  };
}

export function applyCouponPreview(params: {
  businessId: string;
  planId: string;
  billingCycle?: BillingCycle;
  couponCode: string;
}) {
  const cycle = params.billingCycle || "monthly";
  const pricing = resolvePlanPricing(params.planId, cycle);
  const db = getDb();
  const res = validateAndReserveCoupon(db, {
    code: params.couponCode,
    businessId: params.businessId,
    planSlug: params.planId,
    billingCycle: cycle,
    orderAmountInr: pricing.priceInr,
    reserve: false,
  });
  return {
    planName: pricing.name,
    originalInr: pricing.priceInr,
    discountInr: res.discountInr,
    finalInr: res.finalAmountInr,
    couponCode: res.code,
  };
}

export async function createRazorpayOrder(
  businessId: string,
  userId: string,
  planId: PaidPlanId,
  options?: { billingCycle?: BillingCycle; couponCode?: string }
) {
  const { keyId, keySecret } = getRazorpayCredentials();
  if (!keyId || !keySecret) {
    throw new RazorpayConfigError();
  }

  const billingCycle = options?.billingCycle || "monthly";
  const plan = resolvePlanPricing(planId, billingCycle);
  if (!plan || plan.amountPaise <= 0) {
    throw new Error("Invalid paid subscription plan selected.");
  }

  const db = getDb();
  let finalInr = plan.priceInr;
  let discountInr = 0;
  let appliedCoupon: string | null = null;

  if (options?.couponCode?.trim()) {
    const res = validateAndReserveCoupon(db, {
      code: options.couponCode,
      businessId,
      planSlug: planId,
      billingCycle,
      orderAmountInr: plan.priceInr,
      reserve: true,
    });
    finalInr = res.finalAmountInr;
    discountInr = res.discountInr;
    appliedCoupon = res.code;
  }

  const finalPaise = Math.max(100, Math.round(finalInr * 100));
  const receipt = `mv_${businessId.slice(0, 10)}_${Date.now()}`;
  const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString("base64");

  const rzpRes = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Basic ${authHeader}`,
    },
    body: JSON.stringify({
      amount: finalPaise,
      currency: "INR",
      receipt,
      notes: {
        businessId,
        userId,
        planId,
        billingCycle,
        couponCode: appliedCoupon || "",
      },
    }),
  });

  if (!rzpRes.ok) {
    const errText = await rzpRes.text();
    throw new Error(`Razorpay order creation failed: ${errText || rzpRes.status}`);
  }

  const order = (await rzpRes.json()) as {
    id: string;
    amount: number;
    currency: string;
  };

  db.prepare(
    `INSERT INTO subscription_payments (
       id, business_id, user_id, plan_id, amount_paise, currency,
       razorpay_order_id, status, billing_cycle, coupon_code, discount_paise
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 'created', ?, ?, ?)`
  ).run(
    `sub_${crypto.randomUUID()}`,
    businessId,
    userId,
    planId,
    order.amount,
    order.currency || "INR",
    order.id,
    billingCycle,
    appliedCoupon,
    Math.round(discountInr * 100)
  );

  return {
    orderId: order.id,
    amount: order.amount,
    currency: order.currency || "INR",
    keyId,
    planId,
    planName: plan.name,
    billingCycle,
    couponCode: appliedCoupon,
    discountInr,
  };
}

export function verifyRazorpaySignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
  secret: string;
}): boolean {
  if (!params.orderId || !params.paymentId || !params.signature || !params.secret) {
    return false;
  }
  const expected = crypto
    .createHmac("sha256", params.secret)
    .update(`${params.orderId}|${params.paymentId}`)
    .digest("hex");

  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(params.signature.trim(), "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function completeRazorpayPayment(
  businessId: string,
  userId: string,
  userName: string,
  input: {
    planId: PaidPlanId;
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
  },
  secretOverride?: string
): Promise<SubscriptionState> {
  const credentials = getRazorpayCredentials();
  const secret = secretOverride || credentials.keySecret;
  if (!secret) {
    throw new RazorpayConfigError();
  }

  const isValid = verifyRazorpaySignature({
    orderId: input.razorpay_order_id,
    paymentId: input.razorpay_payment_id,
    signature: input.razorpay_signature,
    secret,
  });

  if (!isValid) {
    throw new Error("Invalid Razorpay payment signature. Verification failed.");
  }

  const order = findSubscriptionOrder(input.razorpay_order_id);
  if (order.business_id !== businessId || order.user_id !== userId || order.plan_id !== input.planId) {
    throw new Error("Subscription order does not match this account or plan.");
  }
  if (order.status === "paid" && order.razorpay_payment_id === input.razorpay_payment_id) {
    return getSubscriptionState(businessId);
  }
  if (order.status !== "created") throw new Error("Order already processed or closed.");
  if (!credentials.keyId) throw new RazorpayConfigError();

  const paymentId = input.razorpay_payment_id;
  if (!/^pay_[a-zA-Z0-9_-]+$/.test(paymentId)) throw new Error("Invalid payment ID.");
  const auth = Buffer.from(`${credentials.keyId}:${secret}`).toString("base64");
  const response = await fetch(`https://api.razorpay.com/v1/payments/${paymentId}`, {
    headers: { Authorization: `Basic ${auth}` },
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
    redirect: "error",
  });
  if (!response.ok) throw new Error("Could not confirm payment with Razorpay.");
  const payment = await response.json();
  if (payment.id !== paymentId || payment.order_id !== input.razorpay_order_id ||
      payment.amount !== order.amount_paise || payment.currency !== order.currency ||
      payment.status !== "captured" || payment.captured !== true) {
    throw new Error("Payment capture, order or amount could not be confirmed.");
  }
  // A webhook may have settled the order while the gateway request was in flight.
  return activateOrder(findSubscriptionOrder(input.razorpay_order_id), userName, input);
}

interface SubscriptionOrder {
  id: string;
  business_id: string;
  user_id: string;
  plan_id: PaidPlanId;
  status: string;
  amount_paise: number;
  currency: string;
  billing_cycle: BillingCycle;
  razorpay_payment_id: string | null;
}

function findSubscriptionOrder(orderId: string): SubscriptionOrder {
  const order = getDb().prepare(
    `SELECT id, business_id, user_id, plan_id, status, amount_paise, currency,
            billing_cycle, razorpay_payment_id
       FROM subscription_payments WHERE razorpay_order_id = ?`
  ).get(orderId) as SubscriptionOrder | undefined;
  if (!order || !["starter_499", "pro_999"].includes(order.plan_id) || order.amount_paise <= 0) {
    throw new Error("Unknown subscription order.");
  }
  return order;
}

function activateOrder(
  order: SubscriptionOrder,
  userName: string,
  input: { planId: PaidPlanId; razorpay_payment_id: string; razorpay_signature?: string }
): SubscriptionState {
  const { business_id: businessId, user_id: userId } = order;
  if (order.status === "paid" && order.razorpay_payment_id === input.razorpay_payment_id) {
    return getSubscriptionState(businessId);
  }
  if (order.status !== "created") throw new Error("Order already processed or closed.");

  const plan = SUBSCRIPTION_PLANS[order.plan_id];
  const months = { monthly: 1, quarterly: 3, half_yearly: 6, annual: 12 }[order.billing_cycle || "monthly"];
  const now = new Date();
  const endIso = new Date(now.getTime() + plan.durationDays * months * 86_400_000).toISOString();
  const db = getDb();
  db.exec("BEGIN");
  try {
    const result = db.prepare(
      `UPDATE subscription_payments
       SET razorpay_payment_id = ?, razorpay_signature = ?, status = 'paid',
           period_start = ?, period_end = ?
       WHERE id = ? AND status = 'created'
         AND NOT EXISTS (SELECT 1 FROM subscription_payments WHERE razorpay_payment_id = ? AND status = 'paid')`
    ).run(input.razorpay_payment_id, input.razorpay_signature ?? null, now.toISOString(),
      endIso, order.id, input.razorpay_payment_id);
    if (result.changes !== 1) throw new Error("Payment already processed.");

    db.prepare(
      `UPDATE businesses
       SET subscription_plan = ?,
           subscription_status = 'active',
           plan = ?,
           plan_expires_at = ?,
           gst_enabled = ?
       WHERE id = ?`
    ).run(
      input.planId,
      input.planId === "pro_999" ? "pro" : "starter",
      endIso,
      plan.gstAllowed ? 1 : 0,
      businessId
    );

    recordAuditEvent(db, {
      businessId,
      userId,
      userName,
      module: "settings",
      actionType: "Subscription Activated",
      entityType: "subscription",
      entityId: businessId,
      transactionRef: input.razorpay_payment_id,
      description: `Activated ${plan.name} (₹${plan.priceInr}/mo) via Razorpay`,
    });

    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return getSubscriptionState(businessId);
}

export function verifyRazorpayWebhookSignature(
  rawBody: string,
  signature: string,
  secret: string
): boolean {
  if (!rawBody || !signature || !secret) return false;
  const expected = crypto
    .createHmac("sha256", secret)
    .update(rawBody)
    .digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature.trim(), "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function handleRazorpayWebhook(
  rawBody: string,
  signature: string,
  secretOverride?: string
) {
  const secret = secretOverride || getRazorpayCredentials().webhookSecret;
  if (!secret) {
    throw new RazorpayConfigError("RAZORPAY_WEBHOOK_SECRET is not configured.");
  }
  if (!verifyRazorpayWebhookSignature(rawBody, signature, secret)) {
    throw new Error("Invalid Razorpay webhook signature.");
  }

  const event = JSON.parse(rawBody) as {
    event?: string;
    payload?: {
      payment?: {
        entity?: {
          id?: string;
          order_id?: string;
          amount?: number;
          currency?: string;
          status?: string;
        };
      };
    };
  };

  if (event.event === "payment.captured" || event.event === "order.paid") {
    const payment = event.payload?.payment?.entity;
    if (!payment?.id || !payment.order_id || payment.status !== "captured") {
      throw new Error("Missing captured payment.");
    }
    const order = findSubscriptionOrder(payment.order_id);
    if (payment.amount !== order.amount_paise || payment.currency !== order.currency) {
      throw new Error("Payment amount or currency mismatch.");
    }
    activateOrder(order, "Razorpay webhook", {
      planId: order.plan_id,
      razorpay_payment_id: payment.id,
    });
  }

  return { received: true, event: event.event || "unknown" };
}
