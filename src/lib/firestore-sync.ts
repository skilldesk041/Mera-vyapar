import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { getFirestoreDb, isFirestoreConfigured } from "./firestore-admin";

export const TABLE_PK_MAP: Record<string, string> = {
  business_preferences: "business_id",
  gst_business_configs: "business_id",
  platform_settings: "key",
  user_preferences: "user_id",
};

export const TABLE_SYNC_ORDER: string[] = [
  "users",
  "businesses",
  "business_members",
  "sessions",
  "warehouses",
  "company_branches",
  "company_shop_credentials",
  "inventory_units",
  "stock_groups",
  "stock_categories",
  "unit_conversions",
  "business_template_applications",
  "products",
  "warehouse_stock",
  "stock_transfers",
  "stock_transfer_items",
  "stock_movements",
  "stock_alerts",
  "customers",
  "suppliers",
  "supplier_products",
  "sales_invoices",
  "invoice_verification_tokens",
  "sales_items",
  "invoice_payments",
  "sales_returns",
  "customer_ledger",
  "customer_payments",
  "purchase_invoices",
  "purchase_items",
  "purchase_payments",
  "purchase_returns",
  "purchase_orders",
  "purchase_order_items",
  "supplier_ledger",
  "supplier_payments",
  "expenses",
  "account_groups",
  "account_ledgers",
  "cash_bank_accounts",
  "cost_centres",
  "income_expense_categories",
  "accounting_vouchers",
  "accounting_entries",
  "bank_reconciliations",
  "gst_business_configs",
  "gst_tax_rules",
  "hsn_sac_master",
  "gst_itc_records",
  "gst_reconciliation_records",
  "gst_einvoices",
  "gst_eway_bills",
  "notifications",
  "activities",
  "calendar_events",
  "business_preferences",
  "user_preferences",
  "business_backups",
  "audit_logs",
  "subscription_payments",
  "platform_settings",
  "saas_plans",
  "saas_plan_versions",
  "saas_features",
  "saas_plan_entitlements",
  "saas_coupons",
  "saas_coupon_redemptions",
  "saas_usage_overrides",
  "saas_addons",
  "saas_rate_limit_policies",
  "saas_support_tickets",
  "saas_support_replies",
  "public_support_queries",
  "saas_announcements",
  "saas_platform_audit_logs",
  "seo_pages",
  "seo_redirects",
  "seo_blog_posts",
  "seo_keyword_map",
];

const VALID_TABLES = new Set(TABLE_SYNC_ORDER);

declare global {
  var __mvDirtyTables: Set<string> | undefined;
  var __mvSyncedHashes: Map<string, Map<string, string>> | undefined;
  var __mvFirestoreHydrated: boolean | undefined;
  var __mvHydrationPromise: Promise<void> | undefined;
  var __mvFlushTimer: ReturnType<typeof setTimeout> | undefined;
  var __mvFlushPromise: Promise<number> | undefined;
  var __mvHydrating: boolean | undefined;
  var __mvFirestoreCooldownUntil: number | undefined;
}

function isFirestoreInCooldown(): boolean {
  return Date.now() < (globalThis.__mvFirestoreCooldownUntil ?? 0);
}

function triggerFirestoreCooldown(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  const isQuota =
    msg.includes("RESOURCE_EXHAUSTED") ||
    msg.includes("Quota exceeded") ||
    (typeof err === "object" && err !== null && (err as { code?: unknown }).code === 8);
  globalThis.__mvFirestoreCooldownUntil = Date.now() + (isQuota ? 5 * 60 * 1000 : 30 * 1000);
  console.warn("[FirestoreSync] Entering cooldown due to Firestore error:", msg);
}

function getDirtyTables(): Set<string> {
  if (!globalThis.__mvDirtyTables) {
    globalThis.__mvDirtyTables = new Set<string>();
  }
  return globalThis.__mvDirtyTables;
}

function getSyncedHashes(): Map<string, Map<string, string>> {
  if (!globalThis.__mvSyncedHashes) {
    globalThis.__mvSyncedHashes = new Map();
  }
  return globalThis.__mvSyncedHashes;
}

function getPkColumn(table: string): string {
  return TABLE_PK_MAP[table] ?? "id";
}

