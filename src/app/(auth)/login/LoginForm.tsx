"use client";

import { useCallback, useState, useEffect } from "react";
import Link from "@/components/IntentLink";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import { Mail, Lock, Eye, EyeOff, ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import { createRecoveryClient, RESET_PASSWORD_PATH } from "@/lib/password-recovery";
import { AuthHeading, AuthNotices, AuthShell, authField, authLabel } from "@/components/v2/glass/auth-shell";
import { href } from "@/components/v2/glass/routes";

type Mode = "signin" | "signup" | "forgot";

/** Only same-site paths: "?redirect=https://elsewhere" or "//elsewhere" falls back to the dashboard. */
function safeRedirect(wanted: string | null): string {
  return wanted && wanted.startsWith("/") && !wanted.startsWith("//") && !wanted.startsWith("/\\") ? wanted : "/dashboard";
}

/** Where to go after signing in: the ?redirect= path when it is one of ours, else the dashboard. */
function redirectTarget(): string {
  return safeRedirect(new URLSearchParams(window.location.search).get("redirect"));
}

/** Where Google sends the trader back to. Keep it exactly as listed in Supabase's redirect URLs. */
const GOOGLE_CALLBACK = "/auth/callback?next=/dashboard";
/** The page to open after a Google sign-in when it is not the dashboard (read by /auth/callback). */
const NEXT_COOKIE = "tpp_next";

/** /go/* routes hand over to another site (the terminal), so they need a full page load, not a client-side push. */
function leavesTheApp(path: string) {
  return path.startsWith("/go/");
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 48 48" width={16} height={16} aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3c-1.7 4.6-6 8-11.3 8a12 12 0 1 1 0-24c3 0 5.7 1.1 7.8 3l5.7-5.7A20 20 0 0 0 24 4a20 20 0 1 0 19.6 16.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.6 16 19 13 24 13c3 0 5.7 1.1 7.8 3l5.7-5.7A20 20 0 0 0 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44a20 20 0 0 0 13.4-5.2l-6.2-5.2A12 12 0 0 1 12.7 28l-6.5 5A20 20 0 0 0 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3a12 12 0 0 1-4.1 5.6l6.2 5.2c-.4.4 6.6-4.8 6.6-14.8 0-1.3-.1-2.3-.4-3.5z" />
    </svg>
  );
}


