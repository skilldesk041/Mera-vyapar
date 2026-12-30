"use client";

import { useEffect, useState } from "react";
import {
  Activity,
  BadgePercent,
  BarChart3,
  Bell,
  Building2,
  CreditCard,
  FileText,
  Gauge,
  Globe,
  HeartPulse,
  KeyRound,
  Layers,
  Lock,
  LogOut,
  Menu,
  Moon,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Ticket,
  Users,
  X,
} from "lucide-react";
import { CustomModal } from "@/components/ui/custom-modal";
import { CustomBadge, CustomButton } from "@/components/ui/primitives";
import {
  BusinessesSection,
  CouponsSection,
  FeaturesSection,
  OverviewSection,
  PlansSection,
  SubscriptionsSection,
} from "./su-sections-core";
import { MonitoringCenter } from "./monitoring-center";
import {
  AnnouncementsSection,
  AuditLogsSection,
  HealthSection,
  LimitsAndRateSection,
  PaymentsSection,
  ReportsSection,
  SettingsSection,
  TicketsSection,
  UsersSection,
} from "./su-sections-ops";
import { SeoSection } from "./su-sections-seo";
import type { SuControlSnapshot, SuSectionId } from "./su-types";

const NAV_ITEMS: Array<{
  id: SuSectionId;
  label: string;
  icon: typeof Activity;
}> = [
  { id: "overview", label: "Overview", icon: Activity },
  { id: "monitoring", label: "Monitoring Center", icon: Activity },
  { id: "businesses", label: "Businesses", icon: Building2 },
  { id: "plans", label: "Plans & Pricing", icon: Sparkles },
  { id: "features", label: "Feature Access", icon: Layers },
  { id: "coupons", label: "Coupons & Offers", icon: BadgePercent },
  { id: "subscriptions", label: "Subscriptions", icon: CreditCard },
  { id: "limits", label: "Usage & Rate Limits", icon: Gauge },
  { id: "payments", label: "Payments & Refunds", icon: FileText },
  { id: "reports", label: "Revenue Reports", icon: BarChart3 },
  { id: "users", label: "Users & Staff", icon: Users },
  { id: "tickets", label: "Support Queries", icon: Ticket },
  { id: "announcements", label: "Announcements", icon: Bell },
  { id: "audit", label: "Audit Logs", icon: ShieldCheck },
  { id: "health", label: "System Health", icon: HeartPulse },
  { id: "seo", label: "SEO Management", icon: Globe },
  { id: "settings", label: "Platform Settings", icon: Settings },
];

