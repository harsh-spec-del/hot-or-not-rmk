"use client";

import React, { useState, useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import { Header } from "@/components/Header";
import { Marquee } from "@/components/Marquee";
import { Sticker } from "@/components/Sticker";
import { RetroButton } from "@/components/RetroButton";
import api from "@/lib/api";
import { sounds } from "@/lib/sound";
import { DEPARTMENTS, YEARS, SECTIONS } from "@/lib/auth-service";
import { Trophy, Crown, Flame, Filter, Calendar, Award, Sparkles, TrendingUp } from "lucide-react";

export default function LeaderboardPage() {
  const [period, setPeriod] = useState<"all_time" | "week" | "today">("all_time");
  const [yearFilter, setYearFilter] = useState<string>("ALL");
  const [deptFilter, setDeptFilter] = useState<string>("ALL");
  const [sectionFilter, setSectionFilter] = useState<string>("ALL");

  const [leaderboardData, setLeaderboardData] = useState<any>(null);
  const [hallOfFame, setHallOfFame] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [myRole, setMyRole] = useState<"boy" | "girl" | null>(null);

  const refreshKey = () => {
    sounds.playTap();
    setLoading(true);
    setLoadError(null);
    setReloadKey((k) => k + 1);
  };

  useEffect(() => {
    sounds.playTap();

    let cancelled = false;
    const y = yearFilter === "ALL" ? null : parseInt(yearFilter, 10);
    const d = deptFilter === "ALL" ? null : deptFilter;
    const s = sectionFilter === "ALL" ? null : sectionFilter;

    (async () => {
      try {
        const session = await api.getSession();
        const data = await api.getLeaderboard(y, d, s, period);
        const hof = await api.getHallOfFame();
        if (cancelled) return;

        setMyRole(session?.role || null);
        setLeaderboardData(data);
        setHallOfFame(hof);
        setLoadError(null);
      } catch (e: any) {
        if (cancelled) return;
        // Surface the failure instead of showing a fabricated board.
        console.error("[leaderboard]", e);
        setLoadError(e?.message || "Could not reach the campus. Check your connection and retry.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [period, yearFilter, deptFilter, sectionFilter, reloadKey]);

  return (
    <div className="min-h-screen flex flex-col justify-between">
      <Header />
      <Marquee text="★ THE HOTTESTS · RMKEC OFFICIAL LEADERBOARD ★ UPDATED LIVE ★ TOP 50 CAMPUS ROYALS ★ HALL OF FAME CROWNED WINNERS ★ ZERO AI SLOP ★" />

      <main className="flex-1 px-3 sm:px-6 py-6 max-w-5xl mx-auto w-full">
        {/* STATUS: loading or a real error - never an unexplained empty board */}
        {loading && !leaderboardData && (
          <div className="mb-6 p-4 bg-cream border-3 border-ink retro-shadow text-center">
            <span className="font-display text-sm text-ink">FETCHING RANKINGS…</span>
          </div>
        )}
        {!loading && loadError && (
          <div className="mb-6 p-4 bg-cream border-3 border-red retro-shadow text-center">
            <span className="font-display text-sm text-red">RANKINGS UNAVAILABLE</span>
            <p className="font-body text-xs text-ink-muted mt-1">{loadError}</p>
            <div className="mt-3 flex justify-center">
              <RetroButton variant="red" size="sm" onClick={() => refreshKey()}>
                RETRY
              </RetroButton>
            </div>
          </div>
        )}

        {/* Title Banner */}
        <div className="text-center mb-6">
          <div className="inline-flex items-center gap-2 px-3 py-1 bg-lime text-ink border-2 border-ink retro-shadow-sm rotate-[-1deg] mb-2">
            <Trophy className="h-4 w-4 text-red" />
            <span className="font-display text-xs tracking-wider">OFFICIAL CAMPUS RANKINGS</span>
          </div>
          <h1 className="font-display text-3xl sm:text-5xl text-red tracking-tight leading-none drop-shadow-[2px_2px_0px_#14110F]">
            THE HOTTESTS
          </h1>
          <p className="font-body text-xs sm:text-sm text-ink-muted mt-1">
            Ranked continuously by girl judges via Elo scoring. Top 50 visible below.
          </p>
          <div className="mt-3 flex justify-center">
            {myRole === "girl" ? (
              <Link
                href="/arena"
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-red text-cream border-2 border-ink font-display text-xs sm:text-sm retro-shadow-sm hover:bg-red-dark active:translate-x-0.5 active:translate-y-0.5"
              >
                ← BACK TO ARENA
              </Link>
            ) : myRole === "boy" ? (
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-green text-cream border-2 border-ink font-display text-xs sm:text-sm retro-shadow-sm hover:bg-green-dark active:translate-x-0.5 active:translate-y-0.5"
              >
                ← MY STATS
              </Link>
            ) : (
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-ink text-cream border-2 border-ink font-display text-xs sm:text-sm retro-shadow-sm active:translate-x-0.5 active:translate-y-0.5"
              >
                ← HOME
              </Link>
            )}
          </div>
        </div>

        {/* HALL OF FAME CROWNED BANNER */}
        {hallOfFame && (
          <div className="mb-8 p-4 bg-lime/20 border-4 border-ink retro-shadow-lg">
            <div className="flex items-center justify-between mb-3 border-b-2 border-ink pb-2">
              <div className="flex items-center gap-2">
                <Crown className="h-6 w-6 text-red fill-red" />
                <h2 className="font-display text-lg sm:text-xl text-ink uppercase tracking-wide">
                  HALL OF FAME · CROWNED ROYALS
                </h2>
              </div>
              <Sticker variant="red" size="sm">CROWNED</Sticker>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {/* Overall Crown */}
              {hallOfFame.overall && (
                <div className="bg-cream border-2 border-ink p-3 text-center retro-shadow-sm flex flex-col items-center">
                  <span className="text-[10px] font-mono font-black text-red bg-cream-dark px-1.5 py-0.5 border border-ink uppercase">
                    👑 OVERALL HOTTEST
                  </span>
                  <div className="relative w-16 h-20 border-2 border-ink my-2 overflow-hidden bg-cream-dark">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={hallOfFame.overall.photo_path}
                      alt={hallOfFame.overall.stage_name}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <span className="font-display text-xs text-ink truncate max-w-full">
                    {hallOfFame.overall.stage_name}
                  </span>
                  <span className="font-mono text-[10px] text-red font-bold">
                    HEAT: {hallOfFame.overall.heat}
                  </span>
                </div>
              )}

              {/* Top Year Champions */}
              {hallOfFame.years.slice(0, 3).map((champ: any) => (
                <div key={champ.user_id} className="bg-cream border-2 border-ink p-3 text-center retro-shadow-sm flex flex-col items-center">
                  <span className="text-[10px] font-mono font-black text-green-dark bg-cream-dark px-1.5 py-0.5 border border-ink uppercase">
                    YEAR {champ.year} CHAMP
                  </span>
                  <div className="relative w-16 h-20 border-2 border-ink my-2 overflow-hidden bg-cream-dark">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={champ.photo_path}
                      alt={champ.stage_name}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <span className="font-display text-xs text-ink truncate max-w-full">
                    {champ.stage_name}
                  </span>
                  <span className="font-mono text-[10px] text-red font-bold">
                    HEAT: {champ.heat}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* CANDIDATE'S OWN STANDING (KINDNESS RULE) */}
        {leaderboardData?.my_standing && (
          <div className="mb-6 p-4 bg-cream border-3 border-ink retro-shadow flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 flex items-center justify-center bg-red text-cream border-2 border-ink font-display text-lg">
                ★
              </div>
              <div>
                <span className="font-mono text-xs text-ink-muted uppercase">Your Profile Standing:</span>
                <div className="font-display text-xl text-ink">
                  {leaderboardData.my_standing.is_top50
                    ? `RANK #${leaderboardData.my_standing.rank_exact} ON CAMPUS`
                    : leaderboardData.my_standing.tier_display}
                </div>
              </div>
            </div>
            <Link href="/dashboard">
              <RetroButton variant="lime" size="sm">
                VIEW MY STATS →
              </RetroButton>
            </Link>
          </div>
        )}

        {/* PERIOD TABS */}
        <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
          <div className="flex border-2 border-ink bg-cream-dark p-1">
            <button
              onClick={() => setPeriod("all_time")}
              className={`px-3 py-1.5 text-xs font-display uppercase border transition-all ${
                period === "all_time"
                  ? "bg-red text-cream border-ink retro-shadow-sm"
                  : "border-transparent text-ink-muted hover:text-ink"
              }`}
            >
              ALL-TIME
            </button>
            <button
              onClick={() => setPeriod("week")}
              className={`px-3 py-1.5 text-xs font-display uppercase border transition-all ${
                period === "week"
                  ? "bg-red text-cream border-ink retro-shadow-sm"
                  : "border-transparent text-ink-muted hover:text-ink"
              }`}
            >
              THIS WEEK
            </button>
            <button
              onClick={() => setPeriod("today")}
              className={`px-3 py-1.5 text-xs font-display uppercase border transition-all ${
                period === "today"
                  ? "bg-red text-cream border-ink retro-shadow-sm"
                  : "border-transparent text-ink-muted hover:text-ink"
              }`}
            >
              TODAY
            </button>
          </div>

          {/* SCOPE SELECTORS */}
          <div className="flex items-center gap-2 flex-wrap font-mono text-xs">
            <select
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
              className="px-2 py-1.5 bg-cream border-2 border-ink font-bold"
            >
              <option value="ALL">All Years</option>
              {YEARS.map((y) => (
                <option key={y} value={y}>Year {y}</option>
              ))}
            </select>

            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="px-2 py-1.5 bg-cream border-2 border-ink font-bold"
            >
              <option value="ALL">All Depts</option>
              {DEPARTMENTS.map((d) => (
                <option key={d.code} value={d.code}>{d.code}</option>
              ))}
            </select>

            <select
              value={sectionFilter}
              onChange={(e) => setSectionFilter(e.target.value)}
              className="px-2 py-1.5 bg-cream border-2 border-ink font-bold"
            >
              <option value="ALL">All Secs</option>
              {SECTIONS.map((s) => (
                <option key={s} value={s}>Sec {s}</option>
              ))}
            </select>
          </div>
        </div>

        {/* TOP 50 LIST */}
        <div className="bg-cream border-4 border-ink retro-shadow-lg divide-y-2 divide-ink">
          {leaderboardData?.top50.length === 0 ? (
            <div className="p-8 text-center font-mono text-sm text-ink-muted">
              {(leaderboardData.campus_live_candidates ?? 0) === 0 ? (
                <>
                  <div className="font-display text-2xl text-ink mb-2">THE CAMPUS IS EMPTY</div>
                  No candidates have gone live yet. Rankings appear once boys
                  register through the candidate portal.
                </>
              ) : (
                "No judged candidates in this filter scope yet. A boy appears as soon as he has faced at least one duel."
              )}
            </div>
          ) : (
            leaderboardData?.top50.map((item: any) => (
              <div
                key={item.user_id}
                className="flex items-center justify-between p-3 sm:p-4 hover:bg-cream-dark transition-colors"
              >
                {/* Rank & Photo */}
                <div className="flex items-center gap-3 sm:gap-4">
                  <div className="flex items-center justify-center w-8 sm:w-10 font-display text-lg sm:text-2xl text-ink">
                    {item.rank === 1 ? (
                      <span className="text-red">🥇</span>
                    ) : item.rank === 2 ? (
                      <span className="text-ink">🥈</span>
                    ) : item.rank === 3 ? (
                      <span className="text-green-dark">🥉</span>
                    ) : (
                      `#${item.rank}`
                    )}
                  </div>

                  <div className="relative w-12 h-15 sm:w-14 sm:h-18 border-2 border-ink overflow-hidden bg-cream-dark retro-shadow-sm flex-shrink-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={item.photo_path}
                      alt={item.stage_name}
                      className="w-full h-full object-cover"
                    />
                  </div>

                  <div className="flex flex-col">
                    <span className="font-display text-sm sm:text-base text-ink">
                      {item.stage_name}
                    </span>
                    <span className="font-mono text-[11px] text-ink-muted">
                      {item.dept} · Year {item.year} · Sec {item.section}
                    </span>
                  </div>
                </div>

                {/* Score & Badges */}
                <div className="flex items-center gap-3 sm:gap-6 text-right">
                  <div className="flex flex-col items-end">
                    <span className="font-display text-lg sm:text-2xl text-red">
                      {item.heat}
                    </span>
                    <span className="font-mono text-[10px] text-ink-muted uppercase">
                      HEAT SCORE
                    </span>
                  </div>

                  <div className="hidden sm:flex flex-col items-end font-mono text-xs">
                    <span className="font-bold text-ink">
                      {item.duels > 0 ? `${Math.round((item.wins / item.duels) * 100)}%` : "0%"}
                    </span>
                    <span className="text-[10px] text-ink-muted">
                      WIN RATE ({item.wins}/{item.duels})
                    </span>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </main>
    </div>
  );
}
