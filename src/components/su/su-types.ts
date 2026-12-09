export type SuSectionId =
  | "overview"
  | "monitoring"
  | "businesses"
  | "plans"
  | "features"
  | "coupons"
  | "subscriptions"
  | "limits"
  | "payments"
  | "reports"
  | "users"
  | "tickets"
  | "announcements"
  | "audit"
  | "health"
  | "settings"
  | "seo";

export interface SuBusiness {
  id: string;
  name: string;
  business_type: string;
  gstin: string | null;
  phone: string | null;
  email: string | null;
  city: string | null;
  state: string | null;
  subscription_plan: string;
  subscription_status: string;
  verification_status: string;
  suspension_reason: string | null;
  trial_ends_at: string | null;
  plan_expires_at: string | null;
  created_at: string;
  owner_name?: string | null;
  owner_email?: string | null;
  user_count?: number;
  invoice_count?: number;
}

export interface SuPlanEntitlement {
  id: string;
  plan_id: string;
  feature_code: string;
  enabled: number;
  limit_value: number | null;
}

export interface SuPlan {
  id: string;
  slug: string;
  name: string;
  short_description: string;
  badge: string;
  monthly_price: number;
  quarterly_price: number;
  half_yearly_price: number;
  annual_price: number;
  trial_days: number;
  grace_days: number;
  is_recommended: number;
  is_active: number;
  gst_enabled?: number;
  gst_rate?: number;
  current_version: number;
  entitlements: SuPlanEntitlement[];
}

export interface SuFeature {
  id: string;
  code: string;
  name: string;
  category: string;
  value_type: "boolean" | "numeric" | "unlimited";
  description: string;
  default_limit: number | null;
}

export interface SuCoupon {
  id: string;
  code: string;
  name: string;
  description: string;
  discount_type: "percentage" | "fixed" | "trial_extension" | "promo_price";
  discount_value: number;
  max_discount_cap: number | null;
  min_order_amount: number;
  max_redemptions: number | null;
  max_per_business: number;
  redeemed_count: number;
  applicable_plans_json: string;
  applicable_cycles_json: string;
  new_customers_only: number;
  start_date: string | null;
  expiry_date: string | null;
  is_active: number;
}

export interface SuUsageOverride {
  id: string;
  business_id: string;
  business_name?: string;
  feature_code: string;
  limit_value: number | null;
  reason: string | null;
  updated_at: string;
}

export interface SuAddon {
  id: string;
  code: string;
  name: string;
  description: string;
  price: number;
  billing_cycle: string;
  feature_code: string | null;
  quota_increment: number;
  is_active: number;
}

export interface SuRateLimitPolicy {
  id: string;
  endpoint_group: string;
  max_requests: number;
  window_seconds: number;
  burst_limit: number;
  scope: string;
  enforcement_mode: string;
  is_active: number;
}

export interface SuPayment {
  id: string;
  business_id: string;
  business_name?: string;
  plan_id: string;
  amount_paise: number;
  refunded_paise: number;
  discount_paise: number;
  coupon_code: string | null;
  billing_cycle: string | null;
  currency: string;
  razorpay_order_id: string | null;
  razorpay_payment_id: string | null;
  status: string;
  notes: string | null;
  created_at: string;
}

export interface SuUser {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  is_active: number;
  business_id: string;
  business_name?: string;
  created_at: string;
}

export interface SuTicketReply {
  id: string;
  ticket_id: string;
  sender_email: string;
  sender_role: string;
  message: string;
  is_internal_note: number;
  created_at: string;
}

export interface SuTicket {
  id: string;
  business_id: string | null;
  business_name?: string;
  user_email: string;
  subject: string;
  category: string;
  priority: string;
  status: string;
  created_at: string;
  replies: SuTicketReply[];
}

export interface SuAnnouncement {
  id: string;
  title: string;
  message: string;
  type: string;
  placement?: string;
  template_key?: string | null;
  cta_label?: string | null;
  cta_href?: string | null;
  target_audience: string;
  target_plan: string | null;
  start_date: string | null;
  end_date: string | null;
  is_active: number;
  created_at: string;
}

export interface SuAuditLog {
  id: string;
  actor_email: string;
  action: string;
  target_type: string;
  target_id: string;
  before_state: string | null;
  after_state: string | null;
  reason: string | null;
  created_at: string;
}

export interface SuControlSnapshot {
  adminEmail: string;
  overview: {
    kpis: {
      totalBusinesses: number;
      activeBusinesses: number;
      totalUsers: number;
      mrr: number;
      arr: number;
      totalCollections: number;
      pendingPayments: number;
      activeSubscriptions: number;
      expiredSubscriptions: number;
    };
    planDistribution: Array<{ plan: string; count: number }>;
    recentLogs: SuAuditLog[];
  };
  businesses: SuBusiness[];
  plansData: {
    plans: SuPlan[];
    features: SuFeature[];
  };
  coupons: SuCoupon[];
  usageOverrides: SuUsageOverride[];
  addons: SuAddon[];
  ratePolicies: SuRateLimitPolicy[];
  payments: SuPayment[];
  users: SuUser[];
  tickets: SuTicket[];
  announcements: SuAnnouncement[];
  auditLogs: SuAuditLog[];
  health: {
    database: { status: string; latencyMs: number };
    authentication: {
      status: string;
      activeSessions: number;
      firebaseConfigured: boolean;
    };
    paymentGateway: {
      provider: string;
      status: string;
      webhookConfigured: boolean;
    };
    runtime: {
      nodeVersion: string;
      uptimeSec: number;
      vercelEnv: boolean;
    };
  };
  platformSettings: Record<string, string>;
  razorpay: {
    keyId: string;
    hasKeySecret: boolean;
    keySecretMasked: string;
    hasWebhookSecret: boolean;
    webhookSecretMasked: string;
    source: string;
    isConfigured: boolean;
  };
  seo: {
    siteUrl: string;
    isProductionIndexable: boolean;
    verificationToken: string;
    pages: Array<{
      id: string;
      slug: string;
      title: string;
      description: string;
      canonical_url: string | null;
      robots_index: number;
      robots_follow: number;
      og_title: string | null;
      og_description: string | null;
      focus_keyword: string | null;
      secondary_keywords: string | null;
      schema_type: string;
      content_status: string;
    }>;
    redirects: Array<{
      id: string;
      source_path: string;
      target_path: string;
      status_code: number;
      is_active: number;
    }>;
    blogPosts: Array<{
      id: string;
      slug: string;
      title: string;
      excerpt: string;
      content_md: string;
      category: string;
      seo_title: string | null;
      seo_description: string | null;
      status: string;
      updated_at: string;
    }>;
    keywords: Array<{
      id: string;
      cluster_name: string;
      intent: string;
      primary_keyword: string;
      secondary_keywords: string;
      target_url: string;
    }>;
    audit: {
      totalPages: number;
      indexablePages: number;
      criticalCount: number;
      highCount: number;
      mediumCount: number;
      lowCount: number;
      issues: Array<{
        severity: "critical" | "high" | "medium" | "low";
        slug: string;
        issue: string;
        recommendation: string;
      }>;
    };
  };
}
