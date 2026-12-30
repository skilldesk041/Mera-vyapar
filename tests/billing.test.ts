import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import { getDb } from "../src/lib/db";
import {
  activateFreeTrial,
  completeRazorpayPayment,
  handleRazorpayWebhook,
  getSubscriptionState,
  verifyRazorpaySignature,
  verifyRazorpayWebhookSignature,
} from "../src/lib/billing-service";

describe("Mera Vyapar Razorpay Subscription & 7-Day Free Trial", () => {
  const db = getDb();
  const suffix = crypto.randomUUID().slice(0, 8);
  const bizId = `biz_bill_${suffix}`;
  const userId = `usr_bill_${suffix}`;
  const userName = "Billing Tester";
  const testSecret = "rzp_test_secret_12345";

  before(() => {
    db.prepare(
      "INSERT INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?)"
    ).run(userId, userName, `bill.${suffix}@test.in`, "hash");
    db.prepare(
      "INSERT INTO businesses (id, name) VALUES (?, ?)"
    ).run(bizId, `Billing Test Biz ${suffix}`);
  });

  after(() => {
    db.prepare("DELETE FROM subscription_payments WHERE business_id = ?").run(bizId);
    db.prepare("DELETE FROM audit_logs WHERE business_id = ?").run(bizId);
    db.prepare("DELETE FROM businesses WHERE id = ?").run(bizId);
    db.prepare("DELETE FROM users WHERE id = ?").run(userId);
  });

  it("enforces single-use 7-day free trial and detects expiry", () => {
    const initial = getSubscriptionState(bizId);
    assert.equal(initial.plan, "none");
    assert.equal(initial.status, "pending");
    assert.equal(initial.trialEligible, true);
    assert.equal(initial.needsPlanSelection, true);

    const trialing = activateFreeTrial(bizId, userId, userName);
    assert.equal(trialing.plan, "trial");
    assert.equal(trialing.status, "trialing");
    assert.equal(trialing.trialEligible, false);
    assert.equal(trialing.gstAllowed, true);
    assert.equal(trialing.needsPlanSelection, false);
    assert.ok(trialing.trialDaysRemaining >= 6 && trialing.trialDaysRemaining <= 7);

    // Single-use per business
    assert.throws(() => {
      activateFreeTrial(bizId, userId, userName);
    }, /already been used/i);

    // Simulate trial expiry
    const pastIso = new Date(Date.now() - 60_000).toISOString();
    db.prepare("UPDATE businesses SET trial_ends_at = ? WHERE id = ?").run(pastIso, bizId);

    const expired = getSubscriptionState(bizId);
    assert.equal(expired.status, "expired");
    assert.equal(expired.isExpired, true);
    assert.equal(expired.needsPlanSelection, true);
  });

  it("verifies Razorpay HMAC-SHA256 signatures and activates ₹499 Starter vs ₹999 Pro plans", async (t) => {
    const orderId = `order_${suffix}`;
    const paymentId = `pay_${suffix}`;
    const validSig = crypto
      .createHmac("sha256", testSecret)
      .update(`${orderId}|${paymentId}`)
      .digest("hex");

    assert.equal(
      verifyRazorpaySignature({ orderId, paymentId, signature: validSig, secret: testSecret }),
      true
    );
    assert.equal(
      verifyRazorpaySignature({ orderId, paymentId, signature: "bad_sig", secret: testSecret }),
      false
    );

    await assert.rejects(async () => {
      await completeRazorpayPayment(
        bizId,
        userId,
        userName,
        {
          planId: "starter_499",
          razorpay_order_id: orderId,
          razorpay_payment_id: paymentId,
          razorpay_signature: "tampered_signature",
        },
        testSecret
      );
    }, /Invalid Razorpay payment signature/i);

    // Activate ₹499 Starter (Without GST)
    const createOrder = db.prepare(
      `INSERT INTO subscription_payments
       (id, business_id, user_id, plan_id, amount_paise, currency, razorpay_order_id, status)
       VALUES (?, ?, ?, ?, ?, 'INR', ?, 'created')`
    );
    const payment = {
      planId: "starter_499" as const,
      razorpay_order_id: orderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: validSig,
    };
    await assert.rejects(() => completeRazorpayPayment(bizId, userId, userName, payment, testSecret), /Unknown subscription order/);
    createOrder.run(crypto.randomUUID(), bizId, userId, "starter_499", 49900, orderId);
    await assert.rejects(() => completeRazorpayPayment(bizId, userId, userName,
      { ...payment, planId: "pro_999" }, testSecret), /does not match/);
    await assert.rejects(() => completeRazorpayPayment("other", userId, userName, payment, testSecret), /does not match/);

    const oldKeyId = process.env.RAZORPAY_KEY_ID;
    process.env.RAZORPAY_KEY_ID = "rzp_test_mock";
    t.after(() => {
      if (oldKeyId === undefined) delete process.env.RAZORPAY_KEY_ID;
      else process.env.RAZORPAY_KEY_ID = oldKeyId;
    });
    let captured = false;
    t.mock.method(globalThis, "fetch", async (url: string) => {
      const id = url.split("/").pop();
      const first = id === paymentId;
      return Response.json({
        id, order_id: first ? orderId : orderId2, currency: "INR",
        amount: first ? 49900 : 99900, status: captured ? "captured" : "authorized", captured,
      });
    });
    await assert.rejects(() => completeRazorpayPayment(bizId, userId, userName, payment, testSecret), /capture/);
    captured = true;
    const starter = await completeRazorpayPayment(
      bizId,
      userId,
      userName,
      {
        planId: "starter_499",
        razorpay_order_id: orderId,
        razorpay_payment_id: paymentId,
        razorpay_signature: validSig,
      },
      testSecret
    );
    assert.equal(starter.plan, "starter_499");
    assert.equal(starter.status, "active");
    assert.equal(starter.gstAllowed, false);
    assert.equal(starter.needsPlanSelection, false);

    // Upgrade to ₹999 Pro (With GST)
    const orderId2 = `order2_${suffix}`;
    const paymentId2 = `pay_2_${suffix}`;
    const validSig2 = crypto
      .createHmac("sha256", testSecret)
      .update(`${orderId2}|${paymentId2}`)
      .digest("hex");

    createOrder.run(crypto.randomUUID(), bizId, userId, "pro_999", 99900, orderId2);
    const pro = await completeRazorpayPayment(
      bizId,
      userId,
      userName,
      {
        planId: "pro_999",
        razorpay_order_id: orderId2,
        razorpay_payment_id: paymentId2,
        razorpay_signature: validSig2,
      },
      testSecret
    );
    assert.equal(pro.plan, "pro_999");
    assert.equal(pro.status, "active");
    assert.equal(pro.gstAllowed, true);
    const sendWebhook = (amount: number) => {
      const body = JSON.stringify({
        event: "payment.captured",
        payload: { payment: { entity: {
          id: paymentId, order_id: orderId, amount, currency: "INR", status: "captured",
        } } },
      });
      const signature = crypto.createHmac("sha256", testSecret).update(body).digest("hex");
      return handleRazorpayWebhook(body, signature, testSecret);
    };
    assert.throws(() => sendWebhook(1), /amount or currency mismatch/);
    sendWebhook(49900);
    assert.equal(getSubscriptionState(bizId).plan, "pro_999");

    // Webhook signature verification
    const payload = JSON.stringify({ event: "payment.captured" });
    const whSig = crypto
      .createHmac("sha256", testSecret)
      .update(payload)
      .digest("hex");
    assert.equal(verifyRazorpayWebhookSignature(payload, whSig, testSecret), true);
    assert.equal(verifyRazorpayWebhookSignature(payload, "wrong", testSecret), false);
  });
});
