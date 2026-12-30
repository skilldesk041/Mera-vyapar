"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  updateProfile,
} from "firebase/auth";
import {
  Building2,
  Eye,
  EyeOff,
  Lock,
  LogIn,
  Mail,
  MapPin,
  Phone,
  Sparkles,
  User,
  UserPlus,
} from "lucide-react";
import { SITE_CONFIG } from "@/config/site";
import {
  firebaseAuth,
  googleProvider,
  initFirebaseAnalytics,
} from "@/lib/firebase-client";

function GoogleIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

function formatFirebaseError(err: unknown): string {
  if (typeof err === "object" && err !== null && "code" in err) {
    const code = String((err as { code: string }).code);
    switch (code) {
      case "auth/invalid-credential":
      case "auth/wrong-password":
      case "auth/user-not-found":
        return "Invalid email or password.";
      case "auth/email-already-in-use":
        return "An account with this email already exists.";
      case "auth/weak-password":
        return "Password should be at least 6 characters.";
      case "auth/popup-closed-by-user":
        return "Google sign-in popup was closed before completing.";
      case "auth/popup-blocked":
        return "Popup was blocked by your browser. Redirecting to Google Sign-In...";
      case "auth/too-many-requests":
        return "Too many attempts. Please wait a few minutes and try again.";
      case "auth/operation-not-allowed":
        return "This sign-in method is not enabled in Firebase Console yet.";
      case "auth/unauthorized-domain":
        return "This domain is not authorized in Firebase Authentication. Add it in Firebase Console → Authentication → Settings → Authorized domains.";
      default:
        return "Authentication failed. Please try again.";
    }
  }
  return err instanceof Error ? err.message : "Authentication failed.";
}

