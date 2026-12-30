import { processCloudInvoiceAccess } from "../src/lib/invoice-access";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { it } from "node:test";
import {
  checkRemoteSession,
  ensureFirestoreHydrated,
  FirestoreUnavailableError,
  flushFirestoreSync,
  markTableDirty,
} from "../src/lib/firestore-sync";

it("fails closed, coalesces reads and retries failed writes using an in-memory Firestore stub", async (t) => {
  const originalEnv = process.env;
  const originalStore = globalThis.__mvFirestore;
  const db = new DatabaseSync(":memory:");
  t.after(() => {
    db.close();
    process.env = originalEnv;
    globalThis.__mvFirestore = originalStore;
    globalThis.__mvFirestoreCooldownUntil = undefined;
    globalThis.__mvFirestoreHydrated = undefined;
    globalThis.__mvDirtyTables = undefined;
    globalThis.__mvSyncedHashes = undefined;
  });
  process.env = {
    NODE_ENV: "test",
    ENABLE_FIRESTORE_IN_TESTS: "1",
    FIREBASE_PROJECT_ID: "offline-test",
    FIREBASE_CLIENT_EMAIL: "offline@example.test",
    FIREBASE_PRIVATE_KEY: "offline",
    FIRESTORE_EMULATOR_HOST: "127.0.0.1:1",
  };
  db.exec("CREATE TABLE users (id TEXT PRIMARY KEY, active INTEGER, name TEXT)");
  db.exec("INSERT INTO users VALUES ('local', 1, 'local')");
  let offline = true;
  let reads = 0;
  let commits = 0;
  const member = { business_id: "b", user_id: "u", role: "owner", is_active: 1 };
  const business = { id: "b", verification_status: "verified" };
  globalThis.__mvFirestore = {
    getAll: async (ref: { id: string }) => [
      { data: () => ref.id === "missing" ? undefined : {
        id: ref.id, user_id: "u", active_business_id: "b", expires_at: new Date(Date.now() + 60000).toISOString(),
      } },
      { data: () => member },
      { data: () => business },
    ],
    collection(table: string) {
      assert.ok(["users", "sessions", "business_members", "businesses"].includes(table));
      return {
        get: async () => {
          reads++;
          if (offline) throw new Error("offline test");
          return { docs: [{ data: () => ({ active: true, id: "u", legacy: 1 }) }] };
        },
        doc: (id: string) => ({ id, get: async () => ({ data: () => undefined }) }),
      };
    },
    batch: () => ({
      set: (ref: { id: string }) => assert.equal(ref.id, "u"),
      commit: async () => {
        commits++;
        if (offline) throw new Error("offline test");
      },
    }),
  } as unknown as NonNullable<typeof globalThis.__mvFirestore>;

  await assert.rejects(ensureFirestoreHydrated(db), FirestoreUnavailableError);
  await assert.rejects(ensureFirestoreHydrated(db), FirestoreUnavailableError);
  assert.equal(reads, 1);
  const local = db.prepare("SELECT id FROM users").get() as { id: string };
  assert.equal(local.id, "local");
  offline = false;
  globalThis.__mvFirestoreCooldownUntil = undefined;
  await Promise.all([ensureFirestoreHydrated(db), ensureFirestoreHydrated(db)]);
  assert.equal(reads, 2);
  const valid = (sid: string) => checkRemoteSession(sid, "u", "b", "m", "owner");
  assert.equal(await valid("missing"), false);
  assert.equal(await valid("current"), true);
  member.role = "staff";
  assert.equal(await valid("current"), false);
  member.role = "owner";
  business.verification_status = "suspended";
  assert.equal(await valid("current"), false);
  markTableDirty("users");
  assert.equal(await flushFirestoreSync(db), 0);
  assert.equal(commits, 0);
  db.exec("UPDATE users SET name = 'updated'");
  markTableDirty("users");
  offline = true;
  await assert.rejects(flushFirestoreSync(db), FirestoreUnavailableError);
  await assert.rejects(flushFirestoreSync(db), FirestoreUnavailableError);
  assert.equal(commits, 1);
  globalThis.__mvFirestoreCooldownUntil = undefined;
  offline = false;
  await Promise.all([flushFirestoreSync(db), flushFirestoreSync(db)]);
  assert.equal(commits, 2);
  assert.equal(await flushFirestoreSync(db), 0);
});

