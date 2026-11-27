"use client";

import React, { useState, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Header } from "@/components/Header";
import { Marquee } from "@/components/Marquee";
import { Sticker } from "@/components/Sticker";
import { RetroButton } from "@/components/RetroButton";
import { validateRmkecEmail } from "@/lib/auth-service";
import api from "@/lib/api";
import { sounds } from "@/lib/sound";
import { Flame, ShieldAlert, Sparkles, AlertCircle, ArrowRight, Lock } from "lucide-react";

function AuthContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialRole = searchParams.get("role") as "boy" | "girl" | null;

  const [role, setRole] = useState<"boy" | "girl">(initialRole === "boy" ? "boy" : "girl");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (initialRole === "boy" || initialRole === "girl") {
      setRole(initialRole);
    }
  }, [initialRole]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    sounds.playTap();

    const val = validateRmkecEmail(email);
    if (!val.valid) {
      sounds.vibrate(50);
      setError(val.error || "Invalid RMKEC email");
      return;
    }

    if (!password || password.length < 6) {
      sounds.vibrate(50);
      setError("Enter your password (min 6 characters). New here? This sets your password.");
      return;
    }

    setIsSubmitting(true);

    try {
      const res = await api.login(val.cleanEmail, role, password);
      if (!res.success) {
        setError(res.error || "Authentication failed");
        sounds.vibrate(80);
        setIsSubmitting(false);
        return;
      }

      sounds.playTap();
      // Route based on role & onboarding state
      const stats = await api.getMyStats();
      const onboarded = !!stats && !stats.not_onboarded;

      if (role === "boy") {
        router.push(onboarded ? "/dashboard" : "/onboarding/boy");
      } else {
        router.push(onboarded ? "/arena" : "/onboarding/girl");
      }
    } catch (err: any) {
      setError(err.message || "An error occurred");
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-between">
      <Header />
      <Marquee text="★ LOGIN TO RMKEC FACEMASH ★ ONE ACCOUNT PER STUDENT ★ PERMANENT ROLES ★ STRICTLY @RMKEC.AC.IN ★" />

      <main className="flex-1 flex flex-col items-center justify-center px-4 py-8 max-w-md mx-auto w-full">
        {/* Card Box */}
        <div className="w-full bg-cream border-4 border-ink p-6 sm:p-8 retro-shadow-lg relative">
          <div className="absolute -top-3.5 right-6">
            <Sticker variant={role === "boy" ? "red" : "lime"} size="sm">
              ROLE IS PERMANENT
            </Sticker>
          </div>

          <div className="text-center mb-6">
            <div className="inline-flex p-3 bg-red text-cream border-2 border-ink mb-3 retro-shadow-sm rotate-[-2deg]">
              <Flame className="h-6 w-6" />
            </div>
            <h1 className="font-display text-2xl sm:text-3xl text-ink uppercase tracking-wide">
              {role === "boy" ? "Candidate Portal" : "Judge Sanctuary"}
            </h1>
            <p className="font-body text-xs sm:text-sm text-ink-muted mt-1">
              {role === "boy"
                ? "Sign in to enter the duels, track your HEAT score & climb rankings."
                : "Sign in to anonymously judge boys, unlock streaks & boss duels."}
            </p>
          </div>

          {/* Role Selector Tabs (Only active before permanent registration) */}
          <div className="grid grid-cols-2 gap-2 mb-6 p-1 bg-cream-dark border-2 border-ink">
            <button
              type="button"
              onClick={() => {
                setRole("girl");
                setError(null);
                sounds.playTap();
              }}
              className={`py-2 text-xs sm:text-sm font-display uppercase border-2 transition-all ${
                role === "girl"
                  ? "bg-lime text-ink border-ink retro-shadow-sm -translate-y-0.5"
                  : "border-transparent text-ink-muted hover:text-ink"
              }`}
            >
              👩 I&apos;m a Girl (Judge)
            </button>
            <button
              type="button"
              onClick={() => {
                setRole("boy");
                setError(null);
                sounds.playTap();
              }}
              className={`py-2 text-xs sm:text-sm font-display uppercase border-2 transition-all ${
                role === "boy"
                  ? "bg-red text-cream border-ink retro-shadow-sm -translate-y-0.5"
                  : "border-transparent text-ink-muted hover:text-ink"
              }`}
            >
              👦 I&apos;m a Boy (Candidate)
            </button>
          </div>

          {/* Error Banner */}
          {error && (
            <div className="mb-4 p-3 bg-red/10 border-2 border-red text-red text-xs sm:text-sm font-bold flex items-start gap-2 retro-shadow-sm">
              <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center my-4">
            <div className="flex-1 border-t-2 border-ink"></div>
            <span className="px-3 font-mono text-xs uppercase text-ink-muted">ONE ACCOUNT, ONE ROLE</span>
            <div className="flex-1 border-t-2 border-ink"></div>
          </div>

          {/* Form: college email + password only */}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="email" className="block text-xs font-mono font-bold uppercase text-ink mb-1">
                RMKEC Email Address
              </label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setError(null);
                }}
                placeholder="rollno.dept@rmkec.ac.in"
                className="w-full px-3 py-2.5 bg-cream-light border-2 border-ink font-mono text-sm text-ink placeholder:text-ink-muted/50 focus:bg-cream retro-shadow-sm"
                required
              />
              <p className="mt-1 text-[11px] font-mono text-ink-muted">
                Must end with <strong className="text-red">@rmkec.ac.in</strong>. No alias (+) tags.
              </p>
            </div>

            <div>
              <label htmlFor="password" className="block text-xs font-mono font-bold uppercase text-ink mb-1">
                Password
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError(null);
                  }}
                  placeholder="Your campus password"
                  minLength={6}
                  className="w-full px-3 py-2.5 pr-16 bg-cream-light border-2 border-ink font-mono text-sm text-ink placeholder:text-ink-muted/50 focus:bg-cream retro-shadow-sm"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-1 top-1/2 -translate-y-1/2 px-2 py-1 font-mono text-[11px] font-bold text-ink-muted hover:text-ink"
                >
                  {showPassword ? "HIDE" : "SHOW"}
                </button>
              </div>
              <p className="mt-1 text-[11px] font-mono text-ink-muted">
                Min 6 characters. New here? This sets your password.
              </p>
            </div>

            <div className="p-3 bg-cream-dark border-2 border-ink text-ink-muted text-xs font-mono space-y-1">
              <div className="flex items-center gap-1.5 text-ink font-bold">
                <Lock className="h-3.5 w-3.5 text-red" />
                <span>Strict Anti-Abuse Rules:</span>
              </div>
              <p>• Only 1 account per college mail across both roles.</p>
              <p>• Role selection is permanent and cannot be modified.</p>
              <p>• Girls&apos; identity is 100% hidden from candidates.</p>
            </div>

            <RetroButton
              type="submit"
              variant={role === "boy" ? "red" : "lime"}
              size="lg"
              className="w-full"
              disabled={isSubmitting}
            >
              {isSubmitting ? "VERIFYING DOMAIN..." : "CONTINUE TO ONBOARDING →"}
            </RetroButton>
          </form>
        </div>
      </main>
    </div>
  );
}

export default function AuthPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-cream flex items-center justify-center font-display">LOADING...</div>}>
      <AuthContent />
    </Suspense>
  );
}