async function exchangeFirebaseToken(
  idToken: string,
  extra?: Record<string, unknown>
) {
  const res = await fetch("/api/auth/firebase", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken, ...extra }),
  });
  const text = await res.text();
  let data: { error?: string; redirectTo?: string } = {};
  if (text) {
    try {
      data = JSON.parse(text) as { error?: string; redirectTo?: string };
    } catch {
      // Non-JSON response body
    }
  }
  if (!res.ok) {
    throw new Error(data.error ?? `Workspace login failed (HTTP ${res.status}).`);
  }
  return data.redirectTo ?? "/dashboard";
}

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    initFirebaseAnalytics().catch(() => {});
    // Handle Google redirect sign-in result cleanly
    getRedirectResult(firebaseAuth)
      .then(async (cred) => {
        if (!cred) return;
        sessionStorage.removeItem("mv_google_redirect");
        setLoading(true);
        const idToken = await cred.user.getIdToken();
        const redirectTo = await exchangeFirebaseToken(idToken, { rememberMe: true });
        window.location.assign(redirectTo);
      })
      .catch((err) => {
        sessionStorage.removeItem("mv_google_redirect");
        if (err) setError(formatFirebaseError(err));
      })
      .finally(() => {
        setLoading(false);
      });
  }, [router]);

  async function handleFirebaseLogin(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    setError(null);

    try {
      const cred = await signInWithEmailAndPassword(
        firebaseAuth,
        email.trim(),
        password
      );
      const idToken = await cred.user.getIdToken();
      const redirectTo = await exchangeFirebaseToken(idToken, { rememberMe });
      window.location.assign(redirectTo);
    } catch (err) {
      setError(formatFirebaseError(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleLogin() {
    if (loading) return;
    setLoading(true);
    setError(null);

    try {
      const cred = await signInWithPopup(firebaseAuth, googleProvider);
      const idToken = await cred.user.getIdToken();
      const redirectTo = await exchangeFirebaseToken(idToken, { rememberMe });
      window.location.assign(redirectTo);
    } catch (err) {
      const code =
        typeof err === "object" && err !== null && "code" in err
          ? String((err as { code: string }).code)
          : "";
      if (code === "auth/popup-blocked") {
        try {
          sessionStorage.setItem("mv_google_redirect", "1");
          await signInWithRedirect(firebaseAuth, googleProvider);
          return;
        } catch (redirectErr) {
          sessionStorage.removeItem("mv_google_redirect");
          setError(formatFirebaseError(redirectErr));
        }
      } else {
        setError(formatFirebaseError(err));
      }
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleFirebaseLogin} className="mt-6 space-y-4">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#FEE2E2] bg-[#FEF2F2] px-3.5 py-2.5 text-xs font-medium text-[#EF4444]"
        >
          {error}
        </div>
      )}

      <div>
        <label
          htmlFor="login-email"
          className="mb-1.5 block text-xs font-semibold text-[#171C31]"
        >
          Email Address
        </label>
        <div className="relative">
          <Mail
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A94A6]"
            aria-hidden="true"
          />
          <input
            id="login-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="owner@business.in"
            className="h-11 w-full rounded-xl border border-[#DCE3F0] bg-[#FAFBFD] pl-10 pr-3.5 text-sm text-[#171C31] placeholder:text-[#8A94A6] focus:border-[#3978F6] focus:bg-white focus:outline-none"
          />
        </div>
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <label
            htmlFor="login-password"
            className="block text-xs font-semibold text-[#171C31]"
          >
            Password
          </label>
          <Link
            href="/forgot-password"
            className="text-[11px] font-semibold text-[#3978F6] hover:underline"
          >
            Forgot password?
          </Link>
        </div>
        <div className="relative">
          <Lock
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A94A6]"
            aria-hidden="true"
          />
          <input
            id="login-password"
            type={showPassword ? "text" : "password"}
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter your password"
            className="h-11 w-full rounded-xl border border-[#DCE3F0] bg-[#FAFBFD] pl-10 pr-10 text-sm text-[#171C31] placeholder:text-[#8A94A6] focus:border-[#3978F6] focus:bg-white focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setShowPassword((p) => !p)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8A94A6] hover:text-[#171C31] cursor-pointer"
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between text-xs">
        <label className="inline-flex cursor-pointer items-center gap-2 text-[#475467]">
          <input
            type="checkbox"
            checked={rememberMe}
            onChange={(e) => setRememberMe(e.target.checked)}
            className="h-4 w-4 rounded border-[#DCE3F0] accent-[#171C31]"
          />
          Remember me for 30 days
        </label>
      </div>

      <button
        type="submit"
        disabled={loading}
        className="mt-2 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#171C31] px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#252C49] disabled:opacity-60 cursor-pointer"
      >
        <LogIn className="h-4 w-4" aria-hidden="true" />
        <span>{loading ? "Signing in..." : "Sign In to Dashboard"}</span>
      </button>

      <button
        type="button"
        disabled={loading}
        onClick={handleGoogleLogin}
        className="inline-flex h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-[#DCE3F0] bg-white px-5 text-sm font-semibold text-[#171C31] transition-colors hover:bg-[#F7F9FF] disabled:opacity-60 cursor-pointer"
      >
        <GoogleIcon />
        <span>Continue with Google</span>
      </button>

      <p className="pt-1 text-center text-[11px] text-[#8A94A6]">
        By signing in, you agree to our{" "}
        <Link href={SITE_CONFIG.routes.terms} className="underline hover:text-[#171C31]">
          Terms
        </Link>{" "}
        &amp;{" "}
        <Link href={SITE_CONFIG.routes.privacy} className="underline hover:text-[#171C31]">
          Privacy Policy
        </Link>
        .
      </p>

      <p className="text-center text-xs text-[#68738A]">
        New to {SITE_CONFIG.name}?{" "}
        <Link
          href={SITE_CONFIG.routes.signup}
          className="font-semibold text-[#3978F6] hover:underline"
        >
          Create Business Account
        </Link>
      </p>
    </form>
  );
}

const BUSINESS_TYPES = [
  "Retail",
  "Wholesale",
  "Distributor",
  "Manufacturer",
  "Service Business",
  "Other",
];