it("delivers a single-use invoice code, expires access and projects customer-safe fields", async (t) => {
  const store = globalThis.__mvFirestore;
  const env = process.env;
  t.after(() => {
    globalThis.__mvFirestore = store;
    process.env = env;
  });
  process.env = {
    NODE_ENV: "test", SESSION_SECRET: "x".repeat(40),
    INVOICE_SMS_URL: "https://sms.example.test/send", INVOICE_SMS_SECRET: "offline",
    FIRESTORE_EMULATOR_HOST: "127.0.0.1:1",
  };
  const phone = "9812345678";
  const token = "offline-invoice-link";
  let code = "";
  let deliveries = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, process.env.INVOICE_SMS_URL);
    const payload = JSON.parse(String(init.body));
    assert.equal(payload.phone, phone);
    code = payload.otp;
    deliveries++;
    return new Response(null, { status: 204 });
  });

  type Row = Record<string, unknown>;
  let state: Row = {};
  const link = { invoice_id: "sale", business_id: "shop", is_revoked: 0 };
  const snapshot = (row: Row) => ({ data: () => ({ ...row }) });
  const tx = {
    get: async () => snapshot(state),
    set: (_ref: unknown, data: Row) => {
      const expires = data.expiresAt as Date;
      state = { ...data, expiresAt: { toMillis: () => expires.getTime() } };
    },
    update: (_ref: unknown, data: Row) => Object.assign(state, data),
  };
  globalThis.__mvFirestore = {
    collection(name: string) {
      return {
        doc: () => ({
          get: async () => {
            if (name === "invoice_access") return snapshot(state);
            if (name === "businesses") return snapshot({ name: "Shop", private: true });
            return snapshot({ business_id: "shop", customer_phone: phone, cost_price: 100 });
          },
        }),
        where() { return this; },
        limit() { return this; },
        select() { return this; },
        get: async () => ({ docs: name === "invoice_verification_tokens" ? [snapshot(link)] :
          [snapshot({ business_id: "shop", cost_price: 99 }), snapshot({ business_id: "other" })] }),
      };
    },
    runTransaction: (work: (transaction: typeof tx) => Promise<unknown>) => work(tx),
  } as unknown as NonNullable<typeof globalThis.__mvFirestore>;

  const send = (value: string) => processCloudInvoiceAccess(token, { action: "request_otp", phone: value });
  await send("9812345670");
  assert.equal(deliveries, 0);
  await send(phone);
  assert.equal(deliveries, 1);
  assert.equal(JSON.stringify(state).includes('"otp":'), false);
  await assert.rejects(() => send(phone), /limit/);
  const verify = (otp: string) => processCloudInvoiceAccess(token, { action: "verify_otp", phone, otp });
  await assert.rejects(() => verify("000000"), /expired/);
  assert.equal(state.attempts, 1);
  const grant = await verify(code) as { accessToken: string };
  await assert.rejects(() => verify(code), /expired/);
  const load = () => processCloudInvoiceAccess(token, {
    action: "authorized_details", accessToken: grant.accessToken,
  });
  const data = await load() as { details: { items: Row[] } };
  assert.equal(data.details.items.length, 1);
  assert.equal(JSON.stringify(data).includes("cost_price"), false);
  link.is_revoked = 1;
  await assert.rejects(load, /link/);
  link.is_revoked = 0;
  state.expiresAt = { toMillis: () => 0 };
  await assert.rejects(load, /expired/);
});
