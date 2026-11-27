"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Header } from "@/components/Header";
import { Marquee } from "@/components/Marquee";
import { Sticker } from "@/components/Sticker";
import { RetroButton } from "@/components/RetroButton";
import { generateGirlAlias, filterProfanity, DEPARTMENTS, YEARS, SECTIONS } from "@/lib/auth-service";
import api from "@/lib/api";
import { sounds } from "@/lib/sound";
import { Dices, ShieldCheck, EyeOff, Sparkles, AlertCircle } from "lucide-react";

export default function GirlOnboardingPage() {
  const router = useRouter();

  const [alias, setAlias] = useState(generateGirlAlias());
  const [year, setYear] = useState<number>(2);
  const [dept, setDept] = useState<string>("CSE");
  const [section, setSection] = useState<string>("A");

  // Arena Filters
  const [arenaYear, setArenaYear] = useState<string>("ALL");
  const [arenaDept, setArenaDept] = useState<string>("ALL");
  const [arenaSection, setArenaSection] = useState<string>("ALL");

  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleRollDice = () => {
    sounds.playTap();
    setAlias(generateGirlAlias());
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    sounds.playTap();
    setError(null);

    if (alias.trim().length < 3 || alias.trim().length > 30) {
      setError("Alias must be between 3 and 30 characters.");
      return;
    }

    const check = filterProfanity(alias);
    if (!check.clean) {
      sounds.vibrate(60);
      setError(check.error || "Inappropriate alias.");
      return;
    }

    setIsSubmitting(true);

    try {
      const aYear = arenaYear === "ALL" ? null : parseInt(arenaYear, 10);
      const aDept = arenaDept === "ALL" ? null : arenaDept;
      const aSec = arenaSection === "ALL" ? null : arenaSection;

      // A real, signed-in account is required: the RPC writes the voter row
      // against auth.uid(), and no sample identities exist any more.
      const session = await api.getSession();
      if (!session) {
        sounds.vibrate(60);
        setError("Sign in with your RMKEC account first - your alias is bound to it privately.");
        setIsSubmitting(false);
        router.push("/auth?role=girl");
        return;
      }
      if (session.role !== "girl") {
        sounds.vibrate(60);
        setError("Permanent role violation: this account is registered as a boy.");
        setIsSubmitting(false);
        return;
      }

      const res = await api.onboardGirl(alias.trim(), year, dept, section, aYear, aDept, aSec);
      if (!res.success) {
        sounds.vibrate(80);
        setError(res.error || "Failed to onboard.");
        setIsSubmitting(false);
        return;
      }

      sounds.playGoldenDuel();
      router.push("/arena");
    } catch (err: any) {
      setError(err.message || "Failed to save profile");
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-between">
      <Header role="girl" />
      <Marquee text="★ WELCOME TO THE JUDGE SANCTUARY ★ 100% ANONYMOUS ALIAS ★ BOYS NEVER SEE WHO VOTED ★ CUSTOMIZE YOUR ARENA SCOPE ★" />

      <main className="flex-1 flex flex-col items-center justify-center px-4 py-8 max-w-xl mx-auto w-full">
        <div className="w-full bg-cream border-4 border-ink p-6 sm:p-8 retro-shadow-lg relative">
          <div className="absolute -top-3.5 right-6">
            <Sticker variant="lime" size="sm" rotate="right">
              CONFIDENTIAL
            </Sticker>
          </div>

          <div className="text-center mb-6">
            <div className="inline-flex p-3 bg-lime text-ink border-2 border-ink mb-2 retro-shadow-sm rotate-[2deg]">
              <EyeOff className="h-6 w-6" />
            </div>
            <h1 className="font-display text-2xl sm:text-3xl text-ink uppercase tracking-wide">
              Judge Onboarding
            </h1>
            <p className="font-body text-xs sm:text-sm text-ink-muted mt-1 max-w-sm mx-auto">
              Your identity is 100% encrypted and hidden. Only your goofy alias is visible, and only to you!
            </p>
          </div>

          {error && (
            <div className="mb-4 p-3 bg-red/10 border-2 border-red text-red text-xs sm:text-sm font-bold flex items-start gap-2 retro-shadow-sm">
              <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-6">
            {/* 1. Goofy Alias & Roll Dice Button */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-mono font-bold uppercase text-ink">
                  1. Your Anonymous Goofy Alias
                </label>
                <button
                  type="button"
                  onClick={handleRollDice}
                  className="flex items-center gap-1 text-xs font-display text-red hover:underline"
                >
                  <Dices className="h-3.5 w-3.5" />
                  <span>ROLL THE DICE 🎲</span>
                </button>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={alias}
                  onChange={(e) => {
                    setAlias(e.target.value);
                    setError(null);
                  }}
                  className="flex-1 px-3 py-2.5 bg-cream-light border-2 border-ink font-display text-base text-ink focus:bg-cream retro-shadow-sm"
                  maxLength={30}
                  required
                />
                <RetroButton
                  type="button"
                  onClick={handleRollDice}
                  variant="lime"
                  size="sm"
                  title="Generate new goofy name"
                >
                  ROLL
                </RetroButton>
              </div>
              <p className="mt-1 text-[11px] font-mono text-ink-muted">
                Editable, 3-20 chars. Kept 100% private to you.
              </p>
            </div>

            {/* 2. Her Own Details (Dropdowns only, no free text) */}
            <div className="p-4 bg-cream-dark border-2 border-ink space-y-3">
              <span className="block text-xs font-mono font-bold uppercase text-ink">
                2. Your Own Class Details (Private)
              </span>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] font-mono text-ink-muted uppercase">Year</label>
                  <select
                    value={year}
                    onChange={(e) => setYear(parseInt(e.target.value, 10))}
                    className="w-full px-2 py-2 bg-cream border-2 border-ink font-mono text-xs font-bold text-ink"
                  >
                    {YEARS.map((y) => (
                      <option key={y} value={y}>Year {y}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-mono text-ink-muted uppercase">Department</label>
                  <select
                    value={dept}
                    onChange={(e) => setDept(e.target.value)}
                    className="w-full px-2 py-2 bg-cream border-2 border-ink font-mono text-xs font-bold text-ink"
                  >
                    {DEPARTMENTS.map((d) => (
                      <option key={d.code} value={d.code}>{d.code}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-mono text-ink-muted uppercase">Section</label>
                  <select
                    value={section}
                    onChange={(e) => setSection(e.target.value)}
                    className="w-full px-2 py-2 bg-cream border-2 border-ink font-mono text-xs font-bold text-ink"
                  >
                    {SECTIONS.map((s) => (
                      <option key={s} value={s}>Sec {s}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* 3. Initial Arena Scope */}
            <div className="p-4 bg-cream border-2 border-ink space-y-3">
              <div className="flex items-center justify-between">
                <span className="block text-xs font-mono font-bold uppercase text-ink">
                  3. Arena Scope (Which boys do you want to judge?)
                </span>
                <span className="text-[10px] font-mono text-green-dark font-bold">Change anytime!</span>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] font-mono text-ink-muted uppercase">Boy Year</label>
                  <select
                    value={arenaYear}
                    onChange={(e) => setArenaYear(e.target.value)}
                    className="w-full px-2 py-2 bg-cream-light border-2 border-ink font-mono text-xs font-bold text-ink"
                  >
                    <option value="ALL">ALL YEARS</option>
                    {YEARS.map((y) => (
                      <option key={y} value={y}>Year {y}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-mono text-ink-muted uppercase">Boy Dept</label>
                  <select
                    value={arenaDept}
                    onChange={(e) => setArenaDept(e.target.value)}
                    className="w-full px-2 py-2 bg-cream-light border-2 border-ink font-mono text-xs font-bold text-ink"
                  >
                    <option value="ALL">ALL DEPTS</option>
                    {DEPARTMENTS.map((d) => (
                      <option key={d.code} value={d.code}>{d.code}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-mono text-ink-muted uppercase">Boy Section</label>
                  <select
                    value={arenaSection}
                    onChange={(e) => setArenaSection(e.target.value)}
                    className="w-full px-2 py-2 bg-cream-light border-2 border-ink font-mono text-xs font-bold text-ink"
                  >
                    <option value="ALL">ALL SECTIONS</option>
                    {SECTIONS.map((s) => (
                      <option key={s} value={s}>Sec {s}</option>
                    ))}
                  </select>
                </div>
              </div>
              <p className="text-[11px] font-mono text-ink-muted">
                Tip: E.g. <strong className="text-ink">CSE + ALL + Y2</strong> means all 2nd-year CSE boys.
              </p>
            </div>

            <RetroButton
              type="submit"
              variant="lime"
              size="lg"
              className="w-full"
              disabled={isSubmitting}
            >
              {isSubmitting ? "ENTERING ARENA..." : "CONFIRM ALIAS & START JUDGING →"}
            </RetroButton>
          </form>
        </div>
      </main>
    </div>
  );
}
