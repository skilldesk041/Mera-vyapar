"use client";

import { useEffect, useState } from "react";
import { loadPublicCatalog, type LivePlan } from "@/lib/public-catalog-client";
import Link from "next/link";
import { ArrowRight, Check, Sparkles } from "lucide-react";
import { SITE_CONFIG } from "@/config/site";
import { MotionReveal } from "./motion-primitives";

export function PricingSection() {
  const [livePlans, setLivePlans] = useState<LivePlan[] | null>(null);

  useEffect(() => {
    loadPublicCatalog()
      .then((json) => {
        if (json?.plans && json.plans.length > 0) {
          setLivePlans(json.plans);
        }
      })
      .catch(() => {});
  }, []);

  const cards = livePlans
    ? livePlans.map((lp) => ({
        id: lp.slug,
        name: lp.name,
        subtitle: lp.short_description || lp.badge || "Cloud Business Plan",
        price: lp.monthly_price > 0 ? `₹${lp.monthly_price}` : "Free",
        period: lp.monthly_price > 0 ? (lp.gst_enabled ? `/ month + ${lp.gst_rate ?? 18}% GST` : "/ month") : "7-day trial",
        popular: Boolean(lp.is_recommended),
        features: [
          lp.gst_enabled ? `GST Included (${lp.gst_rate ?? 18}% on checkout)` : "No GST added at checkout",
          lp.short_description || "Cloud Billing, Inventory & Party Ledgers",
          "Real-Time Backup & Multi-Device Access",
        ],
        ctaLabel: lp.monthly_price > 0 ? "Subscribe Now" : "Start Free Trial",
        ctaHref: "/signup",
      }))
    : SITE_CONFIG.pricingPlans;
  return (
    <section id="pricing" className="py-14 sm:py-20 bg-white">
      <div className="mx-auto max-w-[1240px] px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-center">
          {/* Left Intro */}
          <MotionReveal className="lg:col-span-4">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DCE7FE] bg-[#EAF1FF]/70 px-3 py-1 text-xs font-semibold text-[#3978F6]">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Simple &amp; Transparent Pricing
            </span>

            <h2 className="mt-4 text-[clamp(1.75rem,3vw,2.35rem)] font-extrabold leading-[1.15] tracking-tight text-[#171C31]">
              Choose the Perfect Plan for Your Business
            </h2>

            <p className="mt-3.5 text-base leading-relaxed text-[#68738A]">
              Start free and upgrade anytime as your business grows.
            </p>

            <div className="mt-6">
              <Link
                href={SITE_CONFIG.routes.signup}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full bg-[#171C31] px-6 text-sm font-semibold text-white shadow-sm transition-all duration-150 hover:bg-[#252C49] hover:-translate-y-0.5"
              >
                <span>Start Free Trial</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </MotionReveal>

          {/* Right 3 Pricing Cards */}
          <div className="lg:col-span-8">
            <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
              {cards.map((plan, index) => {
                const isPopular = Boolean(plan.popular);
                return (
                  <MotionReveal key={plan.id} delay={index * 0.06}>
                    <div
                      className={`relative flex h-full flex-col justify-between rounded-2xl bg-white p-6 transition-all duration-200 hover:-translate-y-1 ${
                        isPopular
                          ? "border-2 border-[#3978F6] shadow-[0_18px_40px_rgba(57,120,246,0.14)]"
                          : "border border-[#E8ECF4] shadow-[0_4px_20px_rgba(23,28,49,0.04)] hover:border-[#C9D8FB]"
                      }`}
                    >
                      {isPopular && (
                        <span className="absolute -top-3.5 left-1/2 -translate-x-1/2 rounded-full bg-[#3978F6] px-3.5 py-1 text-[11px] font-bold text-white shadow-sm whitespace-nowrap">
                          Most Popular
                        </span>
                      )}

                      <div>
                        <h3 className="text-lg font-bold text-[#171C31]">
                          {plan.name}
                        </h3>
                        <p className="mt-0.5 text-xs text-[#68738A]">
                          {plan.subtitle}
                        </p>

                        <div className="mt-5 flex items-baseline gap-1.5 border-b border-[#EDF1F9] pb-5">
                          <span
                            className={`font-extrabold tracking-tight text-[#171C31] ${
                              plan.price === "Custom Pricing"
                                ? "text-xl sm:text-2xl"
                                : "text-3xl sm:text-4xl"
                            }`}
                          >
                            {plan.price}
                          </span>
                          {plan.period && (
                            <span className="text-xs font-medium text-[#68738A]">
                              {plan.period}
                            </span>
                          )}
                        </div>

                        <ul className="mt-5 space-y-3">
                          {plan.features.map((feature) => (
                            <li
                              key={feature}
                              className="flex items-center gap-2.5 text-sm text-[#171C31]"
                            >
                              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#E9F9F1] text-[#20B47A]">
                                <Check className="h-3 w-3" aria-hidden="true" />
                              </span>
                              <span>{feature}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="mt-7">
                        <Link
                          href={plan.ctaHref}
                          className={`inline-flex min-h-[44px] w-full items-center justify-center rounded-xl px-4 text-sm font-semibold transition-all duration-150 ${
                            isPopular
                              ? "bg-[#171C31] text-white shadow-sm hover:bg-[#252C49]"
                              : "border border-[#DCE3F0] bg-[#F7F9FF] text-[#171C31] hover:border-[#C5D1E8] hover:bg-[#EAF1FF]"
                          }`}
                        >
                          {plan.ctaLabel}
                        </Link>
                      </div>
                    </div>
                  </MotionReveal>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
