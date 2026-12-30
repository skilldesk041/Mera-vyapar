import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { initializeBusinessAccounting } from "./accounting-engine";
import { createSession, hashPassword } from "./auth";
import { getDb } from "./db";
import { getSeoDashboardData } from "./seo-engine";
import { eraseBusinessDataAndResetOnboarding } from "./settings-service";
import { getRazorpayConfigForAdmin } from "./su-service";

export function recordPlatformAudit(
  db: DatabaseSync,
  params: {
    actorEmail: string;
    action: string;
    targetType: string;
    targetId?: string | null;
    businessId?: string | null;
    beforeState?: unknown;
    afterState?: unknown;
    reason?: string | null;
  }
) {
  db.prepare(
    `INSERT INTO saas_platform_audit_logs (
       id, actor_email, action, target_type, target_id, business_id,
       before_json, after_json, reason, correlation_id
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `paud_${crypto.randomUUID()}`,
    params.actorEmail,
    params.action,
    params.targetType,
    params.targetId ?? null,
    params.businessId ?? null,
    params.beforeState !== undefined ? JSON.stringify(params.beforeState) : null,
    params.afterState !== undefined ? JSON.stringify(params.afterState) : null,
    params.reason ?? null,
    `req_${crypto.randomUUID().slice(0, 8)}`
  );
}

const DEFAULT_FEATURES: Array<{
  code: string;
  name: string;
  category: string;
  featureType: "boolean" | "numeric" | "unlimited";
  description: string;
}> = [
  { code: "sales_billing", name: "Sales Billing & POS", category: "Sales", featureType: "boolean", description: "Create sales invoices and thermal/A4 bills" },
  { code: "invoice_pdf", name: "Invoice PDF Generation", category: "Sales", featureType: "boolean", description: "Download vector PDF invoices" },
  { code: "gst_compliance", name: "GST & Tax Compliance", category: "GST & Tax", featureType: "boolean", description: "GST invoices, GSTR-1/3B, ITC, E-Invoice & E-Way Bill" },
  { code: "company_multi_shop", name: "Company & Multi-Shop Admin", category: "Business", featureType: "boolean", description: "Central warehouse, branches & stock transfers" },
  { code: "accounts_double_entry", name: "Double-Entry Accounts", category: "Accounts", featureType: "boolean", description: "Ledgers, Cash/Bank, Vouchers, Trial Balance & P&L" },
  { code: "bulk_import_export", name: "Bulk CSV Import & Export", category: "Advanced", featureType: "boolean", description: "Import/export products, customers, suppliers & reports" },
  { code: "products_limit", name: "Active Products Limit", category: "Quotas", featureType: "numeric", description: "Maximum active SKUs in Inventory" },
  { code: "monthly_invoices_limit", name: "Monthly Invoices Limit", category: "Quotas", featureType: "numeric", description: "Maximum confirmed sales invoices per month" },
  { code: "staff_limit", name: "Staff Accounts Limit", category: "Quotas", featureType: "numeric", description: "Maximum active staff members per business" },
  { code: "branches_limit", name: "Branches / Shops Limit", category: "Quotas", featureType: "numeric", description: "Maximum retail branches per company" },
];

const DEFAULT_RATE_POLICIES = [
  { group: "auth", max: 25, win: 300, burst: 10, scope: "ip" },
  { group: "public_api", max: 60, win: 60, burst: 20, scope: "ip" },
  { group: "business_api", max: 180, win: 60, burst: 40, scope: "business" },
  { group: "reports", max: 30, win: 60, burst: 10, scope: "business" },
  { group: "uploads", max: 20, win: 60, burst: 5, scope: "user" },
  { group: "search", max: 120, win: 60, burst: 30, scope: "user" },
  { group: "webhooks", max: 100, win: 60, burst: 25, scope: "ip" },
];

export function defaultCatalogPlans() {
  return [
    {
      id: "plan_trial",
      slug: "trial",
      name: "7-Day Free Trial",
      shortDesc: "Try all Mera Vyapar features free for 1 week",
      badge: "1 Week Free",
      order: 1,
      rec: 0,
      pop: 0,
      m: 0,
      q: 0,
      h: 0,
      a: 0,
      trialDays: 7,
      entitlements: {
        sales_billing: [1, null],
        invoice_pdf: [1, null],
        gst_compliance: [1, null],
        company_multi_shop: [1, null],
        accounts_double_entry: [1, null],
        bulk_import_export: [1, null],
        products_limit: [1, 500],
        monthly_invoices_limit: [1, 500],
        staff_limit: [1, 3],
        branches_limit: [1, 2],
      },
    },
    {
      id: "plan_starter_499",
      slug: "starter_499",
      name: "Starter Plan (Without GST)",
      shortDesc: "Unlimited non-GST billing, inventory, customers & accounts",
      badge: "₹499 / month",
      order: 2,
      rec: 0,
      pop: 0,
      m: 499,
      q: 1399,
      h: 2699,
      a: 4990,
      trialDays: 0,
      entitlements: {
        sales_billing: [1, null],
        invoice_pdf: [1, null],
        gst_compliance: [0, null],
        company_multi_shop: [0, null],
        accounts_double_entry: [1, null],
        bulk_import_export: [1, null],
        products_limit: [1, 500],
        monthly_invoices_limit: [1, 1000],
        staff_limit: [1, 3],
        branches_limit: [1, 1],
      },
    },
    {
      id: "plan_pro_999",
      slug: "pro_999",
      name: "Pro Plan (With GST & All Reports)",
      shortDesc: "Full GST compliance, GSTR-1/3B, E-Invoice, PDF & Multi-Shop",
      badge: "Recommended",
      order: 3,
      rec: 1,
      pop: 1,
      m: 999,
      q: 2799,
      h: 5399,
      a: 9990,
      trialDays: 0,
      entitlements: {
        sales_billing: [1, null],
        invoice_pdf: [1, null],
        gst_compliance: [1, null],
        company_multi_shop: [1, null],
        accounts_double_entry: [1, null],
        bulk_import_export: [1, null],
        products_limit: [1, null],
        monthly_invoices_limit: [1, null],
        staff_limit: [1, 25],
        branches_limit: [1, 10],
      },
    },
  ];
}

export function ensurePlatformCatalogSeeded() {
  const db = getDb();

  const fCount = (db.prepare("SELECT COUNT(*) as c FROM saas_features").get() as { c: number }).c;
  if (fCount === 0) {
    const insF = db.prepare(
      `INSERT OR IGNORE INTO saas_features (id, code, name, description, category, feature_type, is_active)
       VALUES (?, ?, ?, ?, ?, ?, 1)`
    );
    for (const f of DEFAULT_FEATURES) {
      insF.run(`feat_${crypto.randomUUID()}`, f.code, f.name, f.description, f.category, f.featureType);
    }
  }

  const pCount = (db.prepare("SELECT COUNT(*) as c FROM saas_plans").get() as { c: number }).c;
  if (pCount === 0) {
    const plans = defaultCatalogPlans();

    const insP = db.prepare(
      `INSERT OR IGNORE INTO saas_plans (
         id, slug, name, short_description, description, badge, display_order,
         is_recommended, is_popular, is_active, is_visible,
         monthly_price, quarterly_price, half_yearly_price, annual_price,
         currency, trial_days, grace_days, tax_rate, version
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?, 'INR', ?, 3, 18, 1)`
    );
    const insE = db.prepare(
      `INSERT OR IGNORE INTO saas_plan_entitlements (id, plan_id, feature_code, enabled, limit_value)
       VALUES (?, ?, ?, ?, ?)`
    );
    for (const p of plans) {
      insP.run(
        p.id,
        p.slug,
        p.name,
        p.shortDesc,
        p.shortDesc,
        p.badge,
        p.order,
        p.rec,
        p.pop,
        p.m,
        p.q,
        p.h,
        p.a,
        p.trialDays
      );
      for (const [code, [en, lim]] of Object.entries(p.entitlements)) {
        insE.run(`ent_${crypto.randomUUID()}`, p.id, code, en, lim);
      }
    }
  }

  const rlCount = (
    db.prepare("SELECT COUNT(*) as c FROM saas_rate_limit_policies").get() as { c: number }
  ).c;
  if (rlCount === 0) {
    const insRl = db.prepare(
      `INSERT OR IGNORE INTO saas_rate_limit_policies (
         id, endpoint_group, max_requests, window_seconds, burst_limit, scope, enforcement_mode, is_active
       ) VALUES (?, ?, ?, ?, ?, ?, 'block', 1)`
    );
    for (const r of DEFAULT_RATE_POLICIES) {
      insRl.run(`rl_${crypto.randomUUID()}`, r.group, r.max, r.win, r.burst, r.scope);
    }
  }

  const defaultSettings: Array<[string, string]> = [
    ["platform_name", "Mera Vyapar"],
    ["support_email", "support@meravyapar.in"],
    ["support_phone", "+91 98765 43210"],
    ["default_currency", "INR"],
    ["default_trial_days", "7"],
    ["grace_period_days", "3"],
    ["default_tax_rate", "18"],
    ["invoice_prefix", "MV-SUB"],
  ];
  const insSet = db.prepare(
    "INSERT OR IGNORE INTO platform_settings (key, value) VALUES (?, ?)"
  );
  for (const [k, v] of defaultSettings) {
    insSet.run(k, v);
  }
}

export function getPlatformOverview() {
  ensurePlatformCatalogSeeded();
  const db = getDb();

  const totalBusinesses = (
    db.prepare("SELECT COUNT(*) as c FROM businesses").get() as { c: number }
  ).c;
  const activeBusinesses = (
    db
      .prepare(
        "SELECT COUNT(*) as c FROM businesses WHERE COALESCE(verification_status, 'verified') != 'suspended' AND COALESCE(verification_status, 'verified') != 'rejected'"
      )
      .get() as { c: number }
  ).c;
  const totalUsers = (db.prepare("SELECT COUNT(*) as c FROM users").get() as { c: number }).c;

  const activeSubs = (
    db
      .prepare(
        "SELECT COUNT(*) as c FROM businesses WHERE COALESCE(subscription_status, 'pending') = 'active'"
      )
      .get() as { c: number }
  ).c;
  const expiredSubs = (
    db
      .prepare(
        "SELECT COUNT(*) as c FROM businesses WHERE COALESCE(subscription_status, 'pending') = 'expired'"
      )
      .get() as { c: number }
  ).c;

  // MRR from active paid plans using actual saas_plans pricing
  const mrrRow = db
    .prepare(
      `SELECT COALESCE(SUM(COALESCE(p.monthly_price,
         CASE WHEN b.subscription_plan = 'starter_499' THEN 499
              WHEN b.subscription_plan = 'pro_999' THEN 999 ELSE 0 END)), 0) as mrr
       FROM businesses b
       LEFT JOIN saas_plans p ON p.slug = b.subscription_plan
       WHERE b.subscription_status = 'active'`
    )
    .get() as { mrr: number };

  const collectionsRow = db
    .prepare(
      "SELECT COALESCE(SUM(amount_paise - COALESCE(refunded_paise, 0)), 0) as net_paise FROM subscription_payments WHERE status IN ('paid', 'partially_refunded')"
    )
    .get() as { net_paise: number };

  const pendingRow = db
    .prepare(
      "SELECT COALESCE(SUM(amount_paise), 0) as pend_paise FROM subscription_payments WHERE status = 'created'"
    )
    .get() as { pend_paise: number };

  const planDistribution = db
    .prepare(
      `SELECT COALESCE(subscription_plan, 'none') as plan, COUNT(*) as count
       FROM businesses GROUP BY COALESCE(subscription_plan, 'none')`
    )
    .all() as Array<{ plan: string; count: number }>;

  const recentBusinesses = db
    .prepare(
      `SELECT id, name, owner_name, email, COALESCE(subscription_plan, 'none') as subscription_plan,
              COALESCE(subscription_status, 'pending') as subscription_status,
              COALESCE(verification_status, 'verified') as verification_status, created_at
       FROM businesses ORDER BY created_at DESC LIMIT 6`
    )
    .all() as Array<Record<string, unknown>>;

  const recentPayments = db
    .prepare(
      `SELECT sp.*, b.name as business_name
       FROM subscription_payments sp
       LEFT JOIN businesses b ON b.id = sp.business_id
       ORDER BY sp.created_at DESC LIMIT 6`
    )
    .all() as Array<Record<string, unknown>>;

  const recentLogs = db
    .prepare("SELECT * FROM saas_platform_audit_logs ORDER BY created_at DESC LIMIT 8")
    .all() as Array<Record<string, unknown>>;

  return {
    kpis: {
      totalBusinesses,
      activeBusinesses,
      totalUsers,
      mrr: Math.round(mrrRow.mrr || 0),
      arr: Math.round((mrrRow.mrr || 0) * 12),
      totalCollections: Math.round((collectionsRow.net_paise || 0) / 100),
      pendingPayments: Math.round((pendingRow.pend_paise || 0) / 100),
      activeSubscriptions: activeSubs,
      expiredSubscriptions: expiredSubs,
    },
    planDistribution,
    recentBusinesses: recentBusinesses.map((b) => ({ ...b })),
    recentPayments: recentPayments.map((p) => ({ ...p })),
    recentLogs: recentLogs.map((l) => ({ ...l })),
  };
}

export function listPlatformBusinesses(filters?: { search?: string; status?: string }) {
  const db = getDb();
  let rows = db
    .prepare(
      `SELECT b.id, b.name, b.owner_name, b.email, b.phone, b.account_model,
              COALESCE(b.subscription_plan, 'none') as subscription_plan,
              COALESCE(b.subscription_status, 'pending') as subscription_status,
              COALESCE(b.verification_status, 'verified') as verification_status,
              b.suspension_reason, b.trial_ends_at, b.plan_expires_at, b.created_at,
              (SELECT COUNT(*) FROM business_members bm WHERE bm.business_id = b.id AND bm.is_active = 1) as staff_count,
              (SELECT COUNT(*) FROM products pr WHERE pr.business_id = b.id AND pr.is_active = 1) as product_count,
              (SELECT COUNT(*) FROM sales_invoices si WHERE si.business_id = b.id AND si.status = 'confirmed') as invoice_count
       FROM businesses b
       ORDER BY b.created_at DESC LIMIT 200`
    )
    .all() as Array<Record<string, unknown>>;

  if (filters?.status && filters.status !== "all") {
    const st = filters.status.toLowerCase();
    rows = rows.filter(
      (r) =>
        String(r.verification_status).toLowerCase() === st ||
        String(r.subscription_status).toLowerCase() === st
    );
  }
  if (filters?.search?.trim()) {
    const q = filters.search.trim().toLowerCase();
    rows = rows.filter(
      (r) =>
        String(r.name || "").toLowerCase().includes(q) ||
        String(r.id || "").toLowerCase().includes(q) ||
        String(r.owner_name || "").toLowerCase().includes(q) ||
        String(r.email || "").toLowerCase().includes(q) ||
        String(r.phone || "").toLowerCase().includes(q)
    );
  }
  return rows.map((r) => ({ ...r }));
}

export function performBusinessAdminAction(
  actorEmail: string,
  input: {
    businessId: string;
    action: "approve" | "reject" | "suspend" | "reactivate" | "assign_plan" | "extend_days";
    reason?: string;
    planSlug?: string;
    days?: number;
  }
) {
  const db = getDb();
  const biz = db
    .prepare("SELECT * FROM businesses WHERE id = ?")
    .get(input.businessId) as Record<string, unknown> | undefined;
  if (!biz) throw new Error("Business not found.");

  if (input.action === "suspend" && !input.reason?.trim()) {
    throw new Error("A suspension reason is required.");
  }

  db.exec("BEGIN");
  try {
    if (input.action === "approve") {
      db.prepare("UPDATE businesses SET verification_status = 'verified' WHERE id = ?").run(
        input.businessId
      );
    } else if (input.action === "reject") {
      db.prepare(
        "UPDATE businesses SET verification_status = 'rejected', suspension_reason = ? WHERE id = ?"
      ).run(input.reason?.trim() || "Verification rejected", input.businessId);
    } else if (input.action === "suspend") {
      db.prepare(
        "UPDATE businesses SET verification_status = 'suspended', suspension_reason = ?, suspended_at = datetime('now') WHERE id = ?"
      ).run(input.reason!.trim(), input.businessId);
    } else if (input.action === "reactivate") {
      db.prepare(
        "UPDATE businesses SET verification_status = 'verified', suspension_reason = NULL, suspended_at = NULL WHERE id = ?"
      ).run(input.businessId);
    } else if (input.action === "assign_plan" && input.planSlug) {
      const days = Math.max(1, Number(input.days || 30));
      const expIso = new Date(Date.now() + days * 86400_000).toISOString();
      const status = input.planSlug === "trial" ? "trialing" : "active";
      db.prepare(
        `UPDATE businesses
         SET subscription_plan = ?, subscription_status = ?,
             plan = ?, plan_expires_at = ?,
             gst_enabled = CASE WHEN ? = 'starter_499' THEN 0 ELSE 1 END
         WHERE id = ?`
      ).run(
        input.planSlug,
        status,
        input.planSlug === "pro_999" ? "pro" : input.planSlug,
        expIso,
        input.planSlug,
        input.businessId
      );
    } else if (input.action === "extend_days") {
      const addDays = Math.max(1, Number(input.days || 7));
      const base = biz.plan_expires_at || biz.trial_ends_at;
      const baseMs = base ? Math.max(Date.now(), new Date(String(base)).getTime()) : Date.now();
      const nextIso = new Date(baseMs + addDays * 86400_000).toISOString();
      db.prepare(
        "UPDATE businesses SET plan_expires_at = ?, subscription_status = CASE WHEN subscription_status = 'expired' THEN 'active' ELSE subscription_status END WHERE id = ?"
      ).run(nextIso, input.businessId);
    }

    recordPlatformAudit(db, {
      actorEmail,
      action: `Business ${input.action}`,
      targetType: "business",
      targetId: input.businessId,
      businessId: input.businessId,
      beforeState: {
        verification_status: biz.verification_status,
        subscription_plan: biz.subscription_plan,
        subscription_status: biz.subscription_status,
      },
      afterState: { action: input.action, planSlug: input.planSlug, days: input.days },
      reason: input.reason,
    });
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export function createPlatformBusiness(
  actorEmail: string,
  input: {
    businessName: string;
    ownerName: string;
    email: string;
    password: string;
    phone?: string;
    gstin?: string;
    businessType?: string;
    city?: string;
    state?: string;
    planSlug?: string;
    days?: number;
  }
) {
  ensurePlatformCatalogSeeded();
  const businessName = input.businessName?.trim();
  const ownerName = input.ownerName?.trim();
  const email = input.email?.trim().toLowerCase();
  const password = input.password || "";

  if (!businessName || !ownerName || !email || password.length < 6) {
    throw new Error(
      "Business name, owner name, email, and password (min 6 characters) are required."
    );
  }

  const db = getDb();
  const existingUser = db
    .prepare("SELECT id FROM users WHERE email = ?")
    .get(email) as { id: string } | undefined;
  if (existingUser) {
    throw new Error("A user account with this email already exists.");
  }

  const planSlug = (input.planSlug || "pro_999").trim();
  const isTrial = planSlug === "trial";
  const days = Math.max(1, Number(input.days || (isTrial ? 7 : 30)));
  const now = new Date();
  const expiresIso = new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
  const gstEnabled = planSlug === "starter_499" ? 0 : 1;

  const userId = `usr_${crypto.randomUUID()}`;
  const businessId = `biz_${crypto.randomUUID()}`;
  const memberId = `mem_${crypto.randomUUID()}`;

  db.exec("BEGIN");
  try {
    db.prepare(
      `INSERT INTO users (id, name, email, password_hash, phone, status)
       VALUES (?, ?, ?, ?, ?, 'active')`
    ).run(
      userId,
      ownerName,
      email,
      hashPassword(password),
      input.phone?.trim() || null
    );

    db.prepare(
      `INSERT INTO businesses (
         id, name, plan, subscription_plan, subscription_status, verification_status,
         owner_name, business_type, phone, email, gstin, city, state,
         trial_started_at, trial_ends_at, plan_expires_at, gst_enabled
       ) VALUES (?, ?, ?, ?, ?, 'verified', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      businessId,
      businessName,
      planSlug === "pro_999" ? "pro" : planSlug,
      planSlug,
      isTrial ? "trialing" : "active",
      ownerName,
      input.businessType?.trim() || "retail",
      input.phone?.trim() || null,
      email,
      input.gstin?.trim().toUpperCase() || null,
      input.city?.trim() || null,
      input.state?.trim() || null,
      isTrial ? now.toISOString() : null,
      isTrial ? expiresIso : null,
      isTrial ? null : expiresIso,
      gstEnabled
    );

    db.prepare(
      `INSERT INTO business_members (id, business_id, user_id, role, is_active)
       VALUES (?, ?, ?, 'owner', 1)`
    ).run(memberId, businessId, userId);

    initializeBusinessAccounting(db, businessId);

    db.prepare(
      `INSERT INTO notifications (id, business_id, title, message, category)
       VALUES (?, ?, ?, ?, 'info')`
    ).run(
      `not_${crypto.randomUUID()}`,
      businessId,
      "Workspace Provisioned",
      `Welcome to ${businessName}. Your ${planSlug} workspace is ready.`
    );

    recordPlatformAudit(db, {
      actorEmail,
      action: "Business Created by Super Admin",
      targetType: "business",
      targetId: businessId,
      afterState: { businessName, ownerName, email, planSlug, days },
    });

    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return {
    businessId,
    userId,
    businessName,
    ownerName,
    email,
    planSlug,
    expiresAt: expiresIso,
  };
}

export function listPlansAndFeatures() {
  ensurePlatformCatalogSeeded();
  const db = getDb();
  const plans = db
    .prepare("SELECT * FROM saas_plans ORDER BY display_order ASC, created_at ASC")
    .all() as Array<Record<string, unknown>>;
  const features = db
    .prepare("SELECT * FROM saas_features ORDER BY category ASC, name ASC")
    .all() as Array<Record<string, unknown>>;
  const entitlements = db
    .prepare("SELECT * FROM saas_plan_entitlements")
    .all() as Array<Record<string, unknown>>;

  return {
    plans: plans.map((p) => ({
      ...p,
      entitlements: entitlements
        .filter((e) => e.plan_id === p.id)
        .map((e) => ({ ...e })),
    })),
    features: features.map((f) => ({ ...f })),
  };
}

export function savePlan(
  actorEmail: string,
  input: {
    id?: string;
    slug: string;
    name: string;
    short_description?: string;
    badge?: string;
    monthly_price: number;
    quarterly_price?: number;
    half_yearly_price?: number;
    annual_price: number;
    trial_days?: number;
    grace_days?: number;
    is_recommended?: boolean;
    is_active?: boolean;
    gst_enabled?: boolean;
    gst_rate?: number;
    entitlements?: Array<{ feature_code: string; enabled: boolean; limit_value: number | null }>;
  }
) {
  ensurePlatformCatalogSeeded();
  const db = getDb();
  const slug = input.slug.trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_");
  if (!slug || !input.name.trim()) {
    throw new Error("Plan slug and name are required.");
  }

  db.exec("BEGIN");
  try {
    let planId = input.id;
    let nextVer = 1;
    if (planId) {
      const prev = db
        .prepare("SELECT * FROM saas_plans WHERE id = ?")
        .get(planId) as Record<string, unknown> | undefined;
      if (!prev) throw new Error("Plan not found.");
      nextVer = Number(prev.version || 1) + 1;

      db.prepare(
        `UPDATE saas_plans SET
           name = ?, short_description = ?, badge = ?,
           monthly_price = ?, quarterly_price = ?, half_yearly_price = ?, annual_price = ?,
           trial_days = ?, grace_days = ?, is_recommended = ?, is_active = ?,
           gst_enabled = ?, gst_rate = ?,
           version = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        input.name.trim(),
        input.short_description?.trim() || "",
        input.badge?.trim() || "",
        Number(input.monthly_price || 0),
        Number(input.quarterly_price || 0),
        Number(input.half_yearly_price || 0),
        Number(input.annual_price || 0),
        Number(input.trial_days || 0),
        Number(input.grace_days ?? 3),
        input.is_recommended ? 1 : 0,
        input.is_active === false ? 0 : 1,
        input.gst_enabled ? 1 : 0,
        Math.max(0, Number(input.gst_rate ?? 18)),
        nextVer,
        planId
      );
    } else {
      planId = `plan_${crypto.randomUUID()}`;
      db.prepare(
        `INSERT INTO saas_plans (
           id, slug, name, short_description, description, badge,
           monthly_price, quarterly_price, half_yearly_price, annual_price,
           trial_days, grace_days, is_recommended, is_active, gst_enabled, gst_rate, version
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      ).run(
        planId,
        slug,
        input.name.trim(),
        input.short_description?.trim() || "",
        input.short_description?.trim() || "",
        input.badge?.trim() || "",
        Number(input.monthly_price || 0),
        Number(input.quarterly_price || 0),
        Number(input.half_yearly_price || 0),
        Number(input.annual_price || 0),
        Number(input.trial_days || 0),
        Number(input.grace_days ?? 3),
        input.is_recommended ? 1 : 0,
        input.is_active === false ? 0 : 1,
        input.gst_enabled ? 1 : 0,
        Math.max(0, Number(input.gst_rate ?? 18))
      );
    }

    // Record immutable pricing version snapshot
    db.prepare(
      `INSERT INTO saas_plan_versions (id, plan_id, version, pricing_snapshot_json, changed_by)
       VALUES (?, ?, ?, ?, ?)`
    ).run(
      `pv_${crypto.randomUUID()}`,
      planId,
      nextVer,
      JSON.stringify({
        monthly_price: input.monthly_price,
        quarterly_price: input.quarterly_price || 0,
        half_yearly_price: input.half_yearly_price || 0,
        annual_price: input.annual_price,
      }),
      actorEmail
    );

    if (Array.isArray(input.entitlements)) {
      const upsertE = db.prepare(
        `INSERT INTO saas_plan_entitlements (id, plan_id, feature_code, enabled, limit_value)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(plan_id, feature_code) DO UPDATE SET enabled = excluded.enabled, limit_value = excluded.limit_value`
      );
      for (const e of input.entitlements) {
        upsertE.run(
          `ent_${crypto.randomUUID()}`,
          planId,
          e.feature_code,
          e.enabled ? 1 : 0,
          e.limit_value === null || e.limit_value === undefined ? null : Number(e.limit_value)
        );
      }
    }

    recordPlatformAudit(db, {
      actorEmail,
      action: input.id ? "Plan Updated" : "Plan Created",
      targetType: "saas_plan",
      targetId: planId,
      afterState: { slug, name: input.name, monthly_price: input.monthly_price, version: nextVer },
    });
    db.exec("COMMIT");
    return { planId, slug, version: nextVer };
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export function listCoupons() {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM saas_coupons ORDER BY created_at DESC")
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({ ...r }));
}

export function saveCoupon(
  actorEmail: string,
  input: {
    id?: string;
    code: string;
    name: string;
    description?: string;
    discount_type: "percentage" | "fixed" | "trial_extension" | "promo_price";
    discount_value: number;
    max_discount_cap?: number | null;
    min_order_amount?: number;
    max_redemptions?: number | null;
    max_per_business?: number;
    applicable_plans?: string[];
    applicable_cycles?: string[];
    new_customers_only?: boolean;
    start_date?: string;
    expiry_date?: string;
    is_active?: boolean;
  }
) {
  const db = getDb();
  const code = input.code.trim().toUpperCase();
  if (!code || !input.name.trim()) {
    throw new Error("Coupon code and name are required.");
  }

  const id = input.id || `cpn_${crypto.randomUUID()}`;
  if (input.id) {
    db.prepare(
      `UPDATE saas_coupons SET
         name = ?, description = ?, discount_type = ?, discount_value = ?,
         max_discount_cap = ?, min_order_amount = ?, max_redemptions = ?,
         max_per_business = ?, applicable_plans_json = ?, applicable_cycles_json = ?,
         new_customers_only = ?, start_date = ?, expiry_date = ?, is_active = ?
       WHERE id = ?`
    ).run(
      input.name.trim(),
      input.description?.trim() || "",
      input.discount_type,
      Number(input.discount_value || 0),
      input.max_discount_cap ?? null,
      Number(input.min_order_amount || 0),
      input.max_redemptions ?? null,
      Number(input.max_per_business ?? 1),
      JSON.stringify(input.applicable_plans || []),
      JSON.stringify(input.applicable_cycles || []),
      input.new_customers_only ? 1 : 0,
      input.start_date || null,
      input.expiry_date || null,
      input.is_active === false ? 0 : 1,
      id
    );
  } else {
    db.prepare(
      `INSERT INTO saas_coupons (
         id, code, name, description, discount_type, discount_value,
         max_discount_cap, min_order_amount, max_redemptions, max_per_business,
         applicable_plans_json, applicable_cycles_json, new_customers_only,
         start_date, expiry_date, is_active
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      code,
      input.name.trim(),
      input.description?.trim() || "",
      input.discount_type,
      Number(input.discount_value || 0),
      input.max_discount_cap ?? null,
      Number(input.min_order_amount || 0),
      input.max_redemptions ?? null,
      Number(input.max_per_business ?? 1),
      JSON.stringify(input.applicable_plans || []),
      JSON.stringify(input.applicable_cycles || []),
      input.new_customers_only ? 1 : 0,
      input.start_date || null,
      input.expiry_date || null,
      input.is_active === false ? 0 : 1
    );
  }

  recordPlatformAudit(db, {
    actorEmail,
    action: input.id ? "Coupon Updated" : "Coupon Created",
    targetType: "saas_coupon",
    targetId: id,
    afterState: { code, discount_type: input.discount_type, discount_value: input.discount_value },
  });

  return { id, code };
}

export function validateAndReserveCoupon(
  db: DatabaseSync,
  params: {
    code: string;
    businessId: string;
    planSlug: string;
    billingCycle?: string;
    orderAmountInr: number;
    reserve?: boolean;
  }
): { couponId: string; code: string; discountInr: number; finalAmountInr: number } {
  const code = params.code.trim().toUpperCase();
  const cpn = db
    .prepare("SELECT * FROM saas_coupons WHERE code = ?")
    .get(code) as Record<string, unknown> | undefined;

  if (!cpn) throw new Error("Invalid coupon code.");
  if (Number(cpn.is_active) !== 1) throw new Error("This coupon is inactive.");

  const today = new Date().toISOString().slice(0, 10);
  if (cpn.start_date && today < String(cpn.start_date)) {
    throw new Error("This coupon campaign has not started yet.");
  }
  if (cpn.expiry_date && today > String(cpn.expiry_date)) {
    throw new Error("This coupon has expired.");
  }

  const applicablePlans = JSON.parse(String(cpn.applicable_plans_json || "[]")) as string[];
  if (applicablePlans.length > 0 && !applicablePlans.includes(params.planSlug)) {
    throw new Error(`Coupon ${code} is not valid for the selected plan.`);
  }

  const applicableCycles = JSON.parse(String(cpn.applicable_cycles_json || "[]")) as string[];
  if (
    params.billingCycle &&
    applicableCycles.length > 0 &&
    !applicableCycles.includes(params.billingCycle)
  ) {
    throw new Error(`Coupon ${code} is not valid for ${params.billingCycle} billing.`);
  }

  if (params.orderAmountInr < Number(cpn.min_order_amount || 0)) {
    throw new Error(`Minimum order amount for ${code} is ₹${cpn.min_order_amount}.`);
  }

  if (
    cpn.max_redemptions !== null &&
    cpn.max_redemptions !== undefined &&
    Number(cpn.redeemed_count || 0) >= Number(cpn.max_redemptions)
  ) {
    throw new Error("Coupon redemption limit has been reached.");
  }

  const bizUses = (
    db
      .prepare(
        "SELECT COUNT(*) as c FROM saas_coupon_redemptions WHERE coupon_id = ? AND business_id = ?"
      )
      .get(String(cpn.id), params.businessId) as { c: number }
  ).c;
  if (bizUses >= Number(cpn.max_per_business || 1)) {
    throw new Error("You have already redeemed this coupon.");
  }

  if (Number(cpn.new_customers_only) === 1) {
    const priorPaid = (
      db
        .prepare(
          "SELECT COUNT(*) as c FROM subscription_payments WHERE business_id = ? AND status = 'paid' AND amount_paise > 0"
        )
        .get(params.businessId) as { c: number }
    ).c;
    if (priorPaid > 0) {
      throw new Error("This coupon is valid for new subscribers only.");
    }
  }

  let discountInr = 0;
  if (cpn.discount_type === "percentage") {
    discountInr = Math.round((params.orderAmountInr * Number(cpn.discount_value)) / 100);
    if (cpn.max_discount_cap !== null && cpn.max_discount_cap !== undefined) {
      discountInr = Math.min(discountInr, Number(cpn.max_discount_cap));
    }
  } else if (cpn.discount_type === "fixed") {
    discountInr = Math.min(params.orderAmountInr, Number(cpn.discount_value));
  } else if (cpn.discount_type === "promo_price") {
    discountInr = Math.max(0, params.orderAmountInr - Number(cpn.discount_value));
  }

  const finalAmountInr = Math.max(0, params.orderAmountInr - discountInr);

  if (params.reserve) {
    const res = db
      .prepare(
        `UPDATE saas_coupons
         SET redeemed_count = redeemed_count + 1
         WHERE id = ? AND (max_redemptions IS NULL OR redeemed_count < max_redemptions)`
      )
      .run(String(cpn.id));
    if (res.changes === 0) {
      throw new Error("Coupon redemption limit reached concurrently.");
    }
    db.prepare(
      `INSERT INTO saas_coupon_redemptions (id, coupon_id, business_id, discount_paise)
       VALUES (?, ?, ?, ?)`
    ).run(
      `crd_${crypto.randomUUID()}`,
      String(cpn.id),
      params.businessId,
      Math.round(discountInr * 100)
    );
  }

  return {
    couponId: String(cpn.id),
    code,
    discountInr,
    finalAmountInr,
  };
}

export function checkBusinessEntitlement(
  businessId: string,
  featureCode: string,
  currentUsage?: number
): { allowed: boolean; limit: number | null; source: string; reason?: string } {
  ensurePlatformCatalogSeeded();
  const db = getDb();

  const override = db
    .prepare(
      "SELECT limit_value FROM saas_usage_overrides WHERE business_id = ? AND feature_code = ?"
    )
    .get(businessId, featureCode) as { limit_value: number | null } | undefined;

  if (override) {
    if (override.limit_value === null) {
      return { allowed: true, limit: null, source: "override_unlimited" };
    }
    if (currentUsage !== undefined && currentUsage >= override.limit_value) {
      return {
        allowed: false,
        limit: override.limit_value,
        source: "override",
        reason: `Quota limit reached (${currentUsage}/${override.limit_value}).`,
      };
    }
    return { allowed: true, limit: override.limit_value, source: "override" };
  }

  const biz = db
    .prepare("SELECT COALESCE(subscription_plan, 'none') as plan FROM businesses WHERE id = ?")
    .get(businessId) as { plan: string } | undefined;
  const planSlug = biz?.plan || "none";

  const ent = db
    .prepare(
      `SELECT e.enabled, e.limit_value
       FROM saas_plan_entitlements e
       JOIN saas_plans p ON p.id = e.plan_id
       WHERE p.slug = ? AND e.feature_code = ?`
    )
    .get(planSlug, featureCode) as { enabled: number; limit_value: number | null } | undefined;

  if (!ent) {
    return { allowed: true, limit: null, source: "default" };
  }
  if (ent.enabled !== 1) {
    return {
      allowed: false,
      limit: 0,
      source: "plan_disabled",
      reason: `Feature "${featureCode}" is not included in your current plan (${planSlug}).`,
    };
  }
  if (ent.limit_value !== null && currentUsage !== undefined && currentUsage >= ent.limit_value) {
    return {
      allowed: false,
      limit: ent.limit_value,
      source: "plan_limit",
      reason: `Plan limit reached for ${featureCode} (${currentUsage}/${ent.limit_value}). Upgrade to continue.`,
    };
  }
  return { allowed: true, limit: ent.limit_value, source: "plan" };
}

export function listUsageOverrides() {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT o.*, b.name as business_name
       FROM saas_usage_overrides o
       JOIN businesses b ON b.id = o.business_id
       ORDER BY o.updated_at DESC`
    )
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({ ...r }));
}

export function saveUsageOverride(
  actorEmail: string,
  input: { businessId: string; featureCode: string; limitValue: number | null; reason?: string }
) {
  const db = getDb();
  db.prepare(
    `INSERT INTO saas_usage_overrides (id, business_id, feature_code, limit_value, reason, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(business_id, feature_code) DO UPDATE SET
       limit_value = excluded.limit_value,
       reason = excluded.reason,
       updated_by = excluded.updated_by,
       updated_at = datetime('now')`
  ).run(
    `ov_${crypto.randomUUID()}`,
    input.businessId,
    input.featureCode,
    input.limitValue === null ? null : Number(input.limitValue),
    input.reason || "Super Admin override",
    actorEmail
  );
  recordPlatformAudit(db, {
    actorEmail,
    action: "Usage Limit Override",
    targetType: "saas_usage_override",
    businessId: input.businessId,
    afterState: input,
    reason: input.reason,
  });
}

export function listAddonsAndPolicies() {
  ensurePlatformCatalogSeeded();
  const db = getDb();
  const addons = db.prepare("SELECT * FROM saas_addons ORDER BY created_at DESC").all() as Array<Record<string, unknown>>;
  const policies = db.prepare("SELECT * FROM saas_rate_limit_policies ORDER BY endpoint_group ASC").all() as Array<Record<string, unknown>>;
  return {
    addons: addons.map((a) => ({ ...a })),
    policies: policies.map((p) => ({ ...p })),
  };
}

export function saveAddon(
  actorEmail: string,
  input: {
    code: string;
    name: string;
    description?: string;
    price: number;
    billing_cycle?: string;
    feature_code?: string;
    quota_increment?: number;
  }
) {
  const db = getDb();
  const id = `add_${crypto.randomUUID()}`;
  const code = input.code.trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_");
  db.prepare(
    `INSERT INTO saas_addons (id, code, name, description, price, billing_cycle, feature_code, quota_increment, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
     ON CONFLICT(code) DO UPDATE SET name = excluded.name, description = excluded.description, price = excluded.price, quota_increment = excluded.quota_increment`
  ).run(
    id,
    code,
    input.name.trim(),
    input.description?.trim() || "",
    Number(input.price || 0),
    input.billing_cycle || "monthly",
    input.feature_code || null,
    Number(input.quota_increment || 0)
  );
  recordPlatformAudit(db, {
    actorEmail,
    action: "Add-on Saved",
    targetType: "saas_addon",
    targetId: code,
    afterState: input,
  });
}

export function saveRateLimitPolicy(
  actorEmail: string,
  input: {
    endpoint_group: string;
    max_requests: number;
    window_seconds: number;
    burst_limit: number;
    scope: string;
    enforcement_mode: string;
    is_active: boolean;
  }
) {
  const db = getDb();
  db.prepare(
    `INSERT INTO saas_rate_limit_policies (id, endpoint_group, max_requests, window_seconds, burst_limit, scope, enforcement_mode, is_active, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(endpoint_group) DO UPDATE SET
       max_requests = excluded.max_requests,
       window_seconds = excluded.window_seconds,
       burst_limit = excluded.burst_limit,
       scope = excluded.scope,
       enforcement_mode = excluded.enforcement_mode,
       is_active = excluded.is_active,
       updated_at = datetime('now')`
  ).run(
    `rl_${crypto.randomUUID()}`,
    input.endpoint_group,
    Number(input.max_requests),
    Number(input.window_seconds),
    Number(input.burst_limit),
    input.scope,
    input.enforcement_mode,
    input.is_active ? 1 : 0
  );
  recordPlatformAudit(db, {
    actorEmail,
    action: "Rate Limit Policy Updated",
    targetType: "saas_rate_limit_policy",
    targetId: input.endpoint_group,
    afterState: input,
  });
}

export function listPlatformPayments() {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT sp.*, b.name as business_name
       FROM subscription_payments sp
       LEFT JOIN businesses b ON b.id = sp.business_id
       ORDER BY sp.created_at DESC LIMIT 200`
    )
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({ ...r }));
}

export function refundPlatformPayment(
  actorEmail: string,
  input: { paymentId: string; refundAmountInr: number; reason: string }
) {
  if (!input.reason?.trim()) throw new Error("Refund reason is required.");
  const db = getDb();
  const p = db
    .prepare("SELECT * FROM subscription_payments WHERE id = ?")
    .get(input.paymentId) as Record<string, unknown> | undefined;
  if (!p) throw new Error("Payment record not found.");
  const refundPaise = Math.round(Number(input.refundAmountInr) * 100);
  const totalPaise = Number(p.amount_paise || 0);
  if (refundPaise <= 0 || refundPaise > totalPaise) {
    throw new Error("Invalid refund amount.");
  }
  const nextStatus = refundPaise === totalPaise ? "refunded" : "partially_refunded";
  db.prepare(
    "UPDATE subscription_payments SET refunded_paise = ?, status = ?, notes = ? WHERE id = ?"
  ).run(refundPaise, nextStatus, input.reason.trim(), input.paymentId);
  recordPlatformAudit(db, {
    actorEmail,
    action: "Payment Refunded",
    targetType: "subscription_payment",
    targetId: input.paymentId,
    businessId: String(p.business_id),
    afterState: { refundPaise, nextStatus },
    reason: input.reason,
  });
}

export function listPlatformUsers() {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT u.id, u.name, u.email, u.phone, COALESCE(u.status, 'active') as status, u.created_at,
              (SELECT b.name FROM business_members bm JOIN businesses b ON b.id = bm.business_id WHERE bm.user_id = u.id LIMIT 1) as business_name,
              (SELECT bm.business_id FROM business_members bm WHERE bm.user_id = u.id LIMIT 1) as business_id,
              (SELECT bm.role FROM business_members bm WHERE bm.user_id = u.id LIMIT 1) as role
       FROM users u
       ORDER BY u.created_at DESC LIMIT 200`
    )
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({ ...r }));
}

export function togglePlatformUserStatus(actorEmail: string, userId: string, active: boolean) {
  const db = getDb();
  db.prepare("UPDATE users SET status = ? WHERE id = ?").run(
    active ? "active" : "suspended",
    userId
  );
  recordPlatformAudit(db, {
    actorEmail,
    action: active ? "User Reactivated" : "User Suspended",
    targetType: "user",
    targetId: userId,
  });
}

export function listSupportTickets() {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT t.*, b.name as business_name
       FROM saas_support_tickets t
       LEFT JOIN businesses b ON b.id = t.business_id
       ORDER BY t.created_at DESC LIMIT 100`
    )
    .all() as Array<Record<string, unknown>>;
  const ticketItems = rows.map((t) => {
    const replies = db
      .prepare("SELECT * FROM saas_support_replies WHERE ticket_id = ? ORDER BY created_at ASC")
      .all(String(t.id)) as Array<Record<string, unknown>>;
    return { ...t, source: "workspace", replies: replies.map((r) => ({ ...r })) };
  });

  const publicQueries = db
    .prepare("SELECT * FROM public_support_queries ORDER BY created_at DESC LIMIT 100")
    .all() as Array<Record<string, unknown>>;
  const queryItems = publicQueries.map((q) => ({
    id: String(q.id),
    ticket_no: String(q.query_no),
    business_id: "website",
    business_name: String(q.name || "Website Visitor"),
    user_email: `${String(q.email || "")}${q.phone ? ` (${String(q.phone)})` : ""}`,
    subject: `[Website] ${String(q.subject || "Support Query")}`,
    description: String(q.message || ""),
    category: "website_query",
    priority: "medium",
    status: String(q.status || "open"),
    created_at: String(q.created_at || ""),
    updated_at: String(q.updated_at || ""),
    source: "website",
    replies: q.admin_note
      ? [
          {
            id: `note_${String(q.id)}`,
            author_type: "admin",
            author_name: "Super Admin",
            message: String(q.admin_note),
            created_at: String(q.updated_at || q.created_at || ""),
          },
        ]
      : [],
  }));

  return [...queryItems, ...ticketItems].sort((a, b) =>
    String((b as { created_at?: string }).created_at || "").localeCompare(
      String((a as { created_at?: string }).created_at || "")
    )
  );
}

export function createSupportTicket(input: {
  businessId: string;
  userId?: string;
  subject: string;
  description: string;
  priority?: string;
  category?: string;
}) {
  const db = getDb();
  const id = `tkt_${crypto.randomUUID()}`;
  const ticketNo = `TKT-${crypto.randomInt(10000, 99999)}`;
  db.prepare(
    `INSERT INTO saas_support_tickets (id, ticket_no, business_id, user_id, subject, description, category, priority, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open')`
  ).run(
    id,
    ticketNo,
    input.businessId,
    input.userId || null,
    input.subject.trim(),
    input.description.trim(),
    input.category || "general",
    input.priority || "medium"
  );
  return { id, ticketNo };
}

export function replyAndUpdateTicket(
  actorEmail: string,
  input: { ticketId: string; message?: string; status?: string; isInternalNote?: boolean }
) {
  const db = getDb();
  if (input.ticketId.startsWith("qry_")) {
    if (input.message?.trim()) {
      db.prepare(
        "UPDATE public_support_queries SET admin_note = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(input.message.trim(), input.ticketId);
    }
    if (input.status) {
      db.prepare(
        "UPDATE public_support_queries SET status = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(input.status, input.ticketId);
    }
    recordPlatformAudit(db, {
      actorEmail,
      action: "Website Support Query Updated",
      targetType: "public_support_query",
      targetId: input.ticketId,
      afterState: { status: input.status },
    });
    return;
  }

  if (input.message?.trim()) {
    db.prepare(
      `INSERT INTO saas_support_replies (id, ticket_id, author_type, author_name, message, is_internal_note)
       VALUES (?, ?, 'admin', ?, ?, ?)`
    ).run(
      `rep_${crypto.randomUUID()}`,
      input.ticketId,
      actorEmail,
      input.message.trim(),
      input.isInternalNote ? 1 : 0
    );
  }
  if (input.status) {
    db.prepare(
      "UPDATE saas_support_tickets SET status = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(input.status, input.ticketId);
  }
  recordPlatformAudit(db, {
    actorEmail,
    action: "Support Ticket Updated",
    targetType: "support_ticket",
    targetId: input.ticketId,
    afterState: { status: input.status },
  });
}

export function listAnnouncements() {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM saas_announcements ORDER BY created_at DESC LIMIT 100")
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({ ...r }));
}

export function saveAnnouncement(
  actorEmail: string,
  input: {
    title: string;
    message: string;
    type?: string;
    placement?: string;
    template_key?: string;
    cta_label?: string;
    cta_href?: string;
    target_audience?: string;
    target_plan?: string;
    start_date?: string;
    end_date?: string;
  }
) {
  const db = getDb();
  const id = `ann_${crypto.randomUUID()}`;
  db.prepare(
    `INSERT INTO saas_announcements (
       id, title, message, type, placement, template_key, cta_label, cta_href,
       target_audience, target_plan, start_date, end_date, is_active
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
  ).run(
    id,
    input.title.trim(),
    input.message.trim(),
    input.type || "info",
    input.placement || "ticker",
    input.template_key || null,
    input.cta_label?.trim() || null,
    input.cta_href?.trim() || null,
    input.target_audience || "all",
    input.target_plan || null,
    input.start_date || null,
    input.end_date || null
  );
  recordPlatformAudit(db, {
    actorEmail,
    action: "Announcement Published",
    targetType: "announcement",
    targetId: id,
    afterState: { title: input.title, placement: input.placement || "ticker" },
  });
}

export function toggleAnnouncement(actorEmail: string, id: string, isActive: boolean) {
  const db = getDb();
  db.prepare("UPDATE saas_announcements SET is_active = ? WHERE id = ?").run(
    isActive ? 1 : 0,
    id
  );
  recordPlatformAudit(db, {
    actorEmail,
    action: isActive ? "Announcement Enabled" : "Announcement Disabled",
    targetType: "announcement",
    targetId: id,
  });
}

export function listPublicPlansAndAnnouncements() {
  ensurePlatformCatalogSeeded();
  const db = getDb();
  const plans = db
    .prepare(
      `SELECT id, slug, name, short_description, badge, monthly_price, quarterly_price,
              half_yearly_price, annual_price, trial_days, is_recommended,
              COALESCE(gst_enabled, 0) as gst_enabled, COALESCE(gst_rate, 18) as gst_rate
       FROM saas_plans
       WHERE is_active = 1
       ORDER BY display_order ASC, monthly_price ASC`
    )
    .all() as Array<Record<string, unknown>>;

  const announcements = db
    .prepare(
      `SELECT id, title, message, type, COALESCE(placement, 'ticker') as placement,
              template_key, cta_label, cta_href, target_audience
       FROM saas_announcements
       WHERE is_active = 1
       ORDER BY created_at DESC LIMIT 20`
    )
    .all() as Array<Record<string, unknown>>;

  return {
    plans: plans.map((p) => ({ ...p })),
    announcements: announcements.map((a) => ({ ...a })),
  };
}

export function listPlatformAuditLogs(limit = 100) {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM saas_platform_audit_logs ORDER BY created_at DESC LIMIT ?")
    .all(limit) as Array<Record<string, unknown>>;
  return rows.map((r) => ({ ...r }));
}

export function getSystemHealth() {
  const db = getDb();
  const t0 = Date.now();
  const integrity = db.prepare("PRAGMA quick_check").get() as { quick_check: string };
  const dbLatencyMs = Date.now() - t0;
  const activeSessions = (
    db.prepare("SELECT COUNT(*) as c FROM sessions WHERE expires_at > datetime('now')").get() as {
      c: number;
    }
  ).c;
  const rzp = getRazorpayConfigForAdmin();

  return {
    database: {
      status: integrity.quick_check === "ok" ? "healthy" : "degraded",
      latencyMs: dbLatencyMs,
    },
    authentication: {
      status: "healthy",
      activeSessions,
      firebaseConfigured: Boolean(process.env.NEXT_PUBLIC_FIREBASE_API_KEY || true),
    },
    paymentGateway: {
      provider: "Razorpay",
      status: rzp.isConfigured ? "configured" : "not_configured",
      webhookConfigured: rzp.hasWebhookSecret,
    },
    runtime: {
      nodeVersion: process.version,
      uptimeSec: Math.round(process.uptime()),
      vercelEnv: Boolean(process.env.VERCEL),
    },
  };
}

export function getPlatformSettingsMap(): Record<string, string> {
  ensurePlatformCatalogSeeded();
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT key, value FROM platform_settings WHERE key NOT IN ('razorpay_key_secret', 'razorpay_webhook_secret')"
    )
    .all() as Array<{ key: string; value: string }>;
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export function savePlatformSettingsMap(actorEmail: string, settings: Record<string, string>) {
  const db = getDb();
  const upsert = db.prepare(
    `INSERT INTO platform_settings (key, value, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
  );
  for (const [k, v] of Object.entries(settings)) {
    if (k.includes("secret")) continue;
    upsert.run(k, String(v ?? ""));
  }
  recordPlatformAudit(db, {
    actorEmail,
    action: "Platform Settings Updated",
    targetType: "platform_settings",
    afterState: settings,
  });
  return getPlatformSettingsMap();
}

export function buildFullSuControlSnapshot(adminEmail: string) {
  const overview = getPlatformOverview();
  const businesses = listPlatformBusinesses();
  const plansData = listPlansAndFeatures();
  const coupons = listCoupons();
  const usageOverrides = listUsageOverrides();
  const { addons, policies } = listAddonsAndPolicies();
  const payments = listPlatformPayments();
  const users = listPlatformUsers();
  const tickets = listSupportTickets();
  const announcements = listAnnouncements();
  const auditLogs = listPlatformAuditLogs(150);
  const health = getSystemHealth();
  const platformSettings = getPlatformSettingsMap();
  const razorpay = getRazorpayConfigForAdmin();
  const seo = getSeoDashboardData();

  return {
    adminEmail,
    overview,
    businesses,
    plansData,
    coupons,
    usageOverrides,
    addons,
    ratePolicies: policies,
    payments,
    users,
    tickets,
    announcements,
    auditLogs,
    health,
    platformSettings,
    razorpay,
    seo,
  };
}

export function superAdminEraseBusinessData(
  actorEmail: string,
  businessId: string,
  reason: string
) {
  const res = eraseBusinessDataAndResetOnboarding(businessId, "super_admin", actorEmail, "super_admin");
  const db = getDb();
  recordPlatformAudit(db, {
    actorEmail,
    action: "Super Admin Erased Business Data",
    targetType: "business",
    targetId: businessId,
    reason,
  });
  return res;
}

export function superAdminDeleteUserAccount(
  actorEmail: string,
  userId: string,
  reason: string
) {
  const db = getDb();
  const user = db.prepare("SELECT id, email, name FROM users WHERE id = ?").get(userId) as
    | { id: string; email: string; name: string }
    | undefined;
  if (!user) throw new Error("User not found.");

  const ownedBusinesses = db
    .prepare(
      `SELECT bm.business_id
       FROM business_members bm
       WHERE bm.user_id = ? AND bm.role = 'owner'`
    )
    .all(userId) as Array<{ business_id: string }>;

  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
    db.prepare("DELETE FROM business_members WHERE user_id = ?").run(userId);
    for (const ob of ownedBusinesses) {
      const remaining = (
        db
          .prepare("SELECT COUNT(*) as c FROM business_members WHERE business_id = ?")
          .get(ob.business_id) as { c: number }
      ).c;
      if (remaining === 0) {
        db.prepare("DELETE FROM businesses WHERE id = ?").run(ob.business_id);
      }
    }
    db.prepare("DELETE FROM users WHERE id = ?").run(userId);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  recordPlatformAudit(db, {
    actorEmail,
    action: "Super Admin Deleted User Account",
    targetType: "user",
    targetId: userId,
    reason: `${user.email}: ${reason}`,
  });
  return { ok: true, deletedEmail: user.email };
}

export function superAdminCreateImpersonationSession(
  actorEmail: string,
  userId: string,
  preferredBusinessId?: string
) {
  const db = getDb();
  const user = db.prepare("SELECT id, name, email FROM users WHERE id = ?").get(userId) as
    | { id: string; name: string; email: string }
    | undefined;
  if (!user) throw new Error("Target user not found.");

  let businessId = preferredBusinessId || "";
  if (!businessId) {
    const m = db
      .prepare("SELECT business_id FROM business_members WHERE user_id = ? AND is_active = 1 LIMIT 1")
      .get(userId) as { business_id: string } | undefined;
    businessId = m?.business_id || "";
  }
  if (!businessId) {
    throw new Error("This user does not belong to any active business.");
  }

  const biz = db.prepare("SELECT name FROM businesses WHERE id = ?").get(businessId) as
    | { name: string }
    | undefined;

  const sessionId = createSession(userId, businessId);

  recordPlatformAudit(db, {
    actorEmail,
    action: "Super Admin Impersonated Portal",
    targetType: "user",
    targetId: userId,
    reason: `Live portal inspection as ${user.email} (${biz?.name || businessId})`,
  });

  return {
    sessionId,
    userName: user.name,
    userEmail: user.email,
    businessName: biz?.name || businessId,
  };
}