export function SuPortalClient({
  initialSessionEmail,
  initialData,
}: {
  initialSessionEmail: string | null;
  initialData: SuControlSnapshot | null;
}) {
  const [sessionEmail, setSessionEmail] = useState<string | null>(initialSessionEmail);
  const [snapshot, setSnapshot] = useState<SuControlSnapshot | null>(initialData);

  // Two-step auth state
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [challengeToken, setChallengeToken] = useState("");
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pin, setPin] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  // Shell state
  const [activeSection, setActiveSection] = useState<SuSectionId>("overview");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const [toast, setToast] = useState<{ type: "ok" | "err"; msg: string } | null>(null);

  useEffect(() => {
    if (!sessionEmail || activeSection !== "tickets") return;
    const controller = new AbortController();
    let pending = false;
    const timer = setInterval(() => {
      if (document.hidden || pending) return;
      pending = true;
      fetch("/api/su/control", { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((json) => {
          if (json && json.plans) setSnapshot(json);
        })
        .catch(() => {})
        .finally(() => {
          pending = false;
        });
    }, 30000);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [sessionEmail, activeSection]);

  function showToast(type: "ok" | "err", msg: string) {
    setToast({ type, msg });
    setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 4500);
  }

  function toggleDarkMode() {
    const next = !darkMode;
    setDarkMode(next);
    if (typeof document !== "undefined") {
      document.documentElement.classList.toggle("dark", next);
    }
  }

  async function refreshSnapshot() {
    setBusy(true);
    try {
      const res = await fetch("/api/su/control");
      const json = await res.json();
      if (res.ok) {
        setSnapshot(json);
      } else {
        showToast("err", json.error || "Failed to refresh");
      }
    } finally {
      setBusy(false);
    }
  }

  async function callAction(
    action: string,
    payload: Record<string, unknown>,
    successMsg?: string
  ): Promise<boolean> {
    setBusy(true);
    try {
      const res = await fetch("/api/su/control", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...payload }),
      });
      const json = await res.json();
      if (!res.ok) {
        showToast("err", json.error || "Action failed");
        return false;
      }
      if (json.snapshot) setSnapshot(json.snapshot);
      if (action === "test_razorpay" && json.test) {
        showToast(
          json.test.ok ? "ok" : "err",
          json.test.message || "Razorpay test completed"
        );
      } else if (successMsg) {
        showToast("ok", successMsg);
      }
      return true;
    } catch {
      showToast("err", "Network error");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleStep1Submit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    try {
      const res = await fetch("/api/su/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "step1", email, password }),
      });
      const json = await res.json();
      if (!res.ok) {
        setAuthError(json.error || "Invalid credentials.");
        return;
      }
      setChallengeToken(String(json.challengeToken || ""));
      setPin("");
      setPinModalOpen(true);
    } catch {
      setAuthError("Network error while verifying credentials.");
    } finally {
      setAuthLoading(false);
    }
  }

  async function handlePinSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    try {
      const res = await fetch("/api/su/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "verify_pin", challengeToken, pin }),
      });
      const json = await res.json();
      if (!res.ok) {
        setAuthError(json.error || "Invalid Secret PIN.");
        return;
      }
      setPinModalOpen(false);
      setSessionEmail(email.trim().toLowerCase());
      await refreshSnapshot();
    } catch {
      setAuthError("Network error while verifying Secret PIN.");
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/su/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "logout" }),
    });
    setSessionEmail(null);
    setSnapshot(null);
    setEmail("");
    setPassword("");
    setChallengeToken("");
    setPin("");
  }

  if (!sessionEmail || !snapshot) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] dark:bg-slate-950 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl border border-[#EAECF0] dark:border-slate-800 bg-white dark:bg-slate-900 p-7 shadow-xl space-y-6">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-2xl bg-[#EEF4FF] dark:bg-blue-950/60 text-[#3478F6] flex items-center justify-center">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-[#101828] dark:text-slate-100">
                Mera Vyapar Super Admin
              </h1>
              <p className="text-xs text-[#667085] dark:text-slate-400">
                SaaS Control Panel • Two-step authorization required
              </p>
            </div>
          </div>

          {authError && !pinModalOpen && (
            <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-3.5 py-2.5 text-xs text-[#B91C1C]">
              {authError}
            </div>
          )}

          <form onSubmit={handleStep1Submit} className="space-y-4">
            <div>
              <label className="text-xs font-medium text-[#344054] dark:text-slate-300 block mb-1">
                Super Admin Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@meravyapar.in"
                className="w-full h-11 px-3.5 rounded-xl border border-[#D0D5DD] dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-[#101828] dark:text-slate-100 outline-none focus:border-[#3478F6]"
              />
            </div>

            <div>
              <label className="text-xs font-medium text-[#344054] dark:text-slate-300 block mb-1">
                Password
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full h-11 px-3.5 rounded-xl border border-[#D0D5DD] dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-[#101828] dark:text-slate-100 outline-none focus:border-[#3478F6]"
              />
            </div>

            <CustomButton
              type="submit"
              disabled={authLoading}
              className="w-full h-11"
            >
              <span className="inline-flex items-center gap-1.5">
                <Lock className="h-4 w-4" />
                {authLoading ? "Verifying..." : "Continue to Secret PIN"}
              </span>
            </CustomButton>
          </form>
        </div>

        <CustomModal
          open={pinModalOpen}
          onClose={() => setPinModalOpen(false)}
          title="Enter Super Admin Secret PIN"
          subtitle="Step 2 of 2: Enter your hardware/security PIN to unlock SaaS controls."
        >
          <form onSubmit={handlePinSubmit} className="space-y-4">
            {authError && (
              <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-3.5 py-2.5 text-xs text-[#B91C1C]">
                {authError}
              </div>
            )}
            <div>
              <label className="text-xs font-medium text-[#344054] dark:text-slate-300 block mb-1">
                Secret PIN
              </label>
              <input
                type="password"
                required
                autoFocus
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="Enter Secret PIN"
                className="w-full h-11 px-3.5 rounded-xl border border-[#D0D5DD] dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono tracking-widest outline-none focus:border-[#3478F6]"
              />
            </div>
            <div className="flex justify-end gap-2">
              <CustomButton
                type="button"
                variant="secondary"
                onClick={() => setPinModalOpen(false)}
              >
                Cancel
              </CustomButton>
              <CustomButton
                type="submit"
                disabled={authLoading}
              >
                <span className="inline-flex items-center gap-1.5">
                  <KeyRound className="h-4 w-4" />
                  {authLoading ? "Unlocking..." : "Unlock Super Admin"}
                </span>
              </CustomButton>
            </div>
          </form>
        </CustomModal>
      </div>
    );
  }

  const currentNav = NAV_ITEMS.find((n) => n.id === activeSection) || NAV_ITEMS[0];

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      <div className="px-4 py-4 border-b border-[#EAECF0] dark:border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-[#3478F6] text-white flex items-center justify-center">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-bold text-[#101828] dark:text-slate-100 leading-tight">
              Mera Vyapar
            </p>
            <p className="text-[11px] font-medium text-[#3478F6]">Super Admin</p>
          </div>
        </div>
        <button
          onClick={() => setMobileNavOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-[#667085]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              onClick={() => {
                setActiveSection(item.id);
                setMobileNavOpen(false);
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium transition ${
                active
                  ? "bg-[#EEF4FF] dark:bg-blue-950/60 text-[#3478F6] font-semibold"
                  : "text-[#475467] dark:text-slate-400 hover:bg-[#F9FAFB] dark:hover:bg-slate-800/60"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-3 border-t border-[#EAECF0] dark:border-slate-800 space-y-2">
        <div className="px-2 py-1.5 rounded-xl bg-[#F9FAFB] dark:bg-slate-800/60">
          <p className="text-[11px] text-[#667085]">Signed in as</p>
          <p className="text-xs font-semibold text-[#101828] dark:text-slate-100 truncate">
            {sessionEmail}
          </p>
        </div>
        <CustomButton
          variant="secondary"
          size="sm"
          className="w-full"
          onClick={handleLogout}
        >
          <span className="inline-flex items-center gap-1.5">
            <LogOut className="h-3.5 w-3.5" />
            Logout
          </span>
        </CustomButton>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F7F8FA] dark:bg-slate-950 text-[#101828] dark:text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-[#EAECF0] dark:border-slate-800 bg-white dark:bg-slate-900">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-10 w-64 bg-white dark:bg-slate-900 h-full border-r border-[#EAECF0] dark:border-slate-800">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="min-h-16 py-2 px-3 sm:px-6 border-b border-[#EAECF0] dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 rounded-xl border border-[#EAECF0] dark:border-slate-800 shrink-0"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-lg font-bold leading-tight truncate">
                {currentNav.label}
              </h1>
              <p className="hidden sm:block text-[11px] text-[#667085] dark:text-slate-400">
                Mera Vyapar SaaS Owner Control Plane
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <CustomBadge tone={snapshot.razorpay.isConfigured ? "green" : "orange"}>
              <span className="hidden sm:inline">Razorpay: </span>
              {snapshot.razorpay.isConfigured ? "Live" : "Unconfigured"}
            </CustomBadge>
            <CustomButton
              size="sm"
              variant="secondary"
              onClick={refreshSnapshot}
              disabled={busy}
            >
              <span className="inline-flex items-center gap-1.5">
                <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
                <span className="hidden sm:inline">Refresh</span>
              </span>
            </CustomButton>
            <button
              onClick={toggleDarkMode}
              aria-label="Toggle Theme"
              className="h-9 w-9 rounded-xl border border-[#EAECF0] dark:border-slate-800 flex items-center justify-center hover:bg-[#F9FAFB] dark:hover:bg-slate-800"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        {toast && (
          <div
            className={`mx-4 sm:mx-6 mt-4 rounded-xl px-4 py-2.5 text-xs font-medium border ${
              toast.type === "ok"
                ? "bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]"
                : "bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]"
            }`}
          >
            {toast.msg}
          </div>
        )}

        <main className="flex-1 p-3 sm:p-6 max-w-7xl w-full mx-auto min-w-0 overflow-x-hidden">
          {activeSection === "overview" && <OverviewSection snapshot={snapshot} />}
          {activeSection === "monitoring" && <MonitoringCenter />}
          {activeSection === "businesses" && (
            <BusinessesSection snapshot={snapshot} callAction={callAction} busy={busy} />
          )}
          {activeSection === "plans" && (
            <PlansSection snapshot={snapshot} callAction={callAction} busy={busy} />
          )}
          {activeSection === "features" && (
            <FeaturesSection snapshot={snapshot} callAction={callAction} busy={busy} />
          )}
          {activeSection === "coupons" && (
            <CouponsSection snapshot={snapshot} callAction={callAction} busy={busy} />
          )}
          {activeSection === "subscriptions" && (
            <SubscriptionsSection snapshot={snapshot} callAction={callAction} busy={busy} />
          )}
          {activeSection === "limits" && (
            <LimitsAndRateSection snapshot={snapshot} callAction={callAction} busy={busy} />
          )}
          {activeSection === "payments" && (
            <PaymentsSection snapshot={snapshot} callAction={callAction} busy={busy} />
          )}
          {activeSection === "reports" && <ReportsSection snapshot={snapshot} />}
          {activeSection === "users" && (
            <UsersSection snapshot={snapshot} callAction={callAction} busy={busy} />
          )}
          {activeSection === "tickets" && (
            <TicketsSection snapshot={snapshot} callAction={callAction} busy={busy} />
          )}
          {activeSection === "announcements" && (
            <AnnouncementsSection snapshot={snapshot} callAction={callAction} busy={busy} />
          )}
          {activeSection === "audit" && <AuditLogsSection snapshot={snapshot} />}
          {activeSection === "health" && <HealthSection snapshot={snapshot} />}
          {activeSection === "seo" && (
            <SeoSection snapshot={snapshot} callAction={callAction} busy={busy} />
          )}
          {activeSection === "settings" && (
            <SettingsSection snapshot={snapshot} callAction={callAction} busy={busy} />
          )}
        </main>
      </div>
    </div>
  );
}
