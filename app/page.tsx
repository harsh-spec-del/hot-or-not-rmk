"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Header } from "@/components/Header";
import { Marquee } from "@/components/Marquee";
import { Sticker } from "@/components/Sticker";
import { RetroButton } from "@/components/RetroButton";
import { Flame, Sparkles, ShieldCheck, Scale, ArrowRight, EyeOff, Zap } from "lucide-react";

export default function LandingPage() {
  const [showDisclaimer, setShowDisclaimer] = useState(false);

  return (
    <div className="min-h-screen flex flex-col justify-between">
      <Header />
      <Marquee text="★ R.M.K.E.C FACEMASH ★ 100% PRIVATE & ANONYMOUS FOR GIRLS ★ ONLY @RMKEC.AC.IN EMAILS ★ TOP 50 HALL OF FAME ★" />

      <main className="flex-1 flex flex-col items-center justify-center px-4 py-8 max-w-5xl mx-auto w-full text-center">
        {/* Top Tagline Sticker */}
        <div className="mb-4 flex flex-wrap items-center justify-center gap-2">
          <Sticker variant="red" rotate="left" size="sm">
            COLLEGE FACEMASH 2026
          </Sticker>
          <Sticker variant="lime" rotate="right" size="sm">
            @rmkec.ac.in ONLY
          </Sticker>
          <Sticker variant="green" rotate="slight" size="sm">
            GIRLS ANONYMOUS
          </Sticker>
        </div>

        {/* Hero Title */}
        <div className="relative mb-6">
          <h1 className="font-display text-4xl sm:text-6xl md:text-7xl text-red tracking-tight leading-none drop-shadow-[3px_3px_0px_#14110F]">
            HOT OR NOT
          </h1>
          <p className="font-display text-2xl sm:text-3xl text-ink mt-1 tracking-wide">
            · R.M.K.E.C. EDITION ·
          </p>
          <p className="mt-3 text-sm sm:text-base font-body max-w-md mx-auto text-ink-muted">
            Two candidates enter. One gets tapped. The Elo engine decides campus royalty.
            Judge responsibly (or don&apos;t).
          </p>
        </div>

        {/* TWO GIANT GOOFY DOORS */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 w-full max-w-3xl my-6">
          {/* GIRL DOOR */}
          <Link
            href="/auth?role=girl"
            className="group relative flex flex-col items-center justify-between p-6 sm:p-8 bg-lime border-4 border-ink retro-shadow-lg hover:-translate-y-1 transition-transform select-none"
          >
            <div className="absolute -top-3.5 right-4">
              <Sticker variant="red" size="sm" rotate="right">
                100% ANONYMOUS
              </Sticker>
            </div>

            <div className="flex flex-col items-center">
              <div className="h-16 w-16 mb-4 flex items-center justify-center rounded-full border-3 border-ink bg-cream text-ink retro-shadow-sm group-hover:rotate-12 transition-transform">
                <Scale className="h-8 w-8 text-green-dark" />
              </div>

              <span className="font-sticker text-base text-ink-light">I AM A GIRL</span>
              <h2 className="font-display text-3xl sm:text-4xl text-ink leading-tight mt-1">
                I JUDGE
              </h2>

              <ul className="text-left text-xs sm:text-sm font-body mt-4 space-y-1.5 text-ink-light max-w-xs">
                <li className="flex items-center gap-1.5">
                  <EyeOff className="h-4 w-4 text-green-dark flex-shrink-0" />
                  <span>Zero identity leak (boys see nothing)</span>
                </li>
                <li className="flex items-center gap-1.5">
                  <Zap className="h-4 w-4 text-green-dark flex-shrink-0" />
                  <span>50 votes per round + 12h cooldown</span>
                </li>
                <li className="flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4 text-green-dark flex-shrink-0" />
                  <span>Golden Duels, Boss Battles & Streaks</span>
                </li>
              </ul>
            </div>

            <div className="w-full mt-6">
              <div className="w-full py-3 bg-ink text-cream font-display text-center text-sm sm:text-base border-2 border-ink group-hover:bg-red transition-colors flex items-center justify-center gap-2">
                <span>ENTER ARENA</span>
                <ArrowRight className="h-4 w-4" />
              </div>
            </div>
          </Link>

          {/* BOY DOOR */}
          <Link
            href="/auth?role=boy"
            className="group relative flex flex-col items-center justify-between p-6 sm:p-8 bg-red text-cream border-4 border-ink retro-shadow-lg hover:-translate-y-1 transition-transform select-none"
          >
            <div className="absolute -top-3.5 right-4">
              <Sticker variant="lime" size="sm" rotate="left">
                BRAVE SOULS ONLY
              </Sticker>
            </div>

            <div className="flex flex-col items-center">
              <div className="h-16 w-16 mb-4 flex items-center justify-center rounded-full border-3 border-ink bg-cream text-ink retro-shadow-sm group-hover:-rotate-12 transition-transform">
                <Flame className="h-8 w-8 text-red" />
              </div>

              <span className="font-sticker text-base text-cream/90">I AM A BOY</span>
              <h2 className="font-display text-3xl sm:text-4xl text-cream leading-tight mt-1">
                I GET JUDGED
              </h2>

              <ul className="text-left text-xs sm:text-sm font-body mt-4 space-y-1.5 text-cream/90 max-w-xs">
                <li className="flex items-center gap-1.5">
                  <Flame className="h-4 w-4 text-lime flex-shrink-0" />
                  <span>Upload 1 photo & get your HEAT score</span>
                </li>
                <li className="flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-lime flex-shrink-0" />
                  <span>Kindness rule: Top 50 or Percentile</span>
                </li>
                <li className="flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4 text-lime flex-shrink-0" />
                  <span>Climb to the crowned Hall of Fame</span>
                </li>
              </ul>
            </div>

            <div className="w-full mt-6">
              <div className="w-full py-3 bg-cream text-ink font-display text-center text-sm sm:text-base border-2 border-ink group-hover:bg-lime transition-colors flex items-center justify-center gap-2">
                <span>TAKE THE STAGE</span>
                <ArrowRight className="h-4 w-4" />
              </div>
            </div>
          </Link>
        </div>

        {/* Quick Links / Disclaimers */}
        <div className="mt-4 flex flex-col items-center gap-3">
          <Link
            href="/leaderboard"
            className="font-display text-sm sm:text-base text-ink underline decoration-red decoration-2 hover:text-red transition-colors"
          >
            VIEW CURRENT &ldquo;THE HOTTESTS&rdquo; LEADERBOARD →
          </Link>

          <button
            onClick={() => setShowDisclaimer(!showDisclaimer)}
            className="text-xs text-ink-muted underline font-mono hover:text-ink"
          >
            {showDisclaimer ? "Hide Campus Rules & Privacy" : "Campus Rules & Zero-Bullying Policy"}
          </button>

          {showDisclaimer && (
            <div className="p-4 bg-cream-dark border-2 border-ink max-w-lg text-left text-xs text-ink-light space-y-1.5 mt-2 retro-shadow-sm font-mono">
              <p>• Only active <strong>@rmkec.ac.in</strong> email accounts may enter.</p>
              <p>• Girls&apos; votes are 100% anonymous. Boys never see who voted.</p>
              <p>• Boys can pause or hide their profile anytime with 1 tap.</p>
              <p>• Zero bottom ranking: candidates below top 50 only see percentile tiers.</p>
              <p>• Offensive or unmoderated photos are auto-hidden upon 3 reports.</p>
            </div>
          )}
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t-2 border-ink bg-cream-dark py-4 text-center text-xs text-ink-muted font-mono">
        <p>Built for R.M.K.E.C students · Zero Budget & Free Tier Stack</p>
        <p className="mt-1">
          <Link href="/auth" className="underline hover:text-ink">Returning user? Sign in →</Link>
          <span className="mx-2">·</span>
          <Link href="/admin/login" className="underline hover:text-ink">Admin login</Link>
        </p>
      </footer>
    </div>
  );
}
