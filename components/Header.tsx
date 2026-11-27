"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { Sticker } from "./Sticker";
import { sounds } from "@/lib/sound";
import { getFirebaseAnalytics } from "@/lib/firebase";
import { Volume2, VolumeX, Flame, Crown, Swords, User, ShieldAlert } from "lucide-react";

interface HeaderProps {
  role?: "boy" | "girl" | "admin" | null;
  aliasOrName?: string;
  energyLeft?: number;
  streak?: number;
}

export function Header({ role, aliasOrName, energyLeft, streak }: HeaderProps) {
  const [soundOn, setSoundOn] = useState(false);

  useEffect(() => {
    setSoundOn(sounds.isEnabled());
    // Firebase is analytics-only here (Supabase is the backend). Fire-and-forget:
    // the call no-ops during prerender, imports the SDK lazily, and can never
    // throw, so a blocked tracker cannot break the app.
    getFirebaseAnalytics();
  }, []);

  const handleSoundToggle = () => {
    const nextState = sounds.toggle();
    setSoundOn(nextState);
  };

  return (
    <header className="sticky top-0 z-40 w-full border-b-4 border-ink bg-cream retro-shadow-sm">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-3 py-2.5 sm:px-6">
        {/* Brand */}
        <Link href="/" className="group flex items-center gap-2 select-none">
          <div className="flex h-10 w-10 items-center justify-center border-2 border-ink bg-red text-cream retro-shadow-sm group-hover:rotate-6 transition-transform">
            <Flame className="h-6 w-6 animate-pulse" />
          </div>
          <div className="flex flex-col">
            <span className="font-display text-lg sm:text-2xl leading-none text-red tracking-wide drop-shadow-[1px_1px_0px_#14110F]">
              HOT OR NOT
            </span>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="font-mono text-[10px] sm:text-xs font-black tracking-widest text-ink bg-lime px-1 border border-ink">
                RMKEC
              </span>
              <span className="font-sticker text-[11px] text-green-dark hidden sm:inline">
                Facemash '26
              </span>
            </div>
          </div>
        </Link>

        {/* Center / Navigation Links */}
        <nav className="flex items-center gap-1 sm:gap-3">
          <Link
            href="/leaderboard"
            title="Tap to see live campus rankings"
            aria-label="Tap to see live campus rankings: The Hotests Top 50"
            className="group relative flex items-center gap-1.5 border-2 border-ink bg-lime hover:bg-lime-light px-2.5 py-1.5 text-xs sm:text-sm font-bold text-ink retro-shadow-sm active:translate-x-0.5 active:translate-y-0.5"
          >
            <span className="relative flex h-4 w-4 items-center justify-center">
              <Crown className="h-4 w-4 text-ink transition-transform group-hover:-rotate-12 group-hover:scale-110" />
              <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red opacity-75" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full border border-ink bg-red" />
              </span>
            </span>
            <span className="font-display">HOTTESTS LIVE</span>
            <span className="hidden sm:inline bg-ink text-lime text-[10px] font-mono px-1 py-0.5">TOP 50 →</span>
            <span className="sm:hidden bg-ink text-lime text-[10px] font-mono px-1 py-0.5">LIVE →</span>
          </Link>

          {role === "girl" && (
            <Link
              href="/arena"
              className="flex items-center gap-1.5 border-2 border-ink bg-red text-cream hover:bg-red-light px-2.5 py-1.5 text-xs sm:text-sm font-bold retro-shadow-sm"
            >
              <Swords className="h-4 w-4" />
              <span className="font-display">ARENA</span>
              {typeof energyLeft === "number" && (
                <span className="ml-1 bg-lime text-ink text-[11px] font-mono px-1 border border-ink">
                  {energyLeft}/50
                </span>
              )}
            </Link>
          )}

          {role === "boy" && (
            <Link
              href="/dashboard"
              className="flex items-center gap-1.5 border-2 border-ink bg-green text-cream hover:bg-green-light px-2.5 py-1.5 text-xs sm:text-sm font-bold retro-shadow-sm"
            >
              <User className="h-4 w-4" />
              <span className="font-display">MY STATS</span>
            </Link>
          )}

          {role === "admin" && (
            <Link
              href="/admin"
              className="flex items-center gap-1.5 border-2 border-ink bg-lime text-ink px-2.5 py-1.5 text-xs sm:text-sm font-bold retro-shadow-sm"
            >
              <ShieldAlert className="h-4 w-4" />
              <span className="font-display">ADMIN</span>
            </Link>
          )}
        </nav>

        {/* Right side: Sound Toggle + User Badge */}
        <div className="flex items-center gap-2">
          {streak !== undefined && streak > 0 && (
            <div className="hidden sm:flex items-center gap-1 bg-cream-dark px-2 py-1 border-2 border-ink font-mono text-xs font-bold text-red">
              <Flame className="h-3.5 w-3.5 fill-red" />
              <span>{streak}D</span>
            </div>
          )}

          {/* Sound Toggle */}
          <button
            onClick={handleSoundToggle}
            className="flex h-9 w-9 items-center justify-center border-2 border-ink bg-cream hover:bg-cream-dark text-ink retro-shadow-sm active:translate-x-0.5 active:translate-y-0.5"
            title={soundOn ? "Mute audio blips" : "Turn on arcade sound effects"}
            aria-label="Toggle sound"
          >
            {soundOn ? (
              <Volume2 className="h-4 w-4 text-green-dark" />
            ) : (
              <VolumeX className="h-4 w-4 text-ink-muted" />
            )}
          </button>

          {aliasOrName && (
            <div className="hidden md:inline-block">
              <Sticker variant="cream" size="sm">
                {aliasOrName}
              </Sticker>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
