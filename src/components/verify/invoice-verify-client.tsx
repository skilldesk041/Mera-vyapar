"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Lock,
  Search,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type { PublicVerificationSummary } from "@/lib/invoice-verification-service";
import { downloadInvoicePdf } from "@/lib/pdf-invoice";

export function InvoiceVerifyClient({ initialToken }: { initialToken?: string }) {
  const [token, setToken] = useState(initialToken || "");
  const [invoiceNo, setInvoiceNo] = useState("");
  const [gstin, setGstin] = useState("");
  const [summary, setSummary] = useState<PublicVerificationSummary | null>(null);
  const [loading, setLoading] = useState(Boolean(initialToken));

  // OTP state
  const [otpOpen, setOtpOpen] = useState(false);
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSentMsg, setOtpSentMsg] = useState<string | null>(null);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [authorizedDetails, setAuthorizedDetails] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    if (!initialToken) return;
    fetch(`/api/verify/invoice?token=${encodeURIComponent(initialToken)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setSummary(d.result))
      .finally(() => setLoading(false));
  }, [initialToken]);

  const handleManualSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setAuthorizedDetails(null);
    try {
      const res = await fetch(
        `/api/verify/invoice?invoiceNo=${encodeURIComponent(invoiceNo)}&gstin=${encodeURIComponent(
          gstin
        )}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      setSummary(data.result);
      if (data.result?.token) setToken(data.result.token);
    } finally {
      setLoading(false);
    }
  };

  const handleRequestOtp = async () => {
    setOtpError(null);
    setOtpSentMsg(null);
    const res = await fetch("/api/verify/invoice", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "request_otp", token: summary?.token || token, phone }),
    });
    const data = await res.json();
    if (!res.ok) {
      setOtpError(data.error || "Failed to send OTP.");
      return;
    }
    setOtpSentMsg(data.message);
  };

  const handleVerifyOtp = async () => {
    setOtpError(null);
    const res = await fetch("/api/verify/invoice", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "verify_otp", token: summary?.token || token, phone, otp }),
    });
    const data = await res.json();
    if (!res.ok) {
      setOtpError(data.error || "Invalid or expired OTP.");
      return;
    }
    const detRes = await fetch("/api/verify/invoice", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "authorized_details",
        token: summary?.token || token,
        accessToken: data.accessToken,
      }),
    });
    const detData = await detRes.json();
    if (!detRes.ok) {
      setOtpError(detData.error || "Unable to fetch details.");
      return;
    }
    setAuthorizedDetails(detData.details);
    setOtpOpen(false);
  };

  return (
    <div className="min-h-screen bg-slate-50 py-10 px-4">
      <div className="mx-auto max-w-xl space-y-6">
        {/* Brand Header */}
        <div className="text-center space-y-1">
          <div className="inline-flex items-center gap-2 rounded-full bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-700">
            <ShieldCheck className="h-4 w-4" /> Mera Vyapar Public Invoice Verification
          </div>
          <h1 className="text-2xl font-bold text-slate-900">Verify Invoice Authenticity</h1>
          <p className="text-xs text-slate-500">
            Authoritative real-time verification against issuing business records.
          </p>
        </div>

        {/* Manual Search Box */}
        <form
          onSubmit={handleManualSearch}
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3"
        >
          <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Manual Invoice Lookup
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              type="text"
              required
              value={invoiceNo}
              onChange={(e) => setInvoiceNo(e.target.value)}
              placeholder="Invoice Number (e.g. INV-2026-0001)"
              className="h-10 rounded-xl border border-slate-200 px-3 text-xs"
            />
            <input
              type="text"
              required
              value={gstin}
              onChange={(e) => setGstin(e.target.value)}
              placeholder="Issuing Business GSTIN"
              className="h-10 rounded-xl border border-slate-200 px-3 text-xs uppercase"
            />
          </div>
          <button
            type="submit"
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#172033] py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Search className="h-4 w-4" /> Fetch &amp; Verify Invoice
          </button>
        </form>

        {/* Verification Result */}
        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
            Verifying invoice against business ledger...
          </div>
        ) : summary ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
            <div className="flex items-start gap-3">
              {summary.verificationStatus === "VERIFIED" ? (
                <CheckCircle2 className="h-7 w-7 text-emerald-600 shrink-0" />
              ) : summary.verificationStatus === "CANCELLED" ||
                summary.verificationStatus === "REVOKED" ? (
                <AlertTriangle className="h-7 w-7 text-amber-600 shrink-0" />
              ) : (
                <XCircle className="h-7 w-7 text-rose-600 shrink-0" />
              )}
              <div>
                <div className="text-sm font-bold text-slate-900">
                  Status: {summary.verificationStatus}
                </div>
                <p className="text-xs text-slate-600 mt-0.5">{summary.message}</p>
              </div>
            </div>

            {summary.invoiceNo && (
              <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4 text-xs">
                <div>
                  <div className="text-slate-500">Issuing Business</div>
                  <div className="font-bold text-slate-900">{summary.businessName}</div>
                </div>
                <div>
                  <div className="text-slate-500">Invoice Number</div>
                  <div className="font-mono font-bold text-slate-900">{summary.invoiceNo}</div>
                </div>
                <div>
                  <div className="text-slate-500">Invoice Date</div>
                  <div className="font-semibold text-slate-900">{summary.invoiceDate}</div>
                </div>
                {summary.totalAmount !== undefined && (
                  <div>
                    <div className="text-slate-500">Invoice Total</div>
                    <div className="font-bold text-slate-900">
                      ₹{summary.totalAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {summary.valid && !authorizedDetails && (
              <button
                type="button"
                onClick={() => setOtpOpen(true)}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 py-2.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
              >
                <Lock className="h-3.5 w-3.5" /> Show More Details (Customer OTP Verification)
              </button>
            )}

            {/* OTP Verification Box */}
            {otpOpen && !authorizedDetails && (
              <div className="rounded-xl border border-slate-200 p-4 space-y-3 bg-slate-50/70 text-xs">
                <div className="font-semibold text-slate-900">
                  Verify Registered Customer Phone
                </div>
                <div className="flex gap-2">
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Enter 10-digit registered mobile"
                    className="h-9 flex-1 rounded-lg border border-slate-200 bg-white px-3"
                  />
                  <button
                    type="button"
                    onClick={() => void handleRequestOtp()}
                    className="rounded-lg bg-[#172033] px-3 font-semibold text-white"
                  >
                    Send OTP
                  </button>
                </div>
                {otpSentMsg && <p className="text-emerald-700">{otpSentMsg}</p>}
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value)}
                    placeholder="Enter 6-digit OTP"
                    className="h-9 flex-1 rounded-lg border border-slate-200 bg-white px-3 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => void handleVerifyOtp()}
                    className="rounded-lg bg-indigo-600 px-4 font-semibold text-white"
                  >
                    Verify
                  </button>
                </div>
                {otpError && <p className="text-rose-600 font-medium">{otpError}</p>}
              </div>
            )}

            {/* Authorized Customer Details */}
            {authorizedDetails && (
              <div className="space-y-3 border-t border-slate-200 pt-4 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-emerald-700">
                    Authorized Customer Invoice Details
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      downloadInvoicePdf({
                        invoice: authorizedDetails.invoice as never,
                        business: authorizedDetails.business as never,
                        items: authorizedDetails.items as never,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-[#172033] px-3 py-1.5 font-semibold text-white"
                  >
                    <Download className="h-3.5 w-3.5" /> Download PDF
                  </button>
                </div>
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-3 py-2 text-left">Item</th>
                        <th className="px-3 py-2 text-right">Qty</th>
                        <th className="px-3 py-2 text-right">Rate</th>
                        <th className="px-3 py-2 text-right">GST</th>
                        <th className="px-3 py-2 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(authorizedDetails.items as Array<Record<string, unknown>>).map((it, idx) => (
                        <tr key={idx}>
                          <td className="px-3 py-2 font-medium">{String(it.product_name)}</td>
                          <td className="px-3 py-2 text-right">{Number(it.quantity)} {String(it.unit)}</td>
                          <td className="px-3 py-2 text-right">₹{Number(it.unit_price).toFixed(2)}</td>
                          <td className="px-3 py-2 text-right">₹{Number(it.tax_amount).toFixed(2)}</td>
                          <td className="px-3 py-2 text-right font-semibold">₹{Number(it.line_total).toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
