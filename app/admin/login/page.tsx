"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Header } from "@/components/Header";
import { Marquee } from "@/components/Marquee";
import { Sticker } from "@/components/Sticker";
import { RetroButton } from "@/components/RetroButton";
import api from "@/lib/api";
import { sounds } from "@/lib/sound";
import { ShieldAlert, AlertCircle, Lock } from "lucide-react";

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [lockSeconds, setLockSeconds] = useState(0);

  // NOTE: this page never auto-skips to the dashboard. Credentials must be
  // re-entered every time so an already-open browser tab is not a free pass.
  useEffect(() => {
    setLockSeconds(api.getAdminLockSeconds());
  }, []);

  // Lockout countdown. This is a human speed bump held in localStorage; the
  // real gate is that only the vault address can mint a session for which
  // is_admin() is true, re-checked on every admin RPC.
  useEffect(() => {
    if (lockSeconds <= 0) return;
    const t = setInterval(() => {
      const s = api.getAdminLockSeconds();
      setLockSeconds(s);
      if (s <= 0) clearInterval(t);
    }, 1000);
    return () => clearInterval(t);
  }, [lockSeconds]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    sounds.playTap();
    setIsSubmitting(true);

    const res = await api.adminLogin(email, password).catch((e: any) => ({
      success: false as const,
      error: e?.message || "Could not reach the server. Try again.",
    }));
    if (!res.success) {
      sounds.vibrate(80);
      setError(res.error || "Invalid admin credentials.");
      setLockSeconds(api.getAdminLockSeconds());
      setPassword("");
      setIsSubmitting(false);
      return;
    }

    setIsSubmitting(false);
    router.push("/admin");
  };

  return (
    <div className="min-h-screen flex flex-col justify-between">
      <Header />
      <Marquee text="★ RESTRICTED ZONE ★ AUTHORIZED SUPERUSER ONLY ★ EVERY ATTEMPT IS LOGGED ★" />

      <main className="flex-1 flex flex-col items-center justify-center px-4 py-8 max-w-md mx-auto w-full">
        <div className="w-full bg-cream border-4 border-ink p-6 sm:p-8 retro-shadow-lg relative">
          <div className="absolute -top-3.5 right-6">
            <Sticker variant="red" size="sm">
              SUPERUSER ONLY
            </Sticker>
          </div>

          <div className="text-center mb-6">
            <div className="inline-flex p-3 bg-ink text-lime border-2 border-ink mb-3 retro-shadow-sm">
              <ShieldAlert className="h-6 w-6" />
            </div>
            <h1 className="font-display text-2xl sm:text-3xl text-ink uppercase tracking-wide">
              Admin Vault
            </h1>
            <p className="font-body text-xs sm:text-sm text-ink-muted mt-1">
              One email. One password. Every attempt is logged.
            </p>
          </div>

          {error && (
            <div className="mb-4 p-3 bg-red/10 border-2 border-red text-red text-xs sm:text-sm font-bold flex items-start gap-2 retro-shadow-sm">
              <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {lockSeconds > 0 ? (
            <div className="p-4 bg-ink text-lime border-2 border-ink text-center retro-shadow-sm">
              <Lock className="h-6 w-6 mx-auto mb-2" />
              <p className="font-display text-lg">VAULT SEALED</p>
              <p className="font-mono text-xs mt-1">
                5 failed attempts. Retry in{" "}
                {Math.floor(lockSeconds / 60)}:
                {(lockSeconds % 60).toString().padStart(2, "0")}
              </p>
              <p className="font-mono text-[10px] mt-2 opacity-70">
                Reloading the page will not clear this.
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="admin-email" className="block text-xs font-mono font-bold uppercase text-ink mb-1">
                  Admin Email
                </label>
                <input
                  id="admin-email"
                  type="email"
                  autoComplete="off"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setError(null);
                  }}
                  placeholder="admin@rmkec.ac.in"
                  className="w-full px-3 py-2.5 bg-cream-light border-2 border-ink font-mono text-sm text-ink placeholder:text-ink-muted/50 retro-shadow-sm"
                  required
                />
              </div>

              <div>
                <label htmlFor="admin-password" className="block text-xs font-mono font-bold uppercase text-ink mb-1">
                  Vault Password
                </label>
                <div className="relative">
                  <input
                    id="admin-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="off"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setError(null);
                    }}
                    placeholder="Min 8 characters"
                    minLength={8}
                    className="w-full px-3 py-2.5 pr-16 bg-cream-light border-2 border-ink font-mono text-sm text-ink placeholder:text-ink-muted/50 retro-shadow-sm"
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
              </div>

              <RetroButton type="submit" variant="red" size="lg" className="w-full" disabled={isSubmitting}>
                {isSubmitting ? "CHECKING VAULT..." : "UNLOCK COMMAND CENTER →"}
              </RetroButton>

              <p className="font-mono text-[10px] text-ink-muted text-center leading-relaxed">
                Wrong email and wrong password give the same message.
                <br />
                5 wrong tries seal the vault for 15 minutes.
              </p>
            </form>
          )}

          <div className="mt-4 text-center">
            <Link href="/" className="font-mono text-xs underline text-ink-muted hover:text-ink">
              ← Back to campus gates
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
