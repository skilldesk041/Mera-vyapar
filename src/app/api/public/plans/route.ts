import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextResponse } from "next/server";
import { getFirestoreDb } from "@/lib/firestore-admin";
import { shouldAutoSyncFirestore } from "@/lib/firestore-sync";
import { defaultCatalogPlans, listPublicPlansAndAnnouncements } from "@/lib/su-control-service";

async function readCatalog() {
  if (!shouldAutoSyncFirestore()) return listPublicPlansAndAnnouncements();

  const db = getFirestoreDb();
  const plans = db.collection("saas_plans");
  const [active, announcements] = await Promise.all([
    plans.where("is_active", "==", 1)
      .select("id", "slug", "name", "short_description", "badge", "monthly_price",
        "quarterly_price", "half_yearly_price", "annual_price", "trial_days",
        "is_recommended", "gst_enabled", "gst_rate", "display_order")
      .get(),
    db.collection("saas_announcements").where("is_active", "==", 1)
      .select("id", "title", "message", "type", "placement", "template_key",
        "cta_label", "cta_href", "target_audience", "created_at")
      .get(),
  ]);

  // An intentionally disabled catalog must stay empty.
  const seedDefaults = active.empty && (await plans.limit(1).get()).empty;
  const publicPlans = seedDefaults
    ? defaultCatalogPlans().map((plan) => ({
        id: plan.id, slug: plan.slug, name: plan.name, short_description: plan.shortDesc,
        badge: plan.badge, monthly_price: plan.m, quarterly_price: plan.q,
        half_yearly_price: plan.h, annual_price: plan.a, trial_days: plan.trialDays,
        is_recommended: plan.rec, gst_enabled: 0, gst_rate: 18,
      }))
    : active.docs.map((doc) => doc.data())
        .sort((a, b) => a.display_order - b.display_order || a.monthly_price - b.monthly_price)
        .map((row) => {
          delete row.display_order;
          return { ...row, gst_enabled: row.gst_enabled ?? 0, gst_rate: row.gst_rate ?? 18 };
        });

  return {
    plans: publicPlans,
    announcements: announcements.docs.map((doc) => doc.data())
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
      .slice(0, 20)
      .map((row) => {
        delete row.created_at;
        return { ...row, placement: row.placement ?? "ticker" };
      }),
  };
}

let pending: ReturnType<typeof readCatalog> | undefined;
let cached: Awaited<ReturnType<typeof readCatalog>> | undefined;
let expiresAt = 0;

async function getCatalog() {
  if (cached && Date.now() < expiresAt) return cached;
  pending ??= readCatalog().then((data) => {
    cached = data;
    expiresAt = Date.now() + 30_000;
    return data;
  }).finally(() => {
    pending = undefined;
  });
  return pending;
}

async function _GET() {
  const data = await getCatalog();
  return NextResponse.json(data, {
    headers: { "Cache-Control": "public, max-age=15, s-maxage=30" },
  });
}

export const GET = withTelemetry(_GET);