function hashRow(row: Record<string, unknown>): string {
  // Firestore and SQLite can return identical columns in different orders.
  const entries = Object.keys(row).sort().map((key) => [key, row[key]]);
  return crypto.createHash("sha1").update(JSON.stringify(entries)).digest("hex");
}

function encodeDocId(rawId: unknown): string {
  return encodeURIComponent(String(rawId ?? "")).replace(/\./g, "%2E");
}

export function extractMutatedTable(sql: string): string | null {
  const m =
    /^\s*(?:INSERT\s+(?:OR\s+\w+\s+)?INTO|UPDATE(?:\s+OR\s+\w+)?|REPLACE\s+INTO|DELETE\s+FROM)\s+["`]?([a-zA-Z0-9_]+)["`]?/i.exec(
      sql
    );
  if (!m) return null;
  const table = m[1].toLowerCase();
  return VALID_TABLES.has(table) ? table : null;
}

export function markTableDirty(table: string, db?: DatabaseSync) {
  if (globalThis.__mvHydrating) return;
  if (VALID_TABLES.has(table)) {
    getDirtyTables().add(table);
    if (db && globalThis.__mvFirestoreHydrated && shouldAutoSyncFirestore() && !globalThis.__mvFlushTimer) {
      globalThis.__mvFlushTimer = setTimeout(() => {
        globalThis.__mvFlushTimer = undefined;
        void flushFirestoreSync(db).catch((error) => {
          if (!(error instanceof FirestoreUnavailableError)) console.error("[FirestoreSync] Background flush failed", error);
        });
      }, 50);
    }
  }
}

function sanitizeDocForFirestore(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

async function commitBatches(
  ops: Array<{ type: "set" | "delete"; collection: string; docId: string; data?: Record<string, unknown> }>
) {
  if (ops.length === 0) return;
  const fsDb = getFirestoreDb();
  const CHUNK_SIZE = 450;

  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = fsDb.batch();
    for (const op of chunk) {
      const ref = fsDb.collection(op.collection).doc(op.docId);
      if (op.type === "set" && op.data) {
        batch.set(ref, op.data);
      } else if (op.type === "delete") {
        batch.delete(ref);
      }
    }
    await batch.commit();
  }
}

export function shouldAutoSyncFirestore(): boolean {
  if (!isFirestoreConfigured()) return false;
  if (process.env.ENABLE_FIRESTORE_IN_TESTS === "1") return true;
  if (process.env.NODE_ENV === "test") return false;
  return true;
}

export async function flushFirestoreSync(db: DatabaseSync): Promise<number> {
  if (!shouldAutoSyncFirestore()) {
    if (process.env.VERCEL && process.env.NODE_ENV === "production" && getDirtyTables().size) {
      throw new FirestoreUnavailableError();
    }
    return 0;
  }
  if (getDirtyTables().size && !globalThis.__mvFirestoreHydrated) {
    throw new FirestoreUnavailableError();
  }
  if (globalThis.__mvFlushTimer) {
    clearTimeout(globalThis.__mvFlushTimer);
    globalThis.__mvFlushTimer = undefined;
  }

  while (globalThis.__mvFlushPromise) {
    await globalThis.__mvFlushPromise;
  }

  const run = async (): Promise<number> => {
    const dirty = getDirtyTables();
    if (dirty.size === 0) return 0;
    if (isFirestoreInCooldown()) throw new FirestoreUnavailableError();

    const tablesToSync = Array.from(dirty);

    const syncedHashes = getSyncedHashes();
    const pendingMaps = new Map<string, Map<string, string>>();
    const ops: Array<{
      type: "set" | "delete";
      collection: string;
      docId: string;
      data?: Record<string, unknown>;
    }> = [];

    for (const table of tablesToSync) {
      const pkCol = getPkColumn(table);
      const rows = db
        .prepare(`SELECT * FROM ${table}`)
        .all() as Array<Record<string, unknown>>;

      const prevMap = syncedHashes.get(table) ?? new Map<string, string>();
      const nextMap = new Map<string, string>();

      for (const row of rows) {
        const docId = encodeDocId(row[pkCol]);
        if (!docId) continue;
        const clean = sanitizeDocForFirestore(row);
        const h = hashRow(clean);
        nextMap.set(docId, h);
        if (prevMap.get(docId) !== h) {
          ops.push({ type: "set", collection: table, docId, data: clean });
        }
      }

      for (const oldDocId of prevMap.keys()) {
        if (!nextMap.has(oldDocId)) {
          ops.push({ type: "delete", collection: table, docId: oldDocId });
        }
      }

      pendingMaps.set(table, nextMap);
    }

    // New mutations during commit must stay dirty for the next flush.
    dirty.clear();
    try {
      if (ops.length > 0) {
        await commitBatches(ops);
      }
      for (const [table, nextMap] of pendingMaps.entries()) {
        syncedHashes.set(table, nextMap);
      }
      return ops.length;
    } catch (err) {
      for (const table of tablesToSync) {
        dirty.add(table);
      }
      triggerFirestoreCooldown(err);
      throw new FirestoreUnavailableError();
    }
  };

  const p = run();
  globalThis.__mvFlushPromise = p;
  try {
    return await p;
  } finally {
    if (globalThis.__mvFlushPromise === p) {
      globalThis.__mvFlushPromise = undefined;
    }
  }
}

// A warm server's SQLite snapshot may predate logout on another instance.
export async function checkRemoteSession(
  sessionId: string, userId: string, businessId: string, membershipId: string, role: string
) {
  if (isFirestoreInCooldown()) throw new FirestoreUnavailableError();
  try {
    const db = getFirestoreDb();
    const [sessionDoc, memberDoc, businessDoc] = await db.getAll(
      db.collection("sessions").doc(encodeDocId(sessionId)),
      db.collection("business_members").doc(encodeDocId(membershipId)),
      db.collection("businesses").doc(encodeDocId(businessId)),
      { fieldMask: ["id", "user_id", "active_business_id", "expires_at", "business_id",
        "is_active", "role", "verification_status"] }
    );
    const session = sessionDoc.data();
    const member = memberDoc.data();
    const business = businessDoc.data();
    return session?.id === sessionId && session.user_id === userId &&
      session.active_business_id === businessId && Date.parse(session.expires_at) > Date.now() &&
      member?.user_id === userId && member.business_id === businessId && member.role === role &&
      Number(member.is_active ?? 1) === 1 && business?.id === businessId &&
      !["suspended", "rejected"].includes(business.verification_status);
  } catch (err) {
    triggerFirestoreCooldown(err);
    throw new FirestoreUnavailableError();
  }
}

export class FirestoreUnavailableError extends Error {
  constructor() {
    super("Database temporarily unavailable. Please retry later.");
  }
}

export async function ensureFirestoreHydrated(db: DatabaseSync): Promise<void> {
  if (!shouldAutoSyncFirestore()) {
    if (process.env.VERCEL && process.env.NODE_ENV === "production") {
      throw new FirestoreUnavailableError();
    }
    return;
  }
  if (isFirestoreInCooldown()) throw new FirestoreUnavailableError();
  if (globalThis.__mvFirestoreHydrated) return;
  if (globalThis.__mvHydrationPromise) return globalThis.__mvHydrationPromise;

  const run = (async () => {
    try {
      const fsDb = getFirestoreDb();
      const hydratedHashes = new Map<string, Map<string, string>>();
      const tableCols = new Map<string, string[]>();
      const allTableDocs = new Map<string, Array<Record<string, unknown>>>();

      // Hydrate in bounded batches (10 collections at a time) to avoid gRPC/timeout spikes
      const HYDRATE_CONCURRENCY = 10;
      for (let i = 0; i < TABLE_SYNC_ORDER.length; i += HYDRATE_CONCURRENCY) {
        const batchTables = TABLE_SYNC_ORDER.slice(i, i + HYDRATE_CONCURRENCY);
        await Promise.all(
          batchTables.map(async (table) => {
            const cols = db
              .prepare(`PRAGMA table_info(${table})`)
              .all() as Array<{ name: string }>;
            if (cols.length === 0) return;
            const snap = await fsDb.collection(table).get();
            const docs = snap.docs.map((d) => d.data() as Record<string, unknown>);
            allTableDocs.set(table, docs);
            tableCols.set(
              table,
              cols.map((c) => c.name)
            );
          })
        );
      }

      globalThis.__mvHydrating = true;
      db.exec("PRAGMA foreign_keys = OFF;");
      db.exec("BEGIN");
      try {
        for (const table of TABLE_SYNC_ORDER) {
          const docs = allTableDocs.get(table) ?? [];
          const cols = tableCols.get(table) ?? [];
          if (cols.length === 0) continue;

          const pkCol = getPkColumn(table);
          const hashMap = new Map<string, string>();

          // Clear local cache table and hydrate from authoritative Firestore snapshot
          db.exec(`DELETE FROM ${table};`);

          if (docs.length > 0) {
            const placeholders = cols.map(() => "?").join(", ");
            const insertStmt = db.prepare(
              `INSERT OR REPLACE INTO ${table} (${cols.join(", ")}) VALUES (${placeholders}) RETURNING *`
            );

            for (const doc of docs) {
              const vals = cols.map((c) => {
                const v = doc[c];
                if (v === undefined) return null;
                if (typeof v === "boolean") return v ? 1 : 0;
                return v as string | number | null;
              });
              // Compare against SQLite values after type conversion and schema changes.
              const stored = insertStmt.get(...vals) as Record<string, unknown>;
              const docId = encodeDocId(stored[pkCol]);
              if (docId) {
                hashMap.set(docId, hashRow(sanitizeDocForFirestore(stored)));
              }
            }
          }
          hydratedHashes.set(table, hashMap);
        }
        db.exec("COMMIT");
        globalThis.__mvSyncedHashes = hydratedHashes;
        getDirtyTables().clear();
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      } finally {
        globalThis.__mvHydrating = false;
        db.exec("PRAGMA foreign_keys = ON;");
      }

      getDirtyTables().clear();
      globalThis.__mvFirestoreHydrated = true;
    } catch (err) {
      triggerFirestoreCooldown(err);
      throw new FirestoreUnavailableError();
    } finally {
      globalThis.__mvHydrationPromise = undefined;
    }
  })();

  globalThis.__mvHydrationPromise = run;
  return run;
}

export interface MigrationReport {
  dryRun: boolean;
  backupPath: string | null;
  totalSourceRows: number;
  totalMigratedDocs: number;
  failures: Array<{ table: string; docId: string; error: string }>;
  tableCounts: Record<string, { source: number; destination: number }>;
}

export async function migrateSqliteToFirestore(
  db: DatabaseSync,
  options: { dryRun?: boolean; backup?: () => string } = {}
): Promise<MigrationReport> {
  const dryRun = Boolean(options.dryRun);
  const backupPath = dryRun ? null : options.backup?.() ?? null;

  let totalSourceRows = 0;
  let totalMigratedDocs = 0;
  const failures: Array<{ table: string; docId: string; error: string }> = [];
  const tableCounts: Record<string, { source: number; destination: number }> = {};
  const ops: Array<{
    type: "set";
    collection: string;
    docId: string;
    data: Record<string, unknown>;
  }> = [];

  for (const table of TABLE_SYNC_ORDER) {
    const pkCol = getPkColumn(table);
    const rows = db
      .prepare(`SELECT * FROM ${table}`)
      .all() as Array<Record<string, unknown>>;
    totalSourceRows += rows.length;

    let validRows = 0;
    for (const row of rows) {
      const docId = encodeDocId(row[pkCol]);
      if (!docId) {
        failures.push({ table, docId: "MISSING_PK", error: `Missing primary key ${pkCol}` });
        continue;
      }
      validRows++;
      ops.push({
        type: "set",
        collection: table,
        docId,
        data: sanitizeDocForFirestore(row),
      });
    }

    tableCounts[table] = {
      source: rows.length,
      destination: dryRun ? validRows : 0,
    };
  }

  if (!dryRun) {
    await commitBatches(ops);
    const fsDb = getFirestoreDb();
    for (const table of TABLE_SYNC_ORDER) {
      const agg = await fsDb.collection(table).count().get();
      const destCount = agg.data().count;
      tableCounts[table].destination = destCount;
      totalMigratedDocs += destCount;
    }
  } else {
    totalMigratedDocs = ops.length;
  }

  return {
    dryRun,
    backupPath,
    totalSourceRows,
    totalMigratedDocs,
    failures,
    tableCounts,
  };
}

export interface ReconciliationSummary {
  matched: boolean;
  mismatches: string[];
  sqlite: {
    businesses: number;
    users: number;
    products: number;
    totalStockQty: number;
    confirmedSalesTotal: number;
    confirmedPurchasesTotal: number;
    customerBalanceTotal: number;
    supplierBalanceTotal: number;
  };
  firestore: {
    businesses: number;
    users: number;
    products: number;
    totalStockQty: number;
    confirmedSalesTotal: number;
    confirmedPurchasesTotal: number;
    customerBalanceTotal: number;
    supplierBalanceTotal: number;
  };
}

export async function reconcileSqliteAndFirestore(
  db: DatabaseSync
): Promise<ReconciliationSummary> {
  const fsDb = getFirestoreDb();

  const round2 = (n: number) => Math.round(n * 100) / 100;

  const sqlite = {
    businesses: (db.prepare("SELECT COUNT(*) as c FROM businesses").get() as { c: number }).c,
    users: (db.prepare("SELECT COUNT(*) as c FROM users").get() as { c: number }).c,
    products: (db.prepare("SELECT COUNT(*) as c FROM products").get() as { c: number }).c,
    totalStockQty: (
      db.prepare("SELECT COALESCE(SUM(stock_qty), 0) as s FROM products").get() as { s: number }
    ).s,
    confirmedSalesTotal: round2(
      (
        db
          .prepare(
            "SELECT COALESCE(SUM(total_amount), 0) as s FROM sales_invoices WHERE status = 'confirmed'"
          )
          .get() as { s: number }
      ).s
    ),
    confirmedPurchasesTotal: round2(
      (
        db
          .prepare(
            "SELECT COALESCE(SUM(total_amount), 0) as s FROM purchase_invoices WHERE status = 'confirmed'"
          )
          .get() as { s: number }
      ).s
    ),
    customerBalanceTotal: round2(
      (db.prepare("SELECT COALESCE(SUM(balance), 0) as s FROM customers").get() as { s: number }).s
    ),
    supplierBalanceTotal: round2(
      (db.prepare("SELECT COALESCE(SUM(balance), 0) as s FROM suppliers").get() as { s: number }).s
    ),
  };

  const [bizSnap, userSnap, prodSnap, saleSnap, purSnap, custSnap, supSnap] =
    await Promise.all([
      fsDb.collection("businesses").get(),
      fsDb.collection("users").get(),
      fsDb.collection("products").get(),
      fsDb.collection("sales_invoices").where("status", "==", "confirmed").get(),
      fsDb.collection("purchase_invoices").where("status", "==", "confirmed").get(),
      fsDb.collection("customers").get(),
      fsDb.collection("suppliers").get(),
    ]);

  const firestore = {
    businesses: bizSnap.size,
    users: userSnap.size,
    products: prodSnap.size,
    totalStockQty: prodSnap.docs.reduce((s, d) => s + Number(d.data().stock_qty || 0), 0),
    confirmedSalesTotal: round2(
      saleSnap.docs.reduce((s, d) => s + Number(d.data().total_amount || 0), 0)
    ),
    confirmedPurchasesTotal: round2(
      purSnap.docs.reduce((s, d) => s + Number(d.data().total_amount || 0), 0)
    ),
    customerBalanceTotal: round2(
      custSnap.docs.reduce((s, d) => s + Number(d.data().balance || 0), 0)
    ),
    supplierBalanceTotal: round2(
      supSnap.docs.reduce((s, d) => s + Number(d.data().balance || 0), 0)
    ),
  };

  const mismatches: string[] = [];
  for (const key of Object.keys(sqlite) as Array<keyof typeof sqlite>) {
    if (sqlite[key] !== firestore[key]) {
      mismatches.push(`${key}: sqlite=${sqlite[key]} vs firestore=${firestore[key]}`);
    }
  }

  return {
    matched: mismatches.length === 0,
    mismatches,
    sqlite,
    firestore,
  };
}