export function SignupForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [businessName, setBusinessName] = useState("");
  const [businessType, setBusinessType] = useState("Retail");
  const [stateName, setStateName] = useState("");
  const [pincode, setPincode] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(true);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    initFirebaseAnalytics().catch(() => {});
    getRedirectResult(firebaseAuth)
      .then(async (cred) => {
        if (!cred) return;
        sessionStorage.removeItem("mv_google_redirect");
        setLoading(true);
        const idToken = await cred.user.getIdToken();
        const redirectTo = await exchangeFirebaseToken(idToken, { rememberMe: true });
        window.location.assign(redirectTo);
      })
      .catch((err) => {
        sessionStorage.removeItem("mv_google_redirect");
        if (err) setError(formatFirebaseError(err));
      })
      .finally(() => {
        setLoading(false);
      });
  }, [router]);

  async function handleSignup(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    if (!acceptedTerms) {
      setError("Please accept the Terms of Service and Privacy Policy.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    if (pincode && !/^\d{6}$/.test(pincode.trim())) {
      setError("PIN code must be 6 digits.");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const cred = await createUserWithEmailAndPassword(
        firebaseAuth,
        email.trim(),
        password
      );
      if (name.trim()) {
        await updateProfile(cred.user, { displayName: name.trim() });
      }
      sendEmailVerification(cred.user).catch(() => {});

      const idToken = await cred.user.getIdToken();
      await exchangeFirebaseToken(idToken, {
        name: name.trim(),
        phone: phone.trim(),
        businessName: businessName.trim(),
        businessType: businessType.toLowerCase().replace(/\s+/g, "_"),
        state: stateName.trim(),
        pincode: pincode.trim(),
      });
      router.push("/verify-email");
      router.refresh();
    } catch (err) {
      setError(formatFirebaseError(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleSignup() {
    if (loading) return;
    setLoading(true);
    setError(null);

    try {
      const cred = await signInWithPopup(firebaseAuth, googleProvider);
      const idToken = await cred.user.getIdToken();
      const redirectTo = await exchangeFirebaseToken(idToken, {
        name: name.trim() || undefined,
        phone: phone.trim() || undefined,
        businessName: businessName.trim() || undefined,
        businessType: businessType.toLowerCase().replace(/\s+/g, "_"),
        state: stateName.trim() || undefined,
        pincode: pincode.trim() || undefined,
        rememberMe: true,
      });
      window.location.assign(redirectTo);
    } catch (err) {
      const code =
        typeof err === "object" && err !== null && "code" in err
          ? String((err as { code: string }).code)
          : "";
      if (code === "auth/popup-blocked") {
        try {
          sessionStorage.setItem("mv_google_redirect", "1");
          await signInWithRedirect(firebaseAuth, googleProvider);
          return;
        } catch (redirectErr) {
          sessionStorage.removeItem("mv_google_redirect");
          setError(formatFirebaseError(redirectErr));
        }
      } else {
        setError(formatFirebaseError(err));
      }
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSignup} className="mt-6 space-y-3.5">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#FEE2E2] bg-[#FEF2F2] px-3.5 py-2.5 text-xs font-medium text-[#EF4444]"
        >
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="signup-name" className="mb-1 block text-xs font-semibold text-[#171C31]">
            Full Name
          </label>
          <div className="relative">
            <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A94A6]" />
            <input
              id="signup-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Vinkal Prajapati"
              className="h-10 w-full rounded-xl border border-[#DCE3F0] bg-[#FAFBFD] pl-9 pr-3 text-sm focus:border-[#3978F6] focus:bg-white focus:outline-none"
            />
          </div>
        </div>
        <div>
          <label htmlFor="signup-phone" className="mb-1 block text-xs font-semibold text-[#171C31]">
            Mobile Number
          </label>
          <div className="relative">
            <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A94A6]" />
            <input
              id="signup-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="9876543210"
              className="h-10 w-full rounded-xl border border-[#DCE3F0] bg-[#FAFBFD] pl-9 pr-3 text-sm focus:border-[#3978F6] focus:bg-white focus:outline-none"
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="signup-business" className="mb-1 block text-xs font-semibold text-[#171C31]">
            Business Name
          </label>
          <div className="relative">
            <Building2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A94A6]" />
            <input
              id="signup-business"
              type="text"
              required
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              placeholder="Sharma Kirana & Mart"
              className="h-10 w-full rounded-xl border border-[#DCE3F0] bg-[#FAFBFD] pl-9 pr-3 text-sm focus:border-[#3978F6] focus:bg-white focus:outline-none"
            />
          </div>
        </div>
        <div>
          <label htmlFor="signup-btype" className="mb-1 block text-xs font-semibold text-[#171C31]">
            Business Type
          </label>
          <select
            id="signup-btype"
            value={businessType}
            onChange={(e) => setBusinessType(e.target.value)}
            className="h-10 w-full rounded-xl border border-[#DCE3F0] bg-[#FAFBFD] px-3 text-sm focus:border-[#3978F6] focus:bg-white focus:outline-none"
          >
            {BUSINESS_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="signup-state" className="mb-1 block text-xs font-semibold text-[#171C31]">
            State
          </label>
          <div className="relative">
            <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A94A6]" />
            <input
              id="signup-state"
              type="text"
              value={stateName}
              onChange={(e) => setStateName(e.target.value)}
              placeholder="Maharashtra"
              className="h-10 w-full rounded-xl border border-[#DCE3F0] bg-[#FAFBFD] pl-9 pr-3 text-sm focus:border-[#3978F6] focus:bg-white focus:outline-none"
            />
          </div>
        </div>
        <div>
          <label htmlFor="signup-pin" className="mb-1 block text-xs font-semibold text-[#171C31]">
            PIN Code
          </label>
          <input
            id="signup-pin"
            type="text"
            value={pincode}
            onChange={(e) => setPincode(e.target.value)}
            placeholder="400001"
            className="h-10 w-full rounded-xl border border-[#DCE3F0] bg-[#FAFBFD] px-3 text-sm focus:border-[#3978F6] focus:bg-white focus:outline-none"
          />
        </div>
      </div>

      <div>
        <label htmlFor="signup-email" className="mb-1 block text-xs font-semibold text-[#171C31]">
          Email Address
        </label>
        <div className="relative">
          <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A94A6]" />
          <input
            id="signup-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="owner@business.in"
            className="h-10 w-full rounded-xl border border-[#DCE3F0] bg-[#FAFBFD] pl-9 pr-3 text-sm focus:border-[#3978F6] focus:bg-white focus:outline-none"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="signup-password" className="mb-1 block text-xs font-semibold text-[#171C31]">
            Password
          </label>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A94A6]" />
            <input
              id="signup-password"
              type={showPassword ? "text" : "password"}
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Min 6 chars"
              className="h-10 w-full rounded-xl border border-[#DCE3F0] bg-[#FAFBFD] pl-9 pr-9 text-sm focus:border-[#3978F6] focus:bg-white focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowPassword((p) => !p)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8A94A6] hover:text-[#171C31] cursor-pointer"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>
        <div>
          <label htmlFor="signup-confirm" className="mb-1 block text-xs font-semibold text-[#171C31]">
            Confirm Password
          </label>
          <input
            id="signup-confirm"
            type={showPassword ? "text" : "password"}
            required
            minLength={6}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Repeat password"
            className="h-10 w-full rounded-xl border border-[#DCE3F0] bg-[#FAFBFD] px-3 text-sm focus:border-[#3978F6] focus:bg-white focus:outline-none"
          />
        </div>
      </div>

      <label className="flex items-start gap-2 text-xs text-[#475467]">
        <input
          type="checkbox"
          checked={acceptedTerms}
          onChange={(e) => setAcceptedTerms(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-[#DCE3F0] accent-[#171C31]"
        />
        <span>
          I agree to the{" "}
          <Link href={SITE_CONFIG.routes.terms} className="font-semibold text-[#3978F6] underline">
            Terms of Service
          </Link>{" "}
          and{" "}
          <Link href={SITE_CONFIG.routes.privacy} className="font-semibold text-[#3978F6] underline">
            Privacy Policy
          </Link>
          .
        </span>
      </label>

      <button
        type="submit"
        disabled={loading}
        className="mt-1 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#171C31] px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#252C49] disabled:opacity-60 cursor-pointer"
      >
        <UserPlus className="h-4 w-4" aria-hidden="true" />
        <span>{loading ? "Creating workspace..." : "Create Account & Verify Email"}</span>
      </button>

      <button
        type="button"
        disabled={loading}
        onClick={handleGoogleSignup}
        className="inline-flex h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-[#DCE3F0] bg-white px-5 text-sm font-semibold text-[#171C31] transition-colors hover:bg-[#F7F9FF] disabled:opacity-60 cursor-pointer"
      >
        <GoogleIcon />
        <span>Sign up with Google</span>
      </button>

      <p className="pt-1 text-center text-xs text-[#68738A]">
        Already have an account?{" "}
        <Link href={SITE_CONFIG.routes.login} className="font-semibold text-[#3978F6] hover:underline">
          Login
        </Link>
      </p>
    </form>
  );
}
