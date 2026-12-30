import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { getDb } from "../src/lib/db";
import {
  getRazorpayConfigForAdmin,
  getRazorpayCredentials,
  saveRazorpayConfig,
  verifySuperAdminPin,
  verifySuperAdminStep1,
} from "../src/lib/su-service";

describe("Mera Vyapar Super Admin (/su) & Razorpay Config", () => {
  const db = getDb();
  const prevRows = db
    .prepare(
      "SELECT key, value FROM platform_settings WHERE key IN ('razorpay_key_id', 'razorpay_key_secret', 'razorpay_webhook_secret')"
    )
    .all() as Array<{ key: string; value: string }>;

  after(() => {
    db.prepare(
      "DELETE FROM platform_settings WHERE key IN ('razorpay_key_id', 'razorpay_key_secret', 'razorpay_webhook_secret')"
    ).run();
    for (const r of prevRows) {
      db.prepare("INSERT INTO platform_settings (key, value) VALUES (?, ?)").run(
        r.key,
        r.value
      );
    }
  });

  it("enforces two-step Super Admin authentication (Email/Password -> Secret PIN)", (t) => {
    const original = { ...process.env };
    t.after(() => { process.env = original; });
    const email = "admin@example.test";
    const password = "test-only-password";
    const pin = "test-only-pin";
    process.env.SUPERADMIN_EMAIL = email;
    process.env.SUPERADMIN_PASSWORD = password;
    delete process.env.SUPERADMIN_SECRET_PIN;
    assert.throws(() => verifySuperAdminStep1(email, password), /required/);
    process.env.SUPERADMIN_SECRET_PIN = pin;
    assert.throws(() => {
      verifySuperAdminStep1(email, "WrongPass");
    }, /Invalid Super Admin/i);

    const challenge = verifySuperAdminStep1(email, password);
    assert.ok(challenge.includes("."));

    assert.throws(() => {
      verifySuperAdminPin(challenge, "WRONGPIN");
    }, /Invalid Secret PIN/i);

    const sessionToken = verifySuperAdminPin(challenge, pin);
    assert.ok(sessionToken.includes("."));
  });

  it("saves Razorpay Key ID, Key Secret & Webhook Secret with masking", () => {
    const saved = saveRazorpayConfig({
      keyId: "rzp_test_1234567890",
      keySecret: "secret_abcdef123456",
      webhookSecret: "whsec_xyz987654",
    });

    assert.equal(saved.keyId, "rzp_test_1234567890");
    assert.equal(saved.isConfigured, true);
    assert.ok(saved.keySecretMasked.includes("••••"));
    assert.ok(saved.webhookSecretMasked.includes("••••"));

    // Saving again with masked secret preserves real secret
    saveRazorpayConfig({
      keyId: "rzp_test_1234567890",
      keySecret: saved.keySecretMasked,
      webhookSecret: saved.webhookSecretMasked,
    });

    const real = getRazorpayCredentials();
    assert.equal(real.keyId, "rzp_test_1234567890");
    assert.equal(real.keySecret, "secret_abcdef123456");
    assert.equal(real.webhookSecret, "whsec_xyz987654");

    const adminView = getRazorpayConfigForAdmin();
    assert.equal(adminView.hasKeySecret, true);
    assert.equal(adminView.hasWebhookSecret, true);
  });
});
