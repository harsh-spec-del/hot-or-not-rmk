"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { Header } from "@/components/Header";
import { Marquee } from "@/components/Marquee";
import { Sticker } from "@/components/Sticker";
import { RetroButton } from "@/components/RetroButton";
import api from "@/lib/api";
import { sounds } from "@/lib/sound";
import {
  Flame,
  Trophy,
  Eye,
  EyeOff,
  Share2,
  TrendingUp,
  ShieldCheck,
  Camera,
  Download,
} from "lucide-react";

export default function BoyDashboardPage() {
  const [stats, setStats] = useState<any>(null);
  const [paused, setPaused] = useState(false);
  const [generatingCard, setGeneratingCard] = useState(false);
  const [cardDataUrl, setCardDataUrl] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        // Require explicit login; no silent auto-login
        const session = await api.getSession();
        if (cancelled) return;
        if (!session) {
          setStats({ login_required: true } as any);
          return;
        }

        const myStats = await api.getMyStats();
        if (cancelled) return;

        if (myStats && !myStats.not_onboarded && myStats.role === "boy") {
          setStats(myStats);
          setPaused(!!myStats.paused);
        } else {
          setStats({ not_onboarded: true } as any);
        }
      } catch (e: any) {
        if (cancelled) return;
        console.error("[dashboard]", e);
        setStats({
          load_error: e?.message || "Could not reach the campus. Check your connection.",
        } as any);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const handleTogglePause = async () => {
    sounds.playTap();
    const nextState = await api.togglePause();
    setPaused(nextState);
  };

  // Generate Shareable Retro Canvas Rank Card for Instagram/WhatsApp
  const generateShareCard = () => {
    sounds.playTap();
    setGeneratingCard(true);

    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1920; // 9:16 Story format
    const ctx = canvas.getContext("2d");

    if (!ctx) {
      setGeneratingCard(false);
      return;
    }

    // Background: Kolam Chalk Cream
    ctx.fillStyle = "#F4EFE6";
    ctx.fillRect(0, 0, 1080, 1920);

    // Halftone dots pattern
    ctx.fillStyle = "#14110F";
    for (let x = 0; x < 1080; x += 36) {
      for (let y = 0; y < 1920; y += 36) {
        ctx.beginPath();
        ctx.arc(x, y, 2.5, 0, Math.PI * 2);
        ctx.globalAlpha = 0.08;
        ctx.fill();
        ctx.globalAlpha = 1.0;
      }
    }

    // Outer Thick Borders
    ctx.lineWidth = 24;
    ctx.strokeStyle = "#14110F";
    ctx.strokeRect(36, 36, 1008, 1848);

    // Top Brand Tag
    ctx.fillStyle = "#E4262B";
    ctx.fillRect(100, 120, 880, 140);
    ctx.strokeRect(100, 120, 880, 140);

    ctx.fillStyle = "#F4EFE6";
    ctx.font = "bold 60px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("HOT OR NOT · RMKEC", 540, 215);

    // Candidate Photo (centered)
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onerror = () => {
      setGeneratingCard(false);
    };
    img.onload = () => {
      // Photo border & shadow
      ctx.fillStyle = "#14110F";
      ctx.fillRect(250, 390, 600, 750);

      ctx.lineWidth = 12;
      ctx.strokeStyle = "#14110F";
      ctx.drawImage(img, 240, 380, 600, 750);
      ctx.strokeRect(240, 380, 600, 750);

      // Stage Name
      ctx.fillStyle = "#14110F";
      ctx.font = "900 70px sans-serif";
      ctx.fillText(stats.stage_name, 540, 1240);

      // Class Tag
      ctx.fillStyle = "#5A544F";
      ctx.font = "bold 40px monospace";
      ctx.fillText(
        `${stats.dept} · YEAR ${stats.year} · SEC ${stats.section}`,
        540,
        1310
      );

      // HEAT Score Badge
      ctx.fillStyle = "#C8F169";
      ctx.fillRect(160, 1380, 760, 200);
      ctx.strokeRect(160, 1380, 760, 200);

      ctx.fillStyle = "#E4262B";
      ctx.font = "900 110px sans-serif";
      ctx.fillText(`HEAT: ${stats.heat}`, 540, 1520);

      // Standing
      ctx.fillStyle = "#14110F";
      ctx.font = "bold 45px sans-serif";
      const standingText = stats.rank_exact
        ? `CAMPUS RANK #${stats.rank_exact}`
        : stats.tier_display || "ROOKIE";
      ctx.fillText(`★ ${standingText} ★`, 540, 1660);

      // Footer callout
      ctx.font = "bold 32px monospace";
      ctx.fillStyle = "#5A544F";
      ctx.fillText("Rate RMKEC boys at hot.rmkec.ac.in", 540, 1780);

      const url = canvas.toDataURL("image/png");
      setCardDataUrl(url);
      setGeneratingCard(false);
    };

    img.src = stats?.photo_path || "/avatars/avatar1.svg";
  };

  if (!stats) {
    return (
      <div className="min-h-screen bg-cream flex items-center justify-center font-display text-xl">
        LOADING STATS...
      </div>
    );
  }

  if ((stats as any).login_required || (stats as any).not_onboarded) {
    return (
      <div className="min-h-screen flex flex-col justify-between">
        <Header />
        <Marquee text="★ CANDIDATE SANCTUARY ★ SIGN IN TO SEE YOUR HEAT ★" />
        <main className="flex-1 flex flex-col items-center justify-center px-4 py-16 gap-4 text-center">
          <Sticker variant="red" rotate="slight">
            {(stats as any).login_required ? "SIGNED OUT" : "NOT ONBOARD YET"}
          </Sticker>
          <p className="font-body text-sm text-ink-muted max-w-xs">
            {(stats as any).login_required
              ? "Your session ended (or this is a fresh tab). Sign back in to see your photo and HEAT."
              : "Finish boy onboarding to unlock your stats."}
          </p>
          <Link
            href={(stats as any).login_required ? "/auth?role=boy" : "/onboarding/boy"}
            className="px-4 py-2.5 bg-red text-cream border-2 border-ink font-display text-sm retro-shadow-sm"
          >
            {(stats as any).login_required ? "SIGN IN →" : "FINISH ONBOARDING →"}
          </Link>
        </main>
      </div>
    );
  }

  if ((stats as any).load_error) {
    return (
      <div className="min-h-screen flex flex-col justify-between">
        <Header />
        <Marquee text="★ CANDIDATE SANCTUARY ★ CONNECTION PROBLEM ★" />
        <main className="flex-1 flex flex-col items-center justify-center px-4 py-16 gap-4 text-center">
          <Sticker variant="red" rotate="slight">
            NO SIGNAL
          </Sticker>
          <p className="font-body text-sm text-ink-muted max-w-xs">
            {(stats as any).load_error}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-4 py-2.5 bg-red text-cream border-2 border-ink font-display text-sm retro-shadow-sm"
          >
            TRY AGAIN →
          </button>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col justify-between">
      <Header role="boy" aliasOrName={stats.stage_name} />
      <Marquee text="★ CANDIDATE SANCTUARY ★ YOUR SCORES & HEAT METRICS ★ PAUSE OR REPLACE PHOTO ANYTIME ★ BOYS NEVER SEE WHO VOTED ★" />

      <main className="flex-1 px-4 py-8 max-w-4xl mx-auto w-full">
        {/* Top Rank Movement Banner */}
        <div className="mb-6 p-4 bg-lime border-3 border-ink retro-shadow flex items-center justify-between">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-6 w-6 text-ink" />
            <span className="font-display text-base sm:text-lg text-ink">
              {stats.climb_heat_today
                ? `🔥 YOU CLIMBED ${stats.climb_heat_today} HEAT SPOTS IN THE LAST 24 HOURS!`
                : "🔥 HEAT MOVES WITH EVERY JUDGE WHO PICKS YOU"}
            </span>
          </div>
          <Sticker variant="red" size="sm">
            TRENDING
          </Sticker>
        </div>

        {/* Profile Card & Stats Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
          {/* Candidate Card */}
          <div className="bg-cream border-4 border-ink p-6 retro-shadow-lg flex flex-col items-center text-center relative">
            <div className="absolute -top-3.5 right-4">
              <Sticker variant="red" size="sm">
                CANDIDATE
              </Sticker>
            </div>

            <div className="relative w-44 aspect-[4/5] border-3 border-ink overflow-hidden bg-cream-dark retro-shadow mb-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={stats.photo_path || "/avatars/avatar1.svg"}
                alt={stats.stage_name || "Candidate photo"}
                onError={(e) => {
                  const t = e.currentTarget;
                  if (!t.src.endsWith("/avatars/avatar1.svg")) t.src = "/avatars/avatar1.svg";
                }}
                className="w-full h-full object-cover"
              />
              {paused && (
                <div className="absolute inset-0 bg-ink/70 flex flex-col items-center justify-center text-cream font-display text-sm">
                  <EyeOff className="h-6 w-6 mb-1 text-red" />
                  <span>HIDDEN</span>
                </div>
              )}
            </div>

            <h2 className="font-display text-2xl text-ink">
              {stats.stage_name}
            </h2>
            <p className="font-mono text-xs text-ink-muted mt-0.5">
              {stats.dept} · Year {stats.year} · Section {stats.section}
            </p>

            {/* Pause / Resume Button */}
            <div className="mt-4 w-full">
              <RetroButton
                variant={paused ? "lime" : "cream"}
                size="sm"
                className="w-full"
                onClick={handleTogglePause}
              >
                {paused ? "RESUME PROFILE IN DUELS" : "PAUSE / HIDE FROM DUELS"}
              </RetroButton>
              <p className="text-[10px] font-mono text-ink-muted mt-1">
                {paused
                  ? "Your profile is hidden from duels and the leaderboard."
                  : "Pause anytime to temporarily hide your face."}
              </p>
            </div>
          </div>

          {/* Core Metrics */}
          <div className="md:col-span-2 grid grid-cols-2 gap-4">
            {/* HEAT Score */}
            <div className="bg-cream border-3 border-ink p-5 retro-shadow flex flex-col justify-between">
              <span className="font-mono text-xs uppercase text-ink-muted font-bold">
                HEAT SCORE
              </span>
              <div className="font-display text-4xl sm:text-5xl text-red my-2">
                {stats.heat}
              </div>
              <span className="font-mono text-[11px] text-green-dark font-bold">
                Started at 500 (Base 1200 Elo)
              </span>
            </div>

            {/* Campus Standing (Kindness Rule: Top 50 or Percentile) */}
            <div className="bg-cream border-3 border-ink p-5 retro-shadow flex flex-col justify-between">
              <span className="font-mono text-xs uppercase text-ink-muted font-bold">
                CAMPUS RANK
              </span>
              <div className="font-display text-3xl sm:text-4xl text-ink my-2">
                {stats.rank_exact ? `#${stats.rank_exact}` : stats.tier_display || "UNRANKED"}
              </div>
              <span className="font-mono text-[11px] text-ink-muted">
                {stats.rank_exact ? "Top 50 Campus Leaderboard" : stats.tier_display ? "Kindness Tier" : "Unranked - no duels yet"}
              </span>
            </div>

            {/* Picked Today */}
            <div className="bg-cream border-3 border-ink p-5 retro-shadow flex flex-col justify-between">
              <span className="font-mono text-xs uppercase text-ink-muted font-bold">
                PICKED TODAY
              </span>
              <div className="font-display text-3xl sm:text-4xl text-ink my-2">
                {stats.picked_today} <span className="text-sm font-mono text-ink-muted">TIMES</span>
              </div>
              <span className="font-mono text-[11px] text-ink-muted">
                Judged in {stats.duels} duels total
              </span>
            </div>

            {/* Win Rate */}
            <div className="bg-cream border-3 border-ink p-5 retro-shadow flex flex-col justify-between">
              <span className="font-mono text-xs uppercase text-ink-muted font-bold">
                WIN RATE
              </span>
              <div className="font-display text-3xl sm:text-4xl text-green-dark my-2">
                {stats.win_rate}%
              </div>
              <span className="font-mono text-[11px] text-ink-muted">
                {stats.wins} wins / {stats.duels} matches
              </span>
            </div>
          </div>
        </div>

        {/* Shareable Card Generator Modal / Prompt */}
        <div className="p-6 bg-cream border-4 border-ink retro-shadow-lg flex flex-col sm:flex-row items-center justify-between gap-4">
          <div>
            <h3 className="font-display text-xl text-ink">
              SHARE YOUR HEAT ON INSTAGRAM / WHATSAPP
            </h3>
            <p className="font-body text-xs text-ink-muted mt-1">
              Generate a retro 9:16 campus poster card of your stats with zero AI slop.
            </p>
          </div>
          <RetroButton
            variant="lime"
            size="md"
            onClick={generateShareCard}
            disabled={generatingCard}
          >
            <Share2 className="h-4 w-4 mr-2" />
            {generatingCard ? "GENERATING CARD..." : "CREATE SHARE CARD"}
          </RetroButton>
        </div>

        {/* Render Generated Card Preview */}
        {cardDataUrl && (
          <div className="fixed inset-0 z-50 bg-ink/80 flex items-center justify-center p-4">
            <div className="bg-cream border-4 border-ink p-6 max-w-sm w-full text-center retro-shadow-xl">
              <h4 className="font-display text-lg text-ink mb-3">
                YOUR STORY CARD IS READY!
              </h4>
              <div className="border-2 border-ink mb-4 max-h-96 overflow-y-auto">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={cardDataUrl} alt="Share Card" className="w-full" />
              </div>
              <div className="flex gap-2">
                <a
                  href={cardDataUrl}
                  download="rmkec-hot-card.png"
                  className="flex-1 inline-flex items-center justify-center py-2.5 bg-red text-cream font-bold text-xs border-2 border-ink retro-shadow-sm hover:bg-red-light"
                >
                  <Download className="h-4 w-4 mr-1.5" />
                  DOWNLOAD IMAGE
                </a>
                <RetroButton
                  variant="cream"
                  size="sm"
                  onClick={() => setCardDataUrl(null)}
                >
                  CLOSE
                </RetroButton>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
