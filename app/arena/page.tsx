"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import confetti from "canvas-confetti";
import { Header } from "@/components/Header";
import { Marquee } from "@/components/Marquee";
import { Sticker } from "@/components/Sticker";
import { RetroButton } from "@/components/RetroButton";
import api from "@/lib/api";
import { sounds } from "@/lib/sound";
import { DEPARTMENTS, YEARS, SECTIONS } from "@/lib/auth-service";
import {
  Flame,
  Swords,
  BatteryCharging,
  Clock,
  Sparkles,
  ArrowRight,
  Filter,
  Check,
  HelpCircle,
  TrendingUp,
  Award,
  Power,
  ShieldAlert,
} from "lucide-react";

// Animated count-up for HEAT reveals (ease-out, ~700ms)
function CountUp({ value }: { value: number }) {
  const [display, setDisplay] = useState(0);
  useEffect(() => {
    let raf = 0;
    const from = Math.max(0, value - 25);
    const start = performance.now();
    const dur = 700;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(Math.round(from + (value - from) * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{display}</>;
}

function comboLabel(n: number): string | null {
  if (n >= 5) return `${n}X UNSTOPPABLE`;
  if (n >= 4) return `${n}X ON FIRE`;
  if (n >= 3) return `${n}X HEATING UP`;
  if (n >= 2) return `${n}X COMBO`;
  return null;
}

export default function ArenaPage() {
  const [duel, setDuel] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [voting, setVoting] = useState(false);
  const [voteResult, setVoteResult] = useState<any>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);

  // Energy & Cooldown
  const [energyLeft, setEnergyLeft] = useState<number>(50);
  const [cooldownUntil, setCooldownUntil] = useState<string | null>(null);
  const [cooldownRemaining, setCooldownRemaining] = useState<string>("");

  // Scope
  const [showScopeModal, setShowScopeModal] = useState(false);
  const [scopeYear, setScopeYear] = useState<string>("ALL");
  const [scopeDept, setScopeDept] = useState<string>("ALL");
  const [scopeSection, setScopeSection] = useState<string>("ALL");

  // Streak & XP
  const [streak, setStreak] = useState<number>(1);
  const [xp, setXp] = useState<number>(0);
  const [comboCount, setComboCount] = useState<number>(0);
  const [revealing, setRevealing] = useState(false);
  const [voteError, setVoteError] = useState<string | null>(null);

  // Photo reporting (the 3-distinct-reports auto-hide safety net)
  const [flagging, setFlagging] = useState<string | null>(null);
  const [flagReason, setFlagReason] = useState("");
  const [flagNote, setFlagNote] = useState<string | null>(null);
  const [flagBusy, setFlagBusy] = useState(false);

  // Timers in refs (no re-renders, no stale closures, cleaned on unmount)
  const advanceTimerRef = useRef<number | null>(null);
  const revealTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (advanceTimerRef.current) window.clearTimeout(advanceTimerRef.current);
      if (revealTimerRef.current) window.clearTimeout(revealTimerRef.current);
    };
  }, []);

  // Time duel was received for 600ms latency check
  const duelLoadedAtRef = useRef<number>(Date.now());

  const openFlag = (candidateId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (voteResult || revealing || voting) return;
    sounds.playTap();
    setFlagging(candidateId);
    setFlagReason("");
    setFlagNote(null);
  };

  const submitFlag = async () => {
    if (!flagging || flagBusy) return;
    if (flagReason.trim().length < 3) {
      setFlagNote("Give a reason of at least 3 characters.");
      return;
    }

    setFlagBusy(true);
    try {
      const res = await api.reportCandidate(flagging, flagReason.trim());
      if (res.success) {
        setFlagNote("Report filed. A moderator will review this photo.");
        window.setTimeout(() => setFlagging(null), 1400);
      } else {
        setFlagNote(res.error || "Could not file the report.");
      }
    } catch (err: any) {
      setFlagNote(err?.message || "Could not file the report.");
    } finally {
      setFlagBusy(false);
    }
  };

  // Fetch next duel
  const loadNextDuel = useCallback(async () => {
    setLoading(true);
    setVoteResult(null);
    setPickedId(null);
    setRevealing(false);
    setVoteError(null);
    if (advanceTimerRef.current) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    if (revealTimerRef.current) {
      window.clearTimeout(revealTimerRef.current);
      revealTimerRef.current = null;
    }

    // Require explicit login; no silent auto-login (prevents auth bypass)
    const session = await api.getSession();
    if (!session) {
      setLoading(false);
      setDuel({ status: "LOGIN_REQUIRED", message: "Please sign in with your @rmkec.ac.in email to judge." });
      return;
    }

    const y = scopeYear === "ALL" ? null : parseInt(scopeYear, 10);
    const d = scopeDept === "ALL" ? null : scopeDept;
    const s = scopeSection === "ALL" ? null : scopeSection;

    // Any throw (offline, DNS, Supabase hiccup) must land on a rendered card,
    // never on a spinner - the arena is not allowed to go blank.
    try {
      const res = await api.nextDuel(y, d, s);
      setDuel(res);

      if ("energy_left" in res && typeof res.energy_left === "number") {
        setEnergyLeft(res.energy_left);
      }
      if ("cooldown_until" in res && res.cooldown_until) {
        setCooldownUntil(res.cooldown_until);
      }

      if (res.status === "READY") {
        duelLoadedAtRef.current = Date.now();
        if (res.is_golden) {
          sounds.playGoldenDuel();
          try {
            confetti({ particleCount: 40, spread: 60, origin: { y: 0.6 } });
          } catch (e) {}
        }
      }
    } catch (e: any) {
      setDuel({
        status: "ERROR",
        message: e?.message || "Could not reach the campus. Check your connection and retry.",
      });
    }

    setLoading(false);
  }, [scopeYear, scopeDept, scopeSection]);

  useEffect(() => {
    loadNextDuel();
  }, [scopeYear, scopeDept, scopeSection]);

  // Live cooldown countdown
  useEffect(() => {
    if (!cooldownUntil) {
      setCooldownRemaining("");
      return;
    }

    const interval = setInterval(() => {
      const diff = new Date(cooldownUntil).getTime() - Date.now();
      if (diff <= 0) {
        setCooldownUntil(null);
        setCooldownRemaining("");
        loadNextDuel();
      } else {
        const hours = Math.floor(diff / (1000 * 60 * 60));
        const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
        const secs = Math.floor((diff % (1000 * 60)) / 1000);
        setCooldownRemaining(
          `${hours.toString().padStart(2, "0")}:${mins
            .toString()
            .padStart(2, "0")}:${secs.toString().padStart(2, "0")}`
        );
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [cooldownUntil, loadNextDuel]);

  // Cast Vote Handler: tap pop → 450ms drum-roll suspense → stamped reveal
  const handleVote = useCallback(
    (candidateId: string) => {
      if (voting || revealing || voteResult || !duel?.duel_id) return;

      const elapsed = Date.now() - duelLoadedAtRef.current;
      if (elapsed < 600) {
        sounds.vibrate(30);
        return; // anti-spam minimum latency
      }

      setVoting(true);
      setPickedId(candidateId);
      setRevealing(true);
      sounds.playVote();
      sounds.vibrate(25);
      // Drum-roll ticks during suspense
      window.setTimeout(() => sounds.playTap(), 150);
      window.setTimeout(() => sounds.playTap(), 300);

      revealTimerRef.current = window.setTimeout(async () => {
        const failVote = (message: string) => {
          setVoteError(message);
          setRevealing(false);
          setVoting(false);
          setPickedId(null);
          window.setTimeout(() => setVoteError(null), 2500);
        };

        let res;
        try {
          res = await api.castVote(duel.duel_id, candidateId);
        } catch (e: any) {
          failVote(e?.message || "Vote could not be sent - check your connection.");
          return;
        }

        if (!res.success) {
          failVote(res.error || "Vote failed");
          return;
        }

        setVoteResult(res);
        setRevealing(false);
        if (typeof res.energy_left === "number") {
          setEnergyLeft(res.energy_left);
        }
        if (res.cooldown_until) {
          setCooldownUntil(res.cooldown_until);
        }
        if (typeof res.xp === "number") {
          setXp(res.xp);
        }
        const nextCombo = comboCount + 1;
        setComboCount(nextCombo);

        // Variable rewards: big bursts only for special moments, not every vote
        try {
          if (res.is_upset) {
            sounds.playUpset();
            confetti({
              particleCount: 90,
              spread: 100,
              origin: { y: 0.6 },
              colors: ["#E4262B", "#C8F169", "#14110F"],
            });
          } else if (duel.is_golden || duel.is_boss || nextCombo >= 3) {
            confetti({
              particleCount: 45,
              spread: 70,
              origin: { y: 0.6 },
              colors: ["#E4262B", "#C8F169", "#14110F"],
            });
          }
        } catch (e) {}

        // Snappy auto-advance after 1.6s (tap anywhere to skip)
        advanceTimerRef.current = window.setTimeout(() => {
          loadNextDuel();
        }, 1600);

        setVoting(false);
      }, 450);
    },
    [voting, revealing, voteResult, duel, comboCount, loadNextDuel]
  );

  // Keyboard Navigation: Left & Right arrow keys
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // While the report dialog is open, arrow keys must not cast a vote.
      if (flagging) {
        if (e.key === "Escape" && !flagBusy) setFlagging(null);
        return;
      }
      if (voteResult) {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          loadNextDuel();
        }
        return;
      }
      if (!duel || duel.status !== "READY") return;

      if (e.key === "ArrowLeft") {
        e.preventDefault();
        handleVote(duel.boy_left.id);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        handleVote(duel.boy_right.id);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [duel, voteResult, flagging, flagBusy, handleVote, loadNextDuel]);

  return (
    <div className="min-h-screen flex flex-col justify-between select-none">
      <Header role="girl" energyLeft={energyLeft} streak={streak} />
      <Marquee text="★ THE DUEL ARENA ★ TAP YOUR PICK ★ 50 VOTES PER ROUND ★ HAVE YOUR BOYS GOT IT? ★" />

      {/* Top Arena Control Bar */}
      <div className="w-full bg-cream-dark border-b-2 border-ink px-4 py-2 flex items-center justify-between max-w-5xl mx-auto">
        {/* Scope Pill */}
        <button
          onClick={() => setShowScopeModal(true)}
          className="flex items-center gap-1.5 px-3 py-1 bg-cream border-2 border-ink text-xs font-mono font-bold retro-shadow-sm hover:bg-cream-light"
        >
          <Filter className="h-3.5 w-3.5 text-red" />
          <span>SCOPE:</span>
          <span className="text-red">
            {scopeDept}+{scopeSection}+{scopeYear}
          </span>
          <span className="text-ink-muted text-[10px] ml-1">EDIT ▾</span>
        </button>

        {/* Battery & Combo */}
        <div className="flex items-center gap-3">
          {comboLabel(comboCount) && (
            <div
              key={comboCount}
              className="hidden sm:flex items-center gap-1 bg-red text-cream px-2 py-0.5 border border-ink font-display text-xs animate-stamp"
            >
              <Sparkles className="h-3 w-3" />
              <span>{comboLabel(comboCount)}</span>
            </div>
          )}

          {/* Battery meter */}
          <div className="flex items-center gap-1.5 font-mono text-xs">
            <BatteryCharging
              className={`h-4 w-4 ${
                energyLeft <= 5 ? "text-red animate-pulse" : "text-green-dark"
              }`}
            />
            <div className="flex gap-0.5 p-0.5 border border-ink bg-cream w-24 h-4">
              <div
                className={`h-full transition-all ${
                  energyLeft <= 10 ? "bg-red" : "bg-green"
                }`}
                style={{ width: `${(energyLeft / 50) * 100}%` }}
              />
            </div>
            <span className="font-bold text-[11px]">{energyLeft}/50</span>
          </div>
        </div>
      </div>

      <main className="flex-1 flex flex-col items-center justify-center px-2 sm:px-4 py-4 max-w-4xl mx-auto w-full">
        {/* LOADING - the arena must never show an empty frame while fetching */}
        {loading && !duel && (
          <div className="w-full max-w-md bg-cream border-4 border-ink p-8 text-center retro-shadow-lg">
            <Swords className="h-12 w-12 text-red mx-auto mb-3 animate-pulse" />
            <Sticker variant="lime" size="md">
              SUMMONING DUEL
            </Sticker>
            <p className="font-body text-xs sm:text-sm text-ink-muted mt-3">
              Pulling a fresh pair from the campus…
            </p>
          </div>
        )}

        {/* NOT SIGNED IN */}
        {duel?.status === "LOGIN_REQUIRED" && (
          <div className="w-full max-w-md bg-cream border-4 border-ink p-8 text-center retro-shadow-lg">
            <ShieldAlert className="h-12 w-12 text-red mx-auto mb-3" />
            <Sticker variant="red" size="md" rotate="slight">
              SIGNED OUT
            </Sticker>
            <h2 className="font-display text-2xl sm:text-3xl text-ink mt-3">
              Sign in to judge
            </h2>
            <p className="font-body text-xs sm:text-sm text-ink-muted mt-2">
              {duel.message || "Please sign in with your @rmkec.ac.in email to judge."}
            </p>
            <div className="mt-6 flex flex-col sm:flex-row gap-3 justify-center">
              <Link href="/auth?role=girl">
                <RetroButton variant="red" size="md" className="w-full">
                  SIGN IN →
                </RetroButton>
              </Link>
              <Link href="/">
                <RetroButton variant="lime" size="md" className="w-full">
                  HOME
                </RetroButton>
              </Link>
            </div>
          </div>
        )}

        {/* COOLDOWN STATE */}
        {duel?.status === "COOLDOWN" && (
          <div className="w-full max-w-md bg-cream border-4 border-ink p-8 text-center retro-shadow-lg">
            <Clock className="h-12 w-12 text-red mx-auto mb-3 animate-pulse" />
            <Sticker variant="red" size="md">
              ENERGY DEPLETED
            </Sticker>
            <h2 className="font-display text-3xl text-ink mt-3">
              12-HOUR REFILL COOLDOWN
            </h2>
            <p className="font-body text-xs sm:text-sm text-ink-muted mt-2">
              You crushed your 50 votes for this session! Your energy is
              regenerating.
            </p>

            <div className="my-6 p-4 bg-cream-dark border-3 border-ink font-mono text-3xl font-black text-red retro-shadow">
              {cooldownRemaining || "12:00:00"}
            </div>

            <Link href="/leaderboard">
              <RetroButton variant="lime" size="md" className="w-full">
                EXPLORE LEADERBOARD WHILE YOU WAIT →
              </RetroButton>
            </Link>
          </div>
        )}

        {/* EMPTY STATE (EXHAUSTED SCOPE) */}
        {duel?.status === "EMPTY" && (
          <div className="w-full max-w-md bg-cream border-4 border-ink p-8 text-center retro-shadow-lg">
            <div className="text-4xl mb-2">🤷‍♂️</div>
            <Sticker variant="lime" size="md" rotate="slight">
              SCOPE EXHAUSTED
            </Sticker>
            <h2 className="font-display text-2xl sm:text-3xl text-ink mt-3">
              Tell more of your known boys to jump in!
            </h2>
            <p className="font-body text-xs sm:text-sm text-ink-muted mt-2">
              {duel?.reason === "campus_empty"
                ? "No boys have jumped in yet. The arena opens the moment the first candidate goes live — tell your friends to register."
                : duel?.reason === "no_candidates_in_scope"
                ? "No boys are live in the cohort you picked. Widen your filters to see photos."
                : duel?.reason === "only_one_candidate_in_scope"
                ? "Only one boy is live in this cohort — you need two to face off. Widen your filters."
                : "You have judged every possible pair of boys in this scope! Widen your arena filters or invite more candidates."}
            </p>

            <div className="mt-6 flex flex-col gap-2">
              {duel?.reason !== "campus_empty" && (
                <RetroButton
                  variant="red"
                  size="md"
                  onClick={() => {
                    setScopeYear("ALL");
                    setScopeDept("ALL");
                    setScopeSection("ALL");
                  }}
                >
                  WIDEN SCOPE TO ALL RMKEC BOYS
                </RetroButton>
              )}
              <Link href="/leaderboard">
                <RetroButton variant="lime" size="md" className="w-full">
                  SEE THE TOP 50 →
                </RetroButton>
              </Link>
              {duel?.reason !== "campus_empty" && (
                <button
                  onClick={() => setShowScopeModal(true)}
                  className="font-mono text-xs underline text-ink mt-2"
                >
                  Adjust Class Filters
                </button>
              )}
            </div>
          </div>
        )}

        {/* PAUSED STATE (admin kill switch) */}
        {duel?.status === "PAUSED" && (
          <div className="w-full max-w-md bg-cream border-4 border-ink p-8 text-center retro-shadow-lg">
            <Power className="h-12 w-12 text-red mx-auto mb-3" />
            <Sticker variant="red" size="md">
              VOTING HALTED
            </Sticker>
            <h2 className="font-display text-2xl sm:text-3xl text-ink mt-3">
              The arena is temporarily closed
            </h2>
            <p className="font-body text-xs sm:text-sm text-ink-muted mt-2">
              Campus admin paused all duels. Your energy is safe — check back
              shortly.
            </p>
            <div className="mt-6">
              <Link href="/leaderboard">
                <RetroButton variant="lime" size="md" className="w-full">
                  SEE THE TOP 50 WHILE YOU WAIT →
                </RetroButton>
              </Link>
            </div>
          </div>
        )}

        {/* ERROR STATE (e.g. wrong role, or vote rights missing) */}
        {duel?.status === "ERROR" && (
          <div className="w-full max-w-md bg-cream border-4 border-ink p-8 text-center retro-shadow-lg">
            <ShieldAlert className="h-12 w-12 text-red mx-auto mb-3" />
            <Sticker variant="red" size="md">
              CANNOT JUDGE
            </Sticker>
            <h2 className="font-display text-2xl sm:text-3xl text-ink mt-3">
              {duel.message || "This account cannot cast votes."}
            </h2>
            <p className="font-body text-xs sm:text-sm text-ink-muted mt-2">
              Only accounts registered through the Girl portal can enter the
              arena. Roles are permanent.
            </p>
            <div className="mt-6 flex flex-col sm:flex-row gap-3 justify-center">
              <Link href="/auth">
                <RetroButton variant="red" size="md" className="w-full">
                  SWITCH ACCOUNT →
                </RetroButton>
              </Link>
              <Link href="/">
                <RetroButton variant="lime" size="md" className="w-full">
                  HOME
                </RetroButton>
              </Link>
            </div>
          </div>
        )}

        {/* ACTIVE DUEL SCREEN */}
        {duel?.status === "READY" && duel.boy_left && duel.boy_right && (
          <div className="w-full flex flex-col items-center">
            {/* Banner for Golden Duel or Boss Battle (single stamp entrance, no infinite wiggle) */}
            {duel.is_golden && (
              <div className="mb-3 px-4 py-1.5 bg-lime border-3 border-ink font-display text-xs sm:text-sm text-ink uppercase retro-shadow animate-stamp">
                👑 GOLDEN DUEL: TOP 10 TITANS FACING OFF! 👑
              </div>
            )}
            {duel.is_boss && (
              <div className="mb-3 px-4 py-1.5 bg-red border-3 border-ink font-display text-xs sm:text-sm text-cream uppercase retro-shadow animate-stamp">
                ⚔️ BOSS BATTLE: HEAVYWEIGHT SHOWDOWN! ⚔️
              </div>
            )}

            {/* Inline vote error (no blocking alert) */}
            {voteError && (
              <div className="mb-3 px-4 py-1.5 bg-cream border-2 border-red text-red font-mono text-xs retro-shadow-sm">
                {voteError}
              </div>
            )}

            {/* Drum-roll suspense overlay */}
            {revealing && (
              <div className="mb-3 px-6 py-1.5 bg-ink text-lime border-2 border-ink font-display text-sm sm:text-base uppercase animate-pulse">
                JUDGING…
              </div>
            )}

            {/* Verdict Banner After Vote */}
            {voteResult && (
              <div
                className={`mb-3 px-6 py-2 border-3 border-ink font-display text-base sm:text-lg uppercase retro-shadow animate-stamp ${
                  voteResult.is_upset
                    ? "bg-red text-cream"
                    : "bg-lime text-ink"
                }`}
              >
                {voteResult.is_upset
                  ? "🔥 UPSET ALERT! YOU PICKED THE UNDERDOG! 🔥"
                  : "★ THE PEOPLE AGREE! YOU PICKED THE FAVOURITE! ★"}
              </div>
            )}

            {/* 50/50 TALL DUEL STAGE (tap anywhere post-vote to skip ahead) */}
            <div
              className={`grid grid-cols-2 gap-2 sm:gap-6 w-full max-w-3xl ${
                revealing ? "animate-shuffle" : ""
              } ${voteResult ? "cursor-pointer" : ""}`}
              onClick={() => {
                if (voteResult && !revealing) loadNextDuel();
              }}
            >
              {/* BOY LEFT */}
              <div
                onClick={(e) => {
                  e.stopPropagation();
                  handleVote(duel.boy_left.id);
                }}
                className={`group relative flex flex-col items-center border-4 border-ink bg-cream p-2 sm:p-4 retro-shadow-lg cursor-pointer transition-all duration-150 ${
                  revealing && pickedId === duel.boy_left.id
                    ? "border-red bg-red/10 scale-[1.03] -translate-y-1"
                    : pickedId === duel.boy_left.id
                    ? "border-green bg-lime/30 scale-[1.02] -translate-y-1"
                    : voteResult && pickedId !== duel.boy_left.id
                    ? "opacity-50 grayscale rotate-1"
                    : "hover:-translate-y-1 hover:border-red active:scale-[1.03]"
                }`}
              >
                {/* Photo (4:5 tall crop) */}
                <div className="relative w-full aspect-[4/5] border-3 border-ink overflow-hidden bg-cream-dark retro-shadow-sm">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={duel.boy_left.photo_path}
                    alt={duel.boy_left.stage_name}
                    className="w-full h-full object-cover select-none pointer-events-none"
                  />

                  {/* Pre-vote Mystery Badge */}
                  {!voteResult && (
                    <div className="absolute top-2 left-2 bg-ink text-cream border-2 border-ink px-2 py-0.5 font-display text-xs">
                      HEAT: ???
                    </div>
                  )}

                  {/* Post-vote Delta Chip */}
                  {voteResult && (
                    <div
                      className={`absolute top-2 left-2 border-2 border-ink px-2 py-0.5 font-display text-xs ${
                        voteResult.winner_id === duel.boy_left.id
                          ? "bg-lime text-ink font-black"
                          : "bg-red text-cream"
                      }`}
                    >
                      {voteResult.winner_id === duel.boy_left.id
                        ? `+${voteResult.winner_delta}`
                        : `${voteResult.loser_delta}`}
                    </div>
                  )}

                  {/* Report this photo (files a real report; 3 distinct reporters auto-hide) */}
                  {!voteResult && (
                    <button
                      type="button"
                      onClick={(e) => openFlag(duel.boy_left.id, e)}
                      className="absolute bottom-2 left-2 bg-cream text-red border border-ink text-[10px] font-mono px-1.5 py-0.5 hover:bg-red hover:text-cream"
                      aria-label={`Flag ${duel.boy_left.stage_name}'s photo`}
                    >
                      FLAG
                    </button>
                  )}

                  {/* Left Key Hint for Desktop */}
                  <div className="hidden md:flex absolute bottom-2 right-2 bg-cream text-ink border border-ink text-[10px] font-mono px-1.5 py-0.5">
                    [← LEFT]
                  </div>
                </div>

                {/* Candidate Name & Class */}
                <div className="w-full text-center mt-2">
                  <h3 className="font-display text-sm sm:text-lg text-ink truncate">
                    {duel.boy_left.stage_name}
                  </h3>

                  {/* Before vote: hide details to avoid herd bias */}
                  {!voteResult ? (
                    <div className="mt-1 flex items-center justify-center gap-1 font-mono text-[11px] text-ink-muted">
                      <HelpCircle className="h-3 w-3" />
                      <span>TAP TO VOTE</span>
                    </div>
                  ) : (
                    /* After vote: REVEAL STATS with count-up */
                    <div className="mt-1 space-y-1 font-mono text-xs">
                      <div className="font-display text-base text-red">
                        HEAT:{" "}
                        <CountUp
                          value={
                            voteResult.winner_id === duel.boy_left.id
                              ? voteResult.winner_heat
                              : voteResult.loser_heat
                          }
                        />
                      </div>
                      <div className="text-[11px] text-ink-muted">
                        {duel.boy_left.dept} · Year {duel.boy_left.year} · Sec{" "}
                        {duel.boy_left.section}
                      </div>
                      <div className="text-[10px] text-green-dark font-bold">
                        {voteResult.winner_id === duel.boy_left.id
                          ? `${voteResult.crowd_pct}% of judges pick him`
                          : `${100 - voteResult.crowd_pct}% pick him`}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* BOY RIGHT */}
              <div
                onClick={(e) => {
                  e.stopPropagation();
                  handleVote(duel.boy_right.id);
                }}
                className={`group relative flex flex-col items-center border-4 border-ink bg-cream p-2 sm:p-4 retro-shadow-lg cursor-pointer transition-all duration-150 ${
                  revealing && pickedId === duel.boy_right.id
                    ? "border-red bg-red/10 scale-[1.03] -translate-y-1"
                    : pickedId === duel.boy_right.id
                    ? "border-green bg-lime/30 scale-[1.02] -translate-y-1"
                    : voteResult && pickedId !== duel.boy_right.id
                    ? "opacity-50 grayscale rotate-1"
                    : "hover:-translate-y-1 hover:border-red active:scale-[1.03]"
                }`}
              >
                {/* Photo (4:5 tall crop) */}
                <div className="relative w-full aspect-[4/5] border-3 border-ink overflow-hidden bg-cream-dark retro-shadow-sm">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={duel.boy_right.photo_path}
                    alt={duel.boy_right.stage_name}
                    className="w-full h-full object-cover select-none pointer-events-none"
                  />

                  {/* Pre-vote Mystery Badge */}
                  {!voteResult && (
                    <div className="absolute top-2 right-2 bg-ink text-cream border-2 border-ink px-2 py-0.5 font-display text-xs">
                      HEAT: ???
                    </div>
                  )}

                  {/* Post-vote Delta Chip */}
                  {voteResult && (
                    <div
                      className={`absolute top-2 right-2 border-2 border-ink px-2 py-0.5 font-display text-xs ${
                        voteResult.winner_id === duel.boy_right.id
                          ? "bg-lime text-ink font-black"
                          : "bg-red text-cream"
                      }`}
                    >
                      {voteResult.winner_id === duel.boy_right.id
                        ? `+${voteResult.winner_delta}`
                        : `${voteResult.loser_delta}`}
                    </div>
                  )}

                  {/* Report this photo (files a real report; 3 distinct reporters auto-hide) */}
                  {!voteResult && (
                    <button
                      type="button"
                      onClick={(e) => openFlag(duel.boy_right.id, e)}
                      className="absolute bottom-2 left-2 bg-cream text-red border border-ink text-[10px] font-mono px-1.5 py-0.5 hover:bg-red hover:text-cream"
                      aria-label={`Flag ${duel.boy_right.stage_name}'s photo`}
                    >
                      FLAG
                    </button>
                  )}

                  {/* Right Key Hint for Desktop */}
                  <div className="hidden md:flex absolute bottom-2 right-2 bg-cream text-ink border border-ink text-[10px] font-mono px-1.5 py-0.5">
                    [RIGHT →]
                  </div>
                </div>

                {/* Candidate Name & Class */}
                <div className="w-full text-center mt-2">
                  <h3 className="font-display text-sm sm:text-lg text-ink truncate">
                    {duel.boy_right.stage_name}
                  </h3>

                  {/* Before vote: hide details to avoid herd bias */}
                  {!voteResult ? (
                    <div className="mt-1 flex items-center justify-center gap-1 font-mono text-[11px] text-ink-muted">
                      <HelpCircle className="h-3 w-3" />
                      <span>TAP TO VOTE</span>
                    </div>
                  ) : (
                    /* After vote: REVEAL STATS with count-up */
                    <div className="mt-1 space-y-1 font-mono text-xs">
                      <div className="font-display text-base text-red">
                        HEAT:{" "}
                        <CountUp
                          value={
                            voteResult.winner_id === duel.boy_right.id
                              ? voteResult.winner_heat
                              : voteResult.loser_heat
                          }
                        />
                      </div>
                      <div className="text-[11px] text-ink-muted">
                        {duel.boy_right.dept} · Year {duel.boy_right.year} · Sec{" "}
                        {duel.boy_right.section}
                      </div>
                      <div className="text-[10px] text-green-dark font-bold">
                        {voteResult.winner_id === duel.boy_right.id
                          ? `${voteResult.crowd_pct}% of judges pick him`
                          : `${100 - voteResult.crowd_pct}% pick him`}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Post-vote Next Prompt with auto-advance progress */}
            {voteResult && !revealing && (
              <div className="mt-4 flex flex-col items-center w-full max-w-xs">
                <RetroButton
                  variant="lime"
                  size="md"
                  onClick={loadNextDuel}
                >
                  NEXT PAIR (OR TAP ANYWHERE) →
                </RetroButton>
                <div className="w-full h-1.5 mt-2 border border-ink bg-cream-light overflow-hidden">
                  <div
                    key={duel.duel_id}
                    className="h-full bg-red origin-left animate-shrink"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* CATCH-ALL: never render a blank arena for an unhandled state */}
        {!loading &&
          duel &&
          !["READY", "COOLDOWN", "EMPTY", "PAUSED", "ERROR", "LOGIN_REQUIRED"].includes(duel.status) && (
            <div className="w-full max-w-md bg-cream border-4 border-ink p-8 text-center retro-shadow-lg">
              <HelpCircle className="h-12 w-12 text-red mx-auto mb-3" />
              <Sticker variant="red" size="md">
                ARENA HITCH
              </Sticker>
              <h2 className="font-display text-2xl text-ink mt-3">Something glitched</h2>
              <p className="font-body text-xs text-ink-muted mt-2 font-mono">
                Unhandled arena state: {String(duel.status)}
              </p>
              <div className="mt-6">
                <RetroButton
                  variant="lime"
                  size="md"
                  className="w-full"
                  onClick={() => {
                    setScopeYear("ALL");
                    setScopeDept("ALL");
                    setScopeSection("ALL");
                    loadNextDuel();
                  }}
                >
                  RESET FILTERS & RETRY →
                </RetroButton>
              </div>
            </div>
          )}
      </main>

      {/* ARENA SCOPE MODAL */}
      {showScopeModal && (
        <div className="fixed inset-0 z-50 bg-ink/70 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-cream border-4 border-ink p-6 retro-shadow-xl relative">
            <h3 className="font-display text-xl text-ink uppercase mb-3">
              Change Arena Scope
            </h3>
            <p className="font-body text-xs text-ink-muted mb-4">
              Select which cohort of boys you wish to judge.
            </p>

            <div className="space-y-3 font-mono text-xs">
              <div>
                <label className="block text-ink font-bold mb-1">YEAR</label>
                <select
                  value={scopeYear}
                  onChange={(e) => setScopeYear(e.target.value)}
                  className="w-full px-2 py-2 bg-cream-light border-2 border-ink font-bold"
                >
                  <option value="ALL">ALL YEARS (1-4)</option>
                  {YEARS.map((y) => (
                    <option key={y} value={y}>Year {y}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-ink font-bold mb-1">DEPARTMENT</label>
                <select
                  value={scopeDept}
                  onChange={(e) => setScopeDept(e.target.value)}
                  className="w-full px-2 py-2 bg-cream-light border-2 border-ink font-bold"
                >
                  <option value="ALL">ALL DEPARTMENTS</option>
                  {DEPARTMENTS.map((d) => (
                    <option key={d.code} value={d.code}>{d.code} - {d.label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-ink font-bold mb-1">SECTION</label>
                <select
                  value={scopeSection}
                  onChange={(e) => setScopeSection(e.target.value)}
                  className="w-full px-2 py-2 bg-cream-light border-2 border-ink font-bold"
                >
                  <option value="ALL">ALL SECTIONS (A-F)</option>
                  {SECTIONS.map((s) => (
                    <option key={s} value={s}>Section {s}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <RetroButton
                variant="cream"
                size="sm"
                onClick={() => setShowScopeModal(false)}
              >
                CANCEL
              </RetroButton>
              <RetroButton
                variant="lime"
                size="sm"
                onClick={() => {
                  setShowScopeModal(false);
                  loadNextDuel();
                }}
              >
                APPLY SCOPE
              </RetroButton>
            </div>
          </div>
        </div>
      )}

      {/* FLAG PHOTO MODAL (files a real row in `reports`) */}
      {flagging && (
        <div
          className="fixed inset-0 z-50 bg-ink/80 flex items-center justify-center p-4"
          onClick={() => {
            if (!flagBusy) setFlagging(null);
          }}
        >
          <div
            className="w-full max-w-sm bg-cream border-4 border-ink p-5 retro-shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-xl text-ink uppercase">Flag this photo</h3>
            <p className="font-body text-xs text-ink-muted mt-1">
              Your report never exposes who you are - only that a judge flagged it.
              Three distinct reports hide the photo automatically pending review.
            </p>

            <textarea
              value={flagReason}
              onChange={(e) => {
                setFlagReason(e.target.value);
                setFlagNote(null);
              }}
              rows={3}
              maxLength={300}
              placeholder="What is wrong with it? (min 3 characters)"
              className="mt-3 w-full px-3 py-2 bg-cream-light border-2 border-ink font-mono text-sm text-ink focus:bg-cream retro-shadow-sm"
            />

            {flagNote && <p className="mt-2 font-mono text-xs text-red">{flagNote}</p>}

            <div className="mt-4 flex justify-end gap-2">
              <RetroButton
                variant="cream"
                size="sm"
                disabled={flagBusy}
                onClick={() => setFlagging(null)}
              >
                CANCEL
              </RetroButton>
              <RetroButton variant="red" size="sm" disabled={flagBusy} onClick={submitFlag}>
                {flagBusy ? "SENDING…" : "FILE REPORT"}
              </RetroButton>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Keyboard Guide */}
      <footer className="border-t-2 border-ink bg-cream-dark py-2 text-center text-xs text-ink-muted font-mono hidden md:block">
        Pro-Tip: Use <kbd className="px-1 border border-ink bg-cream">←</kbd> and{" "}
        <kbd className="px-1 border border-ink bg-cream">→</kbd> arrow keys to
        judge fast!
      </footer>
    </div>
  );
}
