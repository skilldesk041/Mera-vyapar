# Firebase Firestore Performance, Database Usage, Caching & Cost Optimization Audit

**Application:** Mera Vyapar (`next@16.4.6`, `react@19.3.0`, `firebase@13.4.0`, `firebase-admin@14.5.1`)  
**Audit Date:** 2026-12-17  
**Scope:** Static code audit of the entire repository (`src/`, `scripts/`, `tests/`, `firestore.rules`, `next.config.ts`).  
**Constraint Notice:** Zero source files, database rules, or schemas were modified during this audit. All operational counts below are **static code estimates** derived from source inspection; no live production Firestore billing telemetry was queried.

---

## Executive Summary

Mera Vyapar does **not** use the client-side `firebase/firestore` SDK at all; all direct client Firestore access is blocked by [`firestore.rules`](file:///d:/Coding/Mera%20Vyapar/firestore.rules#L8-L13). Instead, the application uses a **hybrid SQLite-as-cache + Cloud Firestore full-mirror** architecture implemented in [`src/lib/db.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/db.ts) and [`src/lib/firestore-sync.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-sync.ts):

1. **Cold-start full-database hydration (`ensureFirestoreHydrated`)**: On the first authenticated request (or `/api/public/plans`, `/api/auth/login`, `/api/auth/signup`, `/api/auth/firebase`, `/api/su/*`) hitting a cold server container, [`ensureFirestoreHydrated`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-sync.ts#L367-L471) reads **all 78 collections in full** (`fsDb.collection(table).get()`) across **every tenant on the platform** and loads them into the container's local SQLite file (`.data/mera-vyapar.db` or `/tmp/mera-vyapar-data/mera-vyapar.db`).
2. **Write-amplifying full-table diff sync (`flushFirestoreSync`)**: Every SQLite mutation (`INSERT`, `UPDATE`, `DELETE` with `changes > 0`) marks the table dirty via [`wrapDbForFirestoreSync`](file:///d:/Coding/Mera%20Vyapar/src/lib/db.ts#L2066-L2151) and [`markTableDirty`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-sync.ts#L158-L169). When flushed (either via a 50 ms timer or `withFirestoreFlush`), [`flushFirestoreSync`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-sync.ts#L208-L290) executes `SELECT * FROM <table>` across all tenants, SHA-1 hashes every row, and batch-writes changed documents. If `globalThis.__mvSyncedHashes` is unpopulated (e.g., after `hydrateSingleSessionFromFirestore` or a failed hydration), **every row in the dirty table across all tenants is re-written to Firestore**.
3. **Redundant client-side refetching**: Multiple SSR-hydrated pages (`SalesClient`, `PurchaseClient`, `InventoryClient`, `CustomersClient`, `SuppliersClient`) immediately fire duplicate `fetch("/api/...")` calls on mount—and again when `LiveSyncProvider` updates `syncData.syncedAt`—causing 2–3× redundant HTTP requests per page visit.
4. **Unused tenant-scoped DAL & PostgreSQL scaffolding**: [`src/lib/firestore-dal.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-dal.ts) (used only in [`tests/firestore-dal.test.ts`](file:///d:/Coding/Mera%20Vyapar/tests/firestore-dal.test.ts)) and [`src/lib/pg.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/pg.ts) / [`src/lib/repositories/base-repo.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/repositories/base-repo.ts) are never invoked in production routes.
5. **Sync coverage gap**: 8 SQLite tables created in `src/lib/db.ts` (including `payment_follow_ups`, `sales_quotations`, `sales_quotation_items`, `party_notes`, `party_documents`, `saved_custom_reports`, `invoice_verification_tokens`, `invoice_otp_sessions`) are omitted from [`TABLE_SYNC_ORDER`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-sync.ts#L14-L93) and are never persisted to Firestore.

---

## 1. Complete Application Architecture & Current Data-Fetching Strategy

### 1.1 Runtime Database & Persistence Topology

| Layer | Technology | File Reference | Role in Production |
| :--- | :--- | :--- | :--- |
| **Client Auth** | `firebase/auth` | [`src/lib/firebase-client.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/firebase-client.ts#L1-L20) | Google/Email sign-in; sends ID token to `/api/auth/firebase`. |
| **Client Firestore** | None | [`firestore.rules`](file:///d:/Coding/Mera%20Vyapar/firestore.rules#L8-L13) | **Blocked** (`allow read, write: if false;`). Zero `firebase/firestore` imports in `src/`. |
| **Server Runtime DB** | `node:sqlite` (`DatabaseSync`) | [`src/lib/db.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/db.ts#L2153-L2164) | Executes all synchronous SQL queries for SSR & API routes. |
| **Cloud Persistence** | `firebase-admin/firestore` | [`src/lib/firestore-admin.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-admin.ts#L60-L67), [`src/lib/firestore-sync.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-sync.ts#L1-L668) | Whole-DB mirror: cold-start `ensureFirestoreHydrated()` + mutation `flushFirestoreSync()`. |
| **Unused DALs** | `firebase-admin/firestore`, `pg` | [`src/lib/firestore-dal.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-dal.ts), [`src/lib/pg.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/pg.ts) | Dead/scaffolded code; zero production callers. |

### 1.2 Request & Data-Fetching Flow

1. **Server-Side Rendering (SSR)**:
   - [`next.config.ts`](file:///d:/Coding/Mera%20Vyapar/next.config.ts#L4-L5) enables `cacheComponents: true` and `partialPrefetching: true`.
   - [`src/app/(app)/layout.tsx`](file:///d:/Coding/Mera%20Vyapar/src/app/(app)/layout.tsx#L11-L19) wraps all authenticated routes in `<AuthenticatedShell>`, calling `await requireSession()`.
   - Every `(app)/*/page.tsx` calls `await connection()` followed by `await requireSession()`, which invokes [`getSessionContext()`](file:///d:/Coding/Mera%20Vyapar/src/lib/auth.ts#L222-L223) → `await hydrateDbFromFirestore()`.
   - Page components then run synchronous SQLite queries via service modules (`dashboard-service.ts`, `sales-service.ts`, etc.) and pass `initialData` to Client Components.
2. **Client-Side Hydration & Sync (`LiveSyncProvider`)**:
   - [`AppLayout`](file:///d:/Coding/Mera%20Vyapar/src/components/app/app-layout.tsx#L42-L45) mounts `<LiveSyncProvider businessId={...} userEmail={...}>`.
   - On mount, [`LiveSyncProvider`](file:///d:/Coding/Mera%20Vyapar/src/components/app/live-sync-provider.tsx#L218-L229) checks `localStorage` (`mv_tenant_<email>__<businessId>`). If missing, it calls `GET /api/sync` (`cache: "no-store"`), which executes 15+ SQLite queries and returns up to 200 sales, 200 purchases, 200 transactions, and **all** products, customers, suppliers, accounts, and audit logs.
   - Any mutation calls [`notifyDataChanged()`](file:///d:/Coding/Mera%20Vyapar/src/components/app/live-sync-provider.tsx#L55-L65), dispatching `mv:sync` and posting to `BroadcastChannel("mv-live-sync")`, which triggers `GET /api/sync` again.
3. **Global Shell Fetches**:
   - [`GlobalAnnouncements`](file:///d:/Coding/Mera%20Vyapar/src/components/global-announcements.tsx#L22-L31) fetches `GET /api/public/plans` (`cache: "no-store"`) on mount, which calls `await hydrateDbFromFirestore()`.
   - [`AppHeader`](file:///d:/Coding/Mera%20Vyapar/src/components/app/app-header.tsx#L96-L109) fetches `GET /api/notifications` on mount.

---

## 2. Page-Wise Firestore Queries & Estimated Document Reads

> **Important Distinction (HTTP Requests vs. Billable Firestore Operations):**  
> Because Firestore is only accessed via `ensureFirestoreHydrated()` (cold container) and `flushFirestoreSync()` (writes), **warm-container HTTP requests (`GET /api/*` and SSR navigations) incur 0 billable Firestore reads**. However, **every cold container start** (frequent on serverless platforms like Vercel, or after server restarts) incurs **1 full scan of all 78 Firestore collections across all tenants**.

Let $N_{\text{total}}$ = total documents across all 78 collections for **all tenants combined** (e.g., for 100 tenants × 500 docs avg = 50,000 docs; for 1,000 tenants × 500 docs = 500,000 docs).

| Route / Page | SSR / Mount HTTP Calls | Warm Container Firestore Reads | Cold Container Firestore Reads | Repeated Visit / Navigation (Warm) | Refresh (F5) (Warm vs Cold) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `/dashboard` | SSR (`requireSession` + 7 service calls) + `/api/notifications` + `/api/public/plans` + optional `/api/sync` | **0** | **$2 + N_{\text{total}}$** (1× via `ensureFirestoreHydrated`) | **0** (HTTP: SSR + `AppSidebar` prefetch) | Warm: **0** / Cold: **$2 + N_{\text{total}}$** |
| `/sales` | SSR + duplicate mount `GET /api/sales` + `/api/sync` sync-effect refetch | **0** | **$2 + N_{\text{total}}$** | **0** (HTTP: SSR + 2× `/api/sales`) | Warm: **0** / Cold: **$2 + N_{\text{total}}$** |
| `/purchase` | SSR + duplicate mount `GET /api/purchases` + `/api/sync` sync-effect refetch | **0** | **$2 + N_{\text{total}}$** | **0** (HTTP: SSR + 2× `/api/purchases`) | Warm: **0** / Cold: **$2 + N_{\text{total}}$** |
| `/inventory` | SSR + duplicate mount `GET /api/inventory` + `/api/sync` sync-effect refetch | **0** | **$2 + N_{\text{total}}$** | **0** (HTTP: SSR + 2× `/api/inventory`) | Warm: **0** / Cold: **$2 + N_{\text{total}}$** |
| `/customers` | SSR + duplicate mount `GET /api/customers` + `/api/sync` sync-effect refetch | **0** | **$2 + N_{\text{total}}$** | **0** (HTTP: SSR + 2× `/api/customers`) | Warm: **0** / Cold: **$2 + N_{\text{total}}$** |
| `/suppliers` | SSR + duplicate mount `GET /api/suppliers` | **0** | **$2 + N_{\text{total}}$** | **0** (HTTP: SSR + 1× `/api/suppliers`) | Warm: **0** / Cold: **$2 + N_{\text{total}}$** |
| `/accounts` | SSR + tab-switch `GET /api/accounts*` | **0** | **$2 + N_{\text{total}}$** | **0** | Warm: **0** / Cold: **$2 + N_{\text{total}}$** |
| `/gst-tax` | SSR + tab-switch `GET /api/gst*` | **0** | **$2 + N_{\text{total}}$** | **0** | Warm: **0** / Cold: **$2 + N_{\text{total}}$** |
| `/reports` | SSR + filter/tab `GET /api/reports` | **0** | **$2 + N_{\text{total}}$** | **0** | Warm: **0** / Cold: **$2 + N_{\text{total}}$** |
| `/transactions` | SSR (`listAllTransactions`) + `syncData` override | **0** | **$2 + N_{\text{total}}$** | **0** | Warm: **0** / Cold: **$2 + N_{\text{total}}$** |
| `/dues` | SSR (`getDuesAndDefaulters`) | **0** | **$2 + N_{\text{total}}$** | **0** | Warm: **0** / Cold: **$2 + N_{\text{total}}$** |
| `/follow-ups` | SSR + filter `GET /api/follow-ups` | **0** | **$2 + N_{\text{total}}$** | **0** | Warm: **0** / Cold: **$2 + N_{\text{total}}$** |
| `/settings`, `/plans`, `/company`, `/profile` | SSR (`requireSession` + settings/company/usage queries) | **0** | **$2 + N_{\text{total}}$** | **0** | Warm: **0** / Cold: **$2 + N_{\text{total}}$** |
| `/su` (Super Admin) | `GET /api/su/control`, `GET /api/su/monitoring` | **0** | **$2 + N_{\text{total}}$** | **0** | Warm: **0** / Cold: **$2 + N_{\text{total}}$** |
| `/login`, `/signup`, `/` | `POST /api/auth/login`, `POST /api/auth/firebase`, `GET /api/public/plans` | **0** | **$2 + N_{\text{total}}$** | **0** | Warm: **0** / Cold: **$2 + N_{\text{total}}$** |

> **Note on `hydrateSingleSessionFromFirestore` ([`src/lib/auth.ts:252-265`](file:///d:/Coding/Mera%20Vyapar/src/lib/auth.ts#L252-L265)):** If `ensureFirestoreHydrated()` is in cooldown or failed on Vercel, `getSessionContext()` falls back to `hydrateSingleSessionFromFirestore()` ([`src/lib/firestore-sync.ts:292-365`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-sync.ts#L292-L365)), which executes **3 single-doc `.get()`s + 1 filtered `business_members` `.get()`** (`3 + M` reads).

---

## 3. Complete Inventory of Firestore Operations (File Paths & Line Numbers)

### 3.1 Client SDK (`firebase/firestore`)
- `getDoc`, `getDocs`, `onSnapshot`, `setDoc`, `addDoc`, `updateDoc`, `deleteDoc`, `writeBatch`, `runTransaction`: **0 occurrences** in the entire repository.

### 3.2 Admin SDK (`firebase-admin/firestore`)

| File Path | Line(s) | Method / Operation | Context & Scope |
| :--- | :--- | :--- | :--- |
| [`src/lib/firestore-admin.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-admin.ts#L62) | 62 | `getFirestore(getFirebaseAdminApp())` | Singleton Firestore Admin initialization (`ignoreUndefinedProperties: true`). |
| [`src/lib/firestore-sync.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-sync.ts#L188-L197) | 188, 192, 194, 197 | `fsDb.batch()`, `batch.set()`, `batch.delete()`, `batch.commit()` | Chunked batch writes (max 450 ops/batch) inside `commitBatches()`. |
| [`src/lib/firestore-sync.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-sync.ts#L299) | 299 | `.collection("sessions").doc(...).get()` | `hydrateSingleSessionFromFirestore()` session lookup. |
| [`src/lib/firestore-sync.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-sync.ts#L311) | 311 | `.collection("users").doc(...).get()` | `hydrateSingleSessionFromFirestore()` user lookup. |
| [`src/lib/firestore-sync.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-sync.ts#L312) | 312 | `.collection("businesses").doc(...).get()` | `hydrateSingleSessionFromFirestore()` active business lookup. |
| [`src/lib/firestore-sync.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-sync.ts#L313-L316) | 313–316 | `.collection("business_members").where("user_id", "==", ...).get()` | `hydrateSingleSessionFromFirestore()` user memberships query. |
| [`src/lib/firestore-sync.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-sync.ts#L375) | 375 | `.collection("businesses").limit(1).get()` | `ensureFirestoreHydrated()` empty-DB bootstrap check. |
| [`src/lib/firestore-sync.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-sync.ts#L376) | 376 | `.collection("users").limit(1).get()` | `ensureFirestoreHydrated()` empty-DB bootstrap check. |
| [`src/lib/firestore-sync.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-sync.ts#L398) | 398 | `fsDb.collection(table).get()` | **Full-collection scan** across all 78 tables in `TABLE_SYNC_ORDER` (concurrency 10). |
| [`src/lib/firestore-sync.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-sync.ts#L541) | 541 | `fsDb.collection(table).count().get()` | Aggregation count per table in `migrateSqliteToFirestore()`. |
| [`src/lib/firestore-sync.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-sync.ts#L627-L633) | 627–633 | `fsDb.collection(...).get()` (7 collections) | Full-collection scans in `reconcileSqliteAndFirestore()` (`businesses`, `users`, `products`, `sales_invoices`, `purchase_invoices`, `customers`, `suppliers`). |
| [`src/lib/firestore-dal.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-dal.ts#L44) | 44 | `.collection(collectionName).doc(options.startAfterId).get()` | *(Unused in prod)* Cursor lookup in `listTenantDocs()`. |
| [`src/lib/firestore-dal.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-dal.ts#L53) | 53 | `query.get()` | *(Unused in prod)* Tenant-filtered list in `listTenantDocs()`. |
| [`src/lib/firestore-dal.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-dal.ts#L69) | 69 | `.collection(collectionName).doc(docId).get()` | *(Unused in prod)* Single-doc read in `getTenantDoc()`. |
| [`src/lib/firestore-dal.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-dal.ts#L90-L103) | 90, 91, 98 | `db.runTransaction()`, `tx.get()`, `tx.set(..., { merge: true })` | *(Unused in prod)* Atomic tenant upsert in `upsertTenantDoc()`. |
| [`src/lib/firestore-dal.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-dal.ts#L117-L126) | 117, 118, 124 | `db.runTransaction()`, `tx.get()`, `tx.delete()` | *(Unused in prod)* Atomic tenant delete in `deleteTenantDoc()`. |
| [`src/lib/firestore-dal.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-dal.ts#L133) | 133 | `db.runTransaction(fn)` | *(Unused in prod)* `runTenantTransaction()` wrapper. |
| [`tests/firestore-dal.test.ts`](file:///d:/Coding/Mera%20Vyapar/tests/firestore-dal.test.ts#L92-L97) | 92–97 | `runTenantTransaction`, `tx.get()`, `tx.set()` | Unit test exercising `firestore-dal.ts`. |

---

## 4. Duplicate Queries, Unnecessary Refetching & `useEffect` Dependency Issues

### 4.1 Double `requireSession()` per SSR Page Load
- [`src/app/(app)/layout.tsx:12`](file:///d:/Coding/Mera%20Vyapar/src/app/%28app%29/layout.tsx#L12) calls `await requireSession()`.
- Every child page (`dashboard/page.tsx:172`, `sales/page.tsx:733`, `inventory/page.tsx:367`, `customers/page.tsx:128`, `suppliers/page.tsx`, `purchase/page.tsx:553`, `accounts/page.tsx`, `gst-tax/page.tsx:298`, `reports/page.tsx:633`, `transactions/page.tsx`, `dues/page.tsx:207`, `follow-ups/page.tsx:246`, `settings/page.tsx`, `plans/page.tsx:421`, `company/page.tsx`, `profile/page.tsx:489`) calls `await requireSession()` **a second time**.
- Because `getSessionContext()` is not wrapped in React `cache()`, it re-runs `hydrateDbFromFirestore()` + 2 SQLite queries (`sessions` JOIN `users`, `business_members` JOIN `businesses` LEFT JOIN `company_branches`) twice per navigation.

### 4.2 Redundant Mount & `syncData?.syncedAt` Fetches in SSR-Hydrated Client Components
All 5 major transactional pages receive full `initialData` from SSR, yet immediately refetch via HTTP on mount and/or double-fire on filter changes:

| Component | Mount Refetch | `syncData?.syncedAt` Double-Fire Bug | Impact |
| :--- | :--- | :--- | :--- |
| [`SalesClient`](file:///d:/Coding/Mera%20Vyapar/src/components/sales/sales-client.tsx#L195-L223) | Lines 218–223 (`setTimeout(..., 180)`) | Lines 211–215 depend on `[syncData?.syncedAt, refreshSalesData]`. Changing `searchQuery`/`activeCategory`/`datePreset` recreates `refreshSalesData`, firing **both** `useEffect`s (2× `GET /api/sales`). | 2–3× HTTP requests per load/filter. |
| [`PurchaseClient`](file:///d:/Coding/Mera%20Vyapar/src/components/purchase/purchase-client.tsx#L193-L204) | Lines 193–198 (`setTimeout(..., 180)`) | Lines 200–204 depend on `[syncData?.syncedAt, refreshPurchases]`. Recreating `refreshPurchases` fires 2× `GET /api/purchases`. | 2–3× HTTP requests per load/filter. |
| [`InventoryClient`](file:///d:/Coding/Mera%20Vyapar/src/components/inventory/inventory-client.tsx#L250-L290) | Lines 257–290 (`fetch('/api/inventory?...')`) | Lines 250–255 depend on `[syncData?.syncedAt, fetchInventory]`. Changing any filter recreates `fetchInventory`; if `syncData?.syncedAt` is set, it only skips if `lastSyncedRef.current === syncData.syncedAt`, but initial mount still fires `fetchInventory` + lines 257–290 (`2×` initial fetches). | 2× HTTP requests on mount. |
| [`CustomersClient`](file:///d:/Coding/Mera%20Vyapar/src/components/customers/customers-client.tsx#L145-L172) | Lines 151–172 (`fetch('/api/customers?...')`) | Lines 145–149 depend on `[syncData?.syncedAt, refreshCustomers]`. Fires 2× on mount (when `localStorage` snapshot exists) and 2× on every filter/page change. | 2–3× HTTP requests per load/filter. |
| [`SuppliersClient`](file:///d:/Coding/Mera%20Vyapar/src/components/suppliers/suppliers-client.tsx#L130-L150) | Lines 130–150 (`fetch('/api/suppliers?...')`) | Unconditional `fetch` on mount despite `initialData` SSR prop. | 1× extra HTTP request on every visit. |

### 4.3 `AppSidebar` Aggressive Prefetching
- [`src/components/app/app-sidebar.tsx:100-105`](file:///d:/Coding/Mera%20Vyapar/src/components/app/app-sidebar.tsx#L100-L105) calls `router.prefetch(item.href)` for **every visible menu item** (~14 routes) on mount, triggering RSC prefetch requests for every `(app)` page simultaneously.

### 4.4 `GlobalAnnouncements` Uncached Fetch
- [`src/components/global-announcements.tsx:22-31`](file:///d:/Coding/Mera%20Vyapar/src/components/global-announcements.tsx#L22-L31) calls `fetch("/api/public/plans", { cache: "no-store" })` on every layout mount, even though announcements and plans rarely change.

---

## 5. Realtime Listener Lifecycle, Subscriptions & Cleanup

- **Firestore `onSnapshot` listeners:** **0** across the entire codebase.
- **Custom Event & `BroadcastChannel` Subscriptions:**
  - [`LiveSyncProvider`](file:///d:/Coding/Mera%20Vyapar/src/components/app/live-sync-provider.tsx#L231-L257): Registers `window.addEventListener("mv:sync", ...)` and `new BroadcastChannel("mv-live-sync")`, properly cleaned up in `return () => { window.removeEventListener(...); channel?.close(); }`.
  - [`AppLayout`](file:///d:/Coding/Mera%20Vyapar/src/components/app/app-layout.tsx#L34-L38): Registers `mv:open-plans` listener with cleanup.
  - [`AppHeader`](file:///d:/Coding/Mera%20Vyapar/src/components/app/app-header.tsx#L112-L139): Registers `keydown` and `mousedown` listeners with cleanup.
  - [`MonitoringCenter`](file:///d:/Coding/Mera%20Vyapar/src/components/su/monitoring-center.tsx#L101-L110): Runs `setInterval` polling `/api/su/monitoring` when `refreshSec > 0` and `!document.hidden`, properly cleared on unmount.
- **Cleanup Bug / Leak Risk:** No missing `unsubscribe` / `removeEventListener` leaks were found in React components. However, [`LiveSyncProvider`](file:///d:/Coding/Mera%20Vyapar/src/components/app/live-sync-provider.tsx#L218-L229) resets `inFlightRef.current = null` on `businessId` change without aborting the previous `fetch("/api/sync")` via `AbortController` (mitigated by `activeBusinessRef.current !== targetBizId` check at lines 136 & 169).

---

## 6. Current Caching Implementation, Lifetime, Invalidation & Persistence

| Cache Layer | Storage | Lifetime / TTL | Invalidation Strategy | Gaps & Risks |
| :--- | :--- | :--- | :--- | :--- |
| **Server SQLite Mirror** | `.data/mera-vyapar.db` (or `/tmp/mera-vyapar-data/`) | Process/container lifetime (`globalThis.__mvFirestoreHydrated`) | None for external writes; local writes mark `globalThis.__mvDirtyTables` | **Multi-instance stale reads:** Two serverless containers never invalidate each other's `__mvFirestoreHydrated` flag. |
| **Sync Diff Hashes** | `globalThis.__mvSyncedHashes` (in-memory `Map`) | Process/container lifetime | Updated after `flushFirestoreSync` | **Cold-write amplification:** Empty if `ensureFirestoreHydrated` didn't run, causing full-table rewrites. |
| **Client Tenant Snapshot** | `localStorage` (`mv_tenant_<email>__<bizId>`) | Indefinite until logout (`clearAllTenantSnapshots()`) | Overwritten on `triggerSync()` or `mutateSyncData()` | Truncates `transactions`, `sales`, `purchases` to `.slice(0, 200)` ([`live-sync-provider.tsx:84-90`](file:///d:/Coding/Mera%20Vyapar/src/components/app/live-sync-provider.tsx#L84-L90)); if `localStorage` has stale data from another device, `LiveSyncProvider` **skips** initial `/api/sync` fetch ([`lines 220-225`](file:///d:/Coding/Mera%20Vyapar/src/components/app/live-sync-provider.tsx#L220-L225)). |
| **Firebase Public Certs** | In-memory `cachedCerts` in [`firebase-admin.ts:6-23`](file:///d:/Coding/Mera%20Vyapar/src/lib/firebase-admin.ts#L6-L23) | HTTP `Cache-Control: max-age` (default 1h) | Automatic expiry | Properly cached. |
| **SU Monitoring Client** | [`client-controller.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/telemetry/client-controller.ts) | Short in-memory TTL + request dedup | `bypassCache` flag | Only used in `/su` monitoring, not in main app. |
| **Next.js Route/Data Cache** | Disabled (`connection()` + `no-store`) | 0s | None | `cacheComponents: true` is enabled in `next.config.ts`, but zero `"use cache"` directives exist. |

---

## 7. Dashboard & Report Calculations Scanning Entire Collections

### 7.1 Firestore-Level Full Scans
1. [`ensureFirestoreHydrated`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-sync.ts#L398): Scans **all 78 collections** (`fsDb.collection(table).get()`) without `where("business_id", "==", ...)` or `limit()`.
2. [`reconcileSqliteAndFirestore`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-sync.ts#L625-L653): Scans 7 entire collections (`businesses`, `users`, `products`, `sales_invoices`, `purchase_invoices`, `customers`, `suppliers`) in memory to sum balances and totals.

### 7.2 SQLite-Level Unbounded / Heavy Scans (Dashboard & Reports)
1. **Dashboard SSR & `/api/dashboard`** ([`src/app/(app)/dashboard/page.tsx:176-184`](file:///d:/Coding/Mera%20Vyapar/src/app/%28app%29/dashboard/page.tsx#L176-L184), [`src/app/api/dashboard/route.ts:72-78`](file:///d:/Coding/Mera%20Vyapar/src/app/api/dashboard/route.ts#L72-L78)):
   - Calls `getDashboardSummary()` **twice** (`last7days` and `thisMonth`), each invoking `getBalanceSheet()`, `getProfitAndLoss()`, and `listCashBankAccounts()`.
   - Calls `getPaymentFollowUpsDashboard(bizId).cards` just to extract summary card totals, which runs two unbounded `.all(businessId)` queries on `sales_invoices` and `payment_follow_ups` ([`src/lib/follow-ups-service.ts:110-139`](file:///d:/Coding/Mera%20Vyapar/src/lib/follow-ups-service.ts#L110-L139)).
2. **Dues & Defaulters** ([`src/lib/dues-service.ts:85-100`](file:///d:/Coding/Mera%20Vyapar/src/lib/dues-service.ts#L85-L100)): Fetches all unpaid `sales_invoices` (`balance_due > 0`) for the business and groups them in JS.
3. **`/api/sync`** ([`src/app/api/sync/route.ts:66-122`](file:///d:/Coding/Mera%20Vyapar/src/app/api/sync/route.ts#L66-L122)): Loads **all** `products`, **all** `customers`, **all** `suppliers`, **all** `account_groups`, **all** `account_ledgers`, **all** `expenses`, and **all** `cost_centres` without `LIMIT`.
4. **Super Admin Snapshot** ([`src/lib/su-control-service.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/su-control-service.ts)): Runs correlated subqueries across all `businesses` and `users` on every `/api/su/control` load.

---

## 8. Pagination, Query Limits, Indexes & Aggregation Queries

- **SQLite Indexes:** `src/lib/db.ts` defines 60+ well-structured `business_id`-prefixed indexes (e.g., `idx_sales_biz_date`, `idx_products_biz`, `idx_entries_biz_ledger`).
- **Firestore Indexes:** **No `firestore.indexes.json` exists** in the repository.
  - `hydrateSingleSessionFromFirestore` ([`firestore-sync.ts:313-315`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-sync.ts#L313-L315)) uses a single-field `.where("user_id", "==", ...)` (covered by automatic single-field index).
  - Unused [`listTenantDocs`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-dal.ts#L38-L51) combines `.where(scopeField, "==", businessId)` + `.orderBy(orderByField, orderDirection)`, which **would fail with `FAILED_PRECONDITION` in production** without composite indexes in `firestore.indexes.json`.
- **Pagination & Limits:**
  - `customers`, `suppliers`, `inventory`, `audit_logs`, and `reports` use SQLite `LIMIT`/`OFFSET` pagination (`pageSize: 10` or `15`).
  - `sales` (`getSalesTransactions`) and `purchase` (`getPurchaseBills`) filter by date preset; `/api/sync` caps `sales`, `purchases`, and `transactions` at `200`, but leaves `products`, `customers`, `suppliers`, `expenses`, and `account_ledgers` **unbounded**.
- **Firestore Aggregation Queries:** Only `migrateSqliteToFirestore` ([`firestore-sync.ts:541`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-sync.ts#L541)) uses `.count().get()`. Production code never uses `count()` or `sum()`/`average()` aggregations.

---

## 9. Authentication, Business Switching, Tenant Isolation & Repeated Queries

1. **Repeated Session/Permission Queries:** Every `(app)` page executes `requireSession()` twice (once in `(app)/layout.tsx:12`, once in `page.tsx`), plus `getSubscriptionState()` in `layout.tsx:13`.
2. **Business Switching** ([`src/app/api/auth/switch-business/route.ts:25-45`](file:///d:/Coding/Mera%20Vyapar/src/app/api/auth/switch-business/route.ts#L25-L45)):
   - Updates `sessions.active_business_id`, re-signs the HMAC `mv_session` cookie, writes an `audit_logs` row, and calls `await syncDbToFirestore()`.
   - Because `sessions` and `audit_logs` are marked dirty, `syncDbToFirestore()` scans all rows in `sessions` and `audit_logs` across all tenants to diff and flush.
3. **Tenant Isolation & Cross-Tenant Blast Radius:**
   - **API / SQLite layer:** Strong tenant isolation via `resolveTenantAuth()` / `getSessionContext()` and `WHERE business_id = ?` on queries.
   - **Firestore Sync layer (CRITICAL ARCHITECTURAL FLAW):** `ensureFirestoreHydrated()` pulls **every tenant's documents** into a single shared SQLite file per server container, and `flushFirestoreSync()` reads `SELECT * FROM <table>` across **all tenants**. A bug, cooldown, or unhydrated container affects all tenants simultaneously, and multi-container deployments (e.g., Vercel) will experience split-brain SQLite states until cold starts re-read the entire database.

---

## 10. Unnecessary Writes, Unchanged Updates & Excessive Saves

1. **Unpopulated `__mvSyncedHashes` Full-Table Rewrite Risk** ([`firestore-sync.ts:241-253`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-sync.ts#L241-L253)):
   - If a serverless container hydrates via `hydrateSingleSessionFromFirestore` (which does **not** populate `__mvSyncedHashes`) or if `ensureFirestoreHydrated` fails/enters cooldown, any subsequent write to a table (e.g., creating 1 `sessions` row or 1 `sales_invoices` row) causes `prevMap.get(docId) !== h` to be `true` for **every row in that table**, batch-writing unchanged documents for all tenants.
2. **50 ms Auto-Flush Timer + Explicit `withFirestoreFlush`** ([`firestore-sync.ts:162-167`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-sync.ts#L162-L167), [`db.ts:2176-2189`](file:///d:/Coding/Mera%20Vyapar/src/lib/db.ts#L2176-L2189)):
   - Every SQLite write schedules a 50 ms `flushFirestoreSync`, while routes also call `withFirestoreFlush()`. Although `globalThis.__mvFlushPromise` serializes concurrent flushes, any multi-step operation that takes >50 ms triggers an intermediate background flush of partially mutated tables, followed by a second flush at the end of `withFirestoreFlush()`.
3. **Read-Path Session Mutation** ([`src/lib/auth.ts:351-356`](file:///d:/Coding/Mera%20Vyapar/src/lib/auth.ts#L351-L356)):
   - `getSessionContext()` runs `UPDATE sessions SET active_business_id = ?` if the active business is no longer valid, marking `sessions` dirty during a `GET`/SSR read.
4. **Auth Cookie Writes:** `setSessionCookie()` (`auth.ts:200`) and `clearSessionCookie()` (`auth.ts:214`) synchronously call `await syncDbToFirestore()`.
5. **Missing Tables in `TABLE_SYNC_ORDER`:** 8 tables (`saved_custom_reports`, `party_notes`, `party_documents`, `sales_quotations`, `sales_quotation_items`, `invoice_verification_tokens`, `invoice_otp_sessions`, `payment_follow_ups`) are excluded from `TABLE_SYNC_ORDER`, so writes to them never reach Firestore.

---

## 11. Estimated Database Usage (100 / 1,000 / 10,000 DAU)

### Explicit Assumptions (Static Code Estimate)
- **Workload per DAU/day:** 1 login/session start, 8 page navigations, 12 invoices/payments/stock mutations, 15 `GET /api/*` requests.
- **Average data per tenant:** 400 documents across all 78 collections (growing over time; assumes 1 tenant per 1.5 DAU).
- **Serverless Cold-Start Rate:**
  - *Scenario A (Single persistent Node server, 1 restart/day):* 1 cold hydration/day.
  - *Scenario B (Serverless / Vercel, ~10% of requests hit cold containers or scale-out isolates):* Every cold container triggers `ensureFirestoreHydrated()` reading **all** documents across **all** tenants ($N_{\text{total}}$).
- **Writes per mutation:** Average 4 tables dirtied per business transaction (e.g., `sales_invoices`, `sales_items`, `products`, `stock_movements`, `accounting_vouchers`, `accounting_entries`, `audit_logs`, `activities` → 4–10 docs written when `__mvSyncedHashes` is warm; **entire table** if `__mvSyncedHashes` is cold).

| Metric (Daily) | 100 DAU (~67 Tenants, ~26.8k Docs) | 1,000 DAU (~667 Tenants, ~266.8k Docs) | 10,000 DAU (~6,667 Tenants, ~2.67M Docs) |
| :--- | :--- | :--- | :--- |
| **HTTP Requests / Day** | ~3,500 | ~35,000 | ~350,000 |
| **Firestore Reads (Persistent Server, 1 cold start/day)** | ~26,800 reads | ~266,800 reads | ~2,666,800 reads |
| **Firestore Reads (Serverless, 50 / 300 / 1,500 cold starts/day)** | **~1.34M reads/day** | **~80.0M reads/day** | **~4.0B reads/day** *(Catastrophic / Quota Exhaustion)* |
| **Firestore Writes (Warm `__mvSyncedHashes`, ~6 docs/mutation)** | ~7,200 writes | ~72,000 writes | ~720,000 writes |
| **Firestore Writes (Cold `__mvSyncedHashes` bug, 5% of mutations)** | ~100k+ writes | ~1M+ writes | ~10M+ writes |

> **Key Finding:** On any serverless/multi-instance deployment, `ensureFirestoreHydrated()` scales **quadratically** ($O(\text{Cold Starts} \times \text{Tenants} \times \text{Docs/Tenant})$), guaranteeing `RESOURCE_EXHAUSTED` (already anticipated by the 5-minute cooldown in [`firestore-sync.ts:114-118`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-sync.ts#L114-L118)).

---

## 12. Recommended Centralized Caching Architecture

Compatible with `next@16.4.6` (`cacheComponents: true`), `react@19.3.0`, and `firebase-admin`:

1. **Replace Whole-DB Mirror with Direct Tenant-Scoped Backend (Firestore DAL or PostgreSQL):**
   - Eliminate `ensureFirestoreHydrated()` and `flushFirestoreSync()`.
   - Either activate [`src/lib/pg.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/pg.ts) + [`base-repo.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/repositories/base-repo.ts) for relational accounting/inventory ACID transactions, **or** migrate runtime reads/writes to tenant-scoped Firestore subcollections (`businesses/{businessId}/...`) via [`src/lib/firestore-dal.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-dal.ts) with `firestore.indexes.json`.
2. **Server-Side Request & Cross-Request Caching (Next.js 16):**
   - Wrap `getSessionContext()` in React's `cache()` so `(app)/layout.tsx` and `(app)/*/page.tsx` share **one** auth/session resolution per request.
   - Use Next.js 16 `"use cache"` + `cacheLife(...)` + `cacheTag(\`biz:\${businessId}:...\`)` for read-heavy, slow-changing data (`saas_plans`, `saas_announcements`, `business_preferences`, `gst_business_configs`, `account_groups`, `hsn_sac_master`), invalidated via `revalidateTag()` on mutation.
3. **Client-Side Query & Mutation Cache:**
   - Replace ad-hoc `useEffect(() => fetch(...))` + `LiveSyncProvider`'s monolithic `/api/sync` dump with a lightweight centralized query cache (e.g., `@tanstack/react-query` or a typed `QueryController` generalizing [`src/lib/telemetry/client-controller.ts`](file:///d:/Coding/Mera%20Vyapar/src/lib/telemetry/client-controller.ts)):
     - Keyed by `[businessId, resource, params]`.
     - Hydrated with SSR `initialData` (`initialDataUpdatedAt: Date.now()`, `staleTime: 30_000`) to **eliminate mount refetches**.
     - Targeted invalidation on mutation (e.g., creating a sale invalidates `["sales"]`, `["dashboard"]`, `["inventory"]`, `["customers"]`—**not** a full `/api/sync` dump).

---

## 13. Page-Wise Recommended Cache Freshness, Invalidation & Realtime Requirements

| Page / Resource | Recommended Freshness (`staleTime` / TTL) | Invalidation Trigger | Realtime Required? |
| :--- | :--- | :--- | :--- |
| **Session & Permissions** | Per-request `React.cache()` (SSR) | `switch-business`, `logout`, role update | No |
| **Public Plans & Announcements** | Server `"use cache"` (`hours`), Client `30 min` | SU Control update (`revalidateTag("public:plans")`) | No |
| **Dashboard KPIs & Charts** | `30–60s` (`stale-while-revalidate`) | Sale, Purchase, Expense, Payment, Return mutation | **No** (optimistic/targeted invalidate) |
| **Sales / POS & Purchases** | SSR `initialData` (`30s`), Product catalog `2 min` | Invoice/Bill create, cancel, return, stock adjust | **Stock check at submit** (server atomic tx) |
| **Inventory & Stock** | `30s` (list), `5 min` (units/categories) | Stock movement, Sale, Purchase, Transfer | **Atomic server-side check** on mutation |
| **Customers & Suppliers** | `60s` | Party edit, Payment, Invoice/Bill create | No |
| **Accounts, Ledgers & Vouchers** | `60s` (reports), `5 min` (groups/ledgers) | Voucher post/reverse, Sale/Purchase/Payment | No |
| **GST & Tax / Reports** | `2–5 min` (configs/HSN `1 hr`) | Invoice/Purchase/ITC/Config mutation | No |
| **Notifications** | `60s` + `visibilitychange` | Mark read, new alert | Optional (60s poll when tab visible) |

---

## 14. Prioritized Optimization Roadmap

### Critical (Do First)
1. **Eliminate Cold-Start Full-DB Hydration (`ensureFirestoreHydrated`)**: Replace 78-collection full scan in [`src/lib/firestore-sync.ts:367-471`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-sync.ts#L367-L471) with tenant-scoped queries (or PostgreSQL primary storage) so a cold start reads only the active tenant's session/required docs.
2. **Fix `flushFirestoreSync` Full-Table Rewrite & 50 ms Timer**: Prevent [`flushFirestoreSync`](file:///d:/Coding/Mera%20Vyapar/src/lib/firestore-sync.ts#L208-L290) from scanning `SELECT *` and rewriting entire tables when `__mvSyncedHashes` is empty; track dirty row IDs `(table, pk)` instead of whole table names.
3. **Sync the 8 Omitted Tables**: Add `payment_follow_ups`, `sales_quotations`, `sales_quotation_items`, `party_notes`, `party_documents`, `saved_custom_reports`, `invoice_verification_tokens`, `invoice_otp_sessions` to `TABLE_SYNC_ORDER` (or migrate them to the primary DB) to prevent silent data loss.

### High
4. **Remove Duplicate Mount & `syncData?.syncedAt` Refetches**: Fix `useEffect` hooks in `SalesClient`, `PurchaseClient`, `InventoryClient`, `CustomersClient`, and `SuppliersClient` so SSR `initialData` is not immediately refetched on mount or double-fetched on filter changes.
5. **Decommission Monolithic `GET /api/sync`**: Replace `LiveSyncProvider`'s 15-query `/api/sync` dump and `localStorage` 200-row truncated snapshot with targeted per-domain cache invalidation.
6. **Deduplicate `requireSession()`**: Wrap `getSessionContext()` in `React.cache()` so `(app)/layout.tsx` and child `page.tsx` execute it once per request.
7. **Remove Read-Path Writes**: Stop `getSessionContext()` ([`src/lib/auth.ts:351-356`](file:///d:/Coding/Mera%20Vyapar/src/lib/auth.ts#L351-L356)) from mutating `sessions` during SSR reads without explicit action, and avoid full-table Firestore flushes on `setSessionCookie`/`clearSessionCookie`.

### Medium
8. **Cache `/api/public/plans` & `GlobalAnnouncements`**: Add `"use cache"` + `Cache-Control: public, s-maxage=300, stale-while-revalidate=600` to `/api/public/plans`.
9. **Optimize Dashboard & Follow-up Queries**: Merge the two `getDashboardSummary()` calls or share `getBalanceSheet()`/`getProfitAndLoss()` results; replace `getPaymentFollowUpsDashboard(bizId).cards` on `/dashboard` with a lightweight SQL `SUM`/`COUNT` query.
10. **Add `firestore.indexes.json`**: Define composite indexes for all tenant-scoped `(business_id, ...)` queries in `firestore-dal.ts` before enabling direct Firestore queries.

### Low
11. **Tune `AppSidebar` Prefetching**: Replace eager `router.prefetch()` for all 14 routes on mount with Next.js `<Link>` hover/viewport prefetching.
12. **Add `AbortController` to Client Fetches**: Cancel stale in-flight requests on filter changes and business switching.

---

## 15. Before-and-After Estimated Document Reads & Writes

Assuming **1,000 DAU (~667 tenants, ~266.8k total docs)** on a serverless deployment (300 cold starts/day, 12,000 mutations/day, 15,000 page/API reads/day):

| Operation | Before (Current Architecture) | After (Tenant-Scoped + Caching Roadmap) | Reduction |
| :--- | :--- | :--- | :--- |
| **Cold-Start / Auth Hydration** | ~80,000,000 reads/day (300 × 266.8k) | ~900 reads/day (300 × 3 session/user/biz docs) | **>99.9%** |
| **Page Navigation & List Reads** | 0 (warm) / 266.8k (cold) + 2–3× HTTP refetch | ~150,000–300,000 targeted reads/day (paginated `limit(10-25)` + 30–60s cache) | **>99% total reads** vs cold-start model |
| **Mutations (Writes)** | ~72,000–1,000,000+ writes/day (amplified by cold `__mvSyncedHashes`) | ~48,000–72,000 targeted writes/day (only changed docs, 0 unchanged rewrites) | **30–93%** |
| **HTTP Requests (Client → API)** | ~35,000/day (with mount refetches + `/api/sync` + `/api/public/plans`) | ~14,000/day (SSR `initialData` + cached plans + targeted invalidation) | **~60%** |

---

## 16. Testing & Verification Strategy

To ensure optimizations do not introduce stale financial data, incorrect stock balances, security leaks, or broken functionality:

1. **Financial & Stock Consistency Tests**:
   - **Atomic Stock & Ledger Verification:** Run concurrent sale/purchase/return tests verifying `products.stock_qty`, `stock_movements`, `customers.balance`, `suppliers.balance`, and `accounting_entries` remain balanced (`SUM(debit) == SUM(credit)`) under atomic transactions (`runTenantTransaction` / `withTenantTx`).
   - **Post-Mutation Freshness:** Assert that immediately after `POST /api/sales`, `POST /api/purchases`, or `POST /api/inventory/adjust`, subsequent reads on `/dashboard`, `/sales`, `/inventory`, and `/dues` reflect the updated balance/stock within 0 ms (via cache tag invalidation, never serving stale cached balances).
2. **Multi-Tenant Security & Isolation Tests**:
   - Retain and expand [`tests/firestore-dal.test.ts`](file:///d:/Coding/Mera%20Vyapar/tests/firestore-dal.test.ts) to verify cross-tenant read/write/delete rejection (`businessA` vs `businessB`).
   - Verify cache keys on both server (`cacheTag(\`biz:\${businessId}:...\`)`) and client (`[businessId, ...]`) include `businessId` and are purged on `POST /api/auth/switch-business` and `POST /api/auth/logout`.
3. **Read/Write Budget & Regression Verification**:
   - Instrument `firestore-admin.ts` / `telemetry/collector.ts` in staging to assert **0 full-collection scans** (`collection.get()` without `where`/`limit`) and **<15 Firestore reads per cold session**.
   - Run Playwright/integration smoke tests across all 16 `(app)` pages asserting **0 duplicate `/api/*` requests** on initial page load.