/** The sign-in / sign-up form. The page decides the starting mode and whether the visitor came from a referral link. */
export function LoginForm({ initialMode, invited, passwordReset, oauthError }: {
  initialMode: Mode;
  invited: boolean;
  passwordReset: boolean;
  oauthError: boolean;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [show, setShow] = useState(false);
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [terms, setTerms] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(oauthError
    ? "Google sign-in could not finish. If you created an account with email, try signing in with your password or use Forgot password."
    : null);
  const [success, setSuccess] = useState<string | null>(passwordReset ? "Password updated. Sign in with your new password." : null);

  const isEmailValid = email.length === 0 || /^\S+@\S+\.\S+$/.test(email);
  const isPwValid = mode !== "signup" || pw.length === 0 || pw.length >= 8;

  const goNext = useCallback(() => {
    const target = redirectTarget();
    if (leavesTheApp(target)) window.location.assign(target);
    else router.push(target);
  }, [router]);

  // Auto-redirect if already logged in (same-site paths only, never an outside URL)
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) goNext();
    });
  }, [goNext]);

  function selectMode(next: Mode) {
    setError(null);
    setSuccess(null);
    setMode(next);
  }

  const handleCredentials = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !pw) {
      setError("Enter your email and password.");
      return;
    }
    if (mode === "signup" && pw.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (mode === "signup" && !terms) {
      setError("You must agree to the Terms of Service and Risk Disclosure.");
      return;
    }

    setLoading(true);
    try {
      let finishPartnerReferral = false;
      if (mode === "signup") {
        const response = await fetch("/api/auth/signup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: normalizedEmail, password: pw, terms }),
        });
        const signup = await response.json().catch(() => null);
        if (!response.ok) throw new Error(signup?.error ?? "Could not create your account. Please try again.");
        finishPartnerReferral = signup?.finishPartnerReferral === true;

        // The sign-in form uses the credentials already in memory.
        setEmail(normalizedEmail);
        setShow(false);
        selectMode("signin");
      }

      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password: pw,
      });
      if (signInError?.code === "invalid_credentials" || signInError?.code === "email_not_confirmed") {
        throw new Error("Could not sign in with that email and password. Use Forgot password or continue with Google if you originally signed up with Google.");
      }
      if (signInError) throw signInError;

      setPw("");
      if (finishPartnerReferral) {
        const finish = new URL("/auth/partner-referral", window.location.origin);
        finish.searchParams.set("next", redirectTarget());
        window.location.assign(finish.href);
      } else {
        goNext();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "An authentication error occurred.");
    } finally {
      setLoading(false);
    }
  };

  const continueWithGoogle = async () => {
    if (loading) return;
    setError(null);
    setSuccess(null);
    if (mode === "signup" && !terms) {
      setError("You must agree to the Terms of Service and Risk Disclosure.");
      return;
    }
    setLoading(true);
    try {
      // The callback address must match Supabase's redirect allow-list character for character: an
      // encoded "next=%2Fdashboard" does not, and Supabase then sends the trader to the bare site URL,
      // skipping /auth/callback (no referral recorded, no sign-up signal). So the address never changes;
      // any other destination (for example /go/terminal) rides in a short-lived cookie.
      const target = redirectTarget();
      document.cookie =
        target === "/dashboard"
          ? `${NEXT_COOKIE}=; path=/; max-age=0; samesite=lax`
          : `${NEXT_COOKIE}=${encodeURIComponent(target)}; path=/; max-age=600; samesite=lax`;
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}${GOOGLE_CALLBACK}` },
      });
      if (oauthError) throw oauthError;
    } catch (err) {
      setError(err instanceof Error ? err.message : "An error occurred with Google sign-in.");
      setLoading(false);
    }
  };

  const step = { initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: -12 }, transition: { duration: 0.3, ease: [0.22, 1, 0.36, 1] as const } };
  const linkButton = "cursor-pointer font-semibold text-[var(--g-lime)] transition-colors hover:text-[var(--g-lime-soft)] disabled:opacity-50";

  return (
    <AuthShell
      eyebrow="Welcome to TPP"
      lead="Fund your skills."
      fade="Trade our capital."
      lede="Your dashboard, challenges and payouts, all in one place."
    >
      {/* Toggle */}
      <div className="relative mb-10 grid w-full max-w-[320px] grid-cols-2 rounded-full bg-white/[0.05] p-1 ring-1 ring-white/10">
        <motion.div
          transition={{ type: "spring", stiffness: 400, damping: 30 }}
          animate={{ x: mode === "signin" || mode === "forgot" ? 0 : "100%" }}
          className="absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-full bg-white"
          aria-hidden="true"
        />
        {(["signin", "signup"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => selectMode(m)}
            disabled={loading}
            className={cn(
              "relative z-10 cursor-pointer rounded-full py-2.5 text-center text-[14px] font-semibold transition-colors disabled:opacity-50",
              (mode === m || (mode === "forgot" && m === "signin")) ? "text-[var(--g-ink)]" : "text-white/60 hover:text-white",
            )}
          >
            {m === "signin" ? "Sign in" : "Create account"}
          </button>
        ))}
      </div>

      <AnimatePresence mode="wait">
        {mode === "forgot" ? (
          <motion.div key="forgot" {...step}>
            <AuthHeading lead="Reset your" fade="password." lede="Enter your email and we'll send you a reset link." />
            <AuthNotices error={error} success={success} />

            <form
              className="space-y-4"
              onSubmit={async (e) => {
                e.preventDefault();
                setError(null);
                setSuccess(null);
                if (!email) {
                  setError("Please enter your email address.");
                  return;
                }
                setLoading(true);
                try {
                  const redirectTo = new URL(RESET_PASSWORD_PATH, process.env.NEXT_PUBLIC_SITE_URL ?? window.location.origin).href;
                  const { error: resetError } = await createRecoveryClient().auth.resetPasswordForEmail(
                    email.trim().toLowerCase(),
                    { redirectTo },
                  );
                  if (resetError) throw resetError;
                  setSuccess("Check your email for a password reset link.");
                } catch (err) {
                  setError(err instanceof Error ? err.message : "An error occurred.");
                } finally {
                  setLoading(false);
                }
              }}
            >
              <div>
                <label htmlFor="forgot-email" className={authLabel}>
                  Email address
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-white/40" strokeWidth={2.2} />
                  <input
                    id="forgot-email"
                    type="email"
                    autoComplete="email"
                    disabled={loading}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@domain.com"
                    className={cn(authField(!isEmailValid), "pr-4 pl-11")}
                  />
                </div>
                {!isEmailValid && <p className="mt-1.5 text-[12.5px] text-red-300">Enter a valid email address.</p>}
              </div>

              <button type="submit" disabled={loading} className="g-btn g-btn-lime group mt-2 w-full cursor-pointer disabled:opacity-60">
                {loading ? "Please wait..." : "Send Reset Link"}
                {!loading && <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" strokeWidth={2.2} />}
              </button>
            </form>

            <p className="mt-8 text-center text-[13px] text-white/50">
              <button type="button" onClick={() => selectMode("signin")} disabled={loading} className={linkButton}>
                Back to Sign In
              </button>
            </p>
          </motion.div>
        ) : (
          <motion.div key={mode} {...step}>
            {invited && mode === "signup" ? (
              <p className="mb-5 inline-flex items-center gap-2 rounded-full bg-[var(--g-lime)]/10 px-3.5 py-1.5 text-[12.5px] font-semibold text-[var(--g-lime-soft)] ring-1 ring-[var(--g-lime)]/25">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--g-lime)]" />
                You were invited by a friend
              </p>
            ) : null}
            {mode === "signin" ? (
              <AuthHeading lead="Welcome" fade="back." lede="Sign in to access your dashboard, payouts, and challenges." />
            ) : (
              <AuthHeading lead="Create your" fade="account." lede="Sign up with your email or Google account." />
            )}
            <AuthNotices error={error} success={success} />

            <form className="space-y-4" onSubmit={handleCredentials}>
              {/* Email */}
              <div>
                <label htmlFor="email" className={authLabel}>
                  Email address
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-white/40" strokeWidth={2.2} />
                  <input
                    id="email"
                    type="email"
                    autoComplete="email"
                    disabled={loading}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@domain.com"
                    className={cn(authField(!isEmailValid), "pr-4 pl-11")}
                  />
                </div>
                {!isEmailValid && <p className="mt-1.5 text-[12.5px] text-red-300">Enter a valid email address.</p>}
              </div>

              {/* Password */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label htmlFor="pw" className="text-[13px] font-medium text-white/70">
                    Password
                  </label>
                  {mode === "signin" && (
                    <button type="button" onClick={() => selectMode("forgot")} disabled={loading} className={cn(linkButton, "text-[12.5px]")}>
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-white/40" strokeWidth={2.2} />
                  <input
                    id="pw"
                    type={show ? "text" : "password"}
                    value={pw}
                    disabled={loading}
                    autoComplete={mode === "signup" ? "new-password" : "current-password"}
                    onChange={(e) => setPw(e.target.value)}
                    placeholder={mode === "signup" ? "At least 8 characters" : "Your password"}
                    className={cn(authField(!isPwValid), "pr-12 pl-11")}
                  />
                  <button
                    type="button"
                    aria-label={show ? "Hide password" : "Show password"}
                    onClick={() => setShow((s) => !s)}
                    disabled={loading}
                    className="absolute top-1/2 right-3 grid h-8 w-8 -translate-y-1/2 cursor-pointer place-items-center rounded-full text-white/45 transition-colors hover:text-white"
                  >
                    {show ? <EyeOff className="h-4 w-4" strokeWidth={2.2} /> : <Eye className="h-4 w-4" strokeWidth={2.2} />}
                  </button>
                </div>
                {!isPwValid && <p className="mt-1.5 text-[12.5px] text-red-300">Password must be at least 8 characters.</p>}
              </div>

              {mode === "signup" && (
                <label className="flex cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    checked={terms}
                    disabled={loading}
                    onChange={(e) => setTerms(e.target.checked)}
                    className="mt-0.5 size-4 shrink-0 accent-[var(--g-lime)]"
                  />
                  <span className="text-[13px] leading-relaxed text-white/70">
                    I agree to the{" "}
                    <Link href={href("terms")} target="_blank" className="text-white underline underline-offset-2">
                      Terms of Service
                    </Link>{" "}
                    and{" "}
                    <Link href={href("risk-disclosure")} target="_blank" className="text-white underline underline-offset-2">
                      Risk Disclosure
                    </Link>
                    .
                  </span>
                </label>
              )}
              <button type="submit" disabled={loading} className="g-btn g-btn-lime group mt-2 w-full cursor-pointer disabled:opacity-60">
                {loading ? "Please wait..." : mode === "signup" ? "Create Account" : "Sign In"}
                {!loading && <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" strokeWidth={2.2} />}
              </button>
            </form>

            <div className="my-7 flex items-center gap-4">
              <div className="h-px flex-1 bg-white/10" />
              <span className="text-[11.5px] tracking-wider text-white/40 uppercase">or continue with</span>
              <div className="h-px flex-1 bg-white/10" />
            </div>

            <button
              type="button"
              onClick={continueWithGoogle}
              disabled={loading}
              className="g-btn g-btn-glass w-full cursor-pointer disabled:opacity-50"
            >
              <GoogleIcon /> Continue with Google
            </button>

            <p className="mt-8 text-center text-[13px] text-white/50">
              {mode === "signin" ? (
                <>
                  Don&apos;t have an account?{" "}
                  <button type="button" onClick={() => selectMode("signup")} disabled={loading} className={linkButton}>
                    Create one
                  </button>
                </>
              ) : (
                <>
                  Already have an account?{" "}
                  <button type="button" onClick={() => selectMode("signin")} disabled={loading} className={linkButton}>
                    Sign in
                  </button>
                </>
              )}
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </AuthShell>
  );
}
