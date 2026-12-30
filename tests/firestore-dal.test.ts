import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import { getFirestoreDb, isFirestoreConfigured } from "../src/lib/firestore-admin";
import {
  deleteTenantDoc,
  getTenantDoc,
  listTenantDocs,
  runTenantTransaction,
  upsertTenantDoc,
} from "../src/lib/firestore-dal";

function loadEnvLocal() {
  const p = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(trimmed);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
    }
  }
}

// Live reads and writes must be explicitly requested for a dedicated test project.
const enabled = process.env.ENABLE_FIRESTORE_IN_TESTS === "1";
if (enabled) loadEnvLocal();

describe("Cloud Firestore Multi-Tenant DAL & Reconciliation", { skip: !enabled }, () => {
  const testCol = "mv_test_tenant_isolation";
  const suffix = crypto.randomUUID().slice(0, 8);
  const bizA = `biz_fs_a_${suffix}`;
  const bizB = `biz_fs_b_${suffix}`;
  const docA = `doc_fs_a_${suffix}`;
  const docB = `doc_fs_b_${suffix}`;

  before(() => {
    assert.equal(
      isFirestoreConfigured(),
      true,
      "Firebase Admin credentials must be configured for Firestore tests"
    );
  });

  after(async () => {
    const fsDb = getFirestoreDb();
    const batch = fsDb.batch();
    batch.delete(fsDb.collection(testCol).doc(docA));
    batch.delete(fsDb.collection(testCol).doc(docB));
    await batch.commit();
  });

  it("writes, reads, lists, and enforces strict tenant isolation in live Cloud Firestore", async () => {
    await upsertTenantDoc(testCol, docA, bizA, { name: "Alpha Item", qty: 10 });
    await upsertTenantDoc(testCol, docB, bizB, { name: "Beta Item", qty: 20 });

    // Authorized reads succeed
    const readA = await getTenantDoc<{ name: string; qty: number }>(testCol, docA, bizA);
    assert.equal(readA?.name, "Alpha Item");
    assert.equal(readA?.qty, 10);

    // Cross-tenant read returns null
    const crossRead = await getTenantDoc(testCol, docA, bizB);
    assert.equal(crossRead, null);

    // Cross-tenant overwrite is rejected
    await assert.rejects(
      () => upsertTenantDoc(testCol, docA, bizB, { name: "Hacked" }),
      /Forbidden: cross-tenant write denied/
    );

    // Cross-tenant delete is rejected
    await assert.rejects(
      () => deleteTenantDoc(testCol, docA, bizB),
      /Forbidden: cross-tenant delete denied/
    );

    // Tenant-scoped list returns only authorized business docs
    const listA = await listTenantDocs<{ name: string }>(testCol, bizA);
    assert.equal(listA.length, 1);
    assert.equal(listA[0].id, docA);

    // Authorized delete succeeds
    const deleted = await deleteTenantDoc(testCol, docA, bizA);
    assert.equal(deleted, true);
    assert.equal(await getTenantDoc(testCol, docA, bizA), null);
  });

  it("supports atomic Firestore transactions for stock/ledger updates", async () => {
    const fsDb = getFirestoreDb();
    await upsertTenantDoc(testCol, docB, bizB, { name: "Atomic Stock", qty: 10 });

    await runTenantTransaction(async (tx) => {
      const ref = fsDb.collection(testCol).doc(docB);
      const snap = await tx.get(ref);
      const cur = Number(snap.data()?.qty || 0);
      tx.update(ref, { qty: cur - 3 });
    });

    const updated = await getTenantDoc<{ qty: number }>(testCol, docB, bizB);
    assert.equal(updated?.qty, 7);
  });
});
