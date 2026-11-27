"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Header } from "@/components/Header";
import { Marquee } from "@/components/Marquee";
import { Sticker } from "@/components/Sticker";
import { RetroButton } from "@/components/RetroButton";
import api from "@/lib/api";
import { sounds } from "@/lib/sound";
import { DEPARTMENTS } from "@/lib/auth-service";
import {
  ShieldAlert,
  Users,
  Swords,
  Database,
  AlertTriangle,
  CheckCircle,
  XCircle,
  EyeOff,
  Power,
  Search,
  Lock,
  LogOut,
} from "lucide-react";

/** Human-readable byte count for the storage card. */
function formatBytes(bytes: number): string {
  if (!bytes) return "0 KB";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export default function AdminPage() {
  const router = useRouter();
  const [adminEmail, setAdminEmail] = useState("");
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [dashboard, setDashboard] = useState<any>(null);
  const [votingEnabled, setVotingEnabled] = useState(true);
  const [activeTab, setActiveTab] = useState<"overview" | "activity" | "moderation" | "voters" | "settings">("overview");

  // Moderation state
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  // Real share of the free-tier storage allowance currently consumed.
  const storageBytes = dashboard?.storage?.bytes ?? 0;
  const storageLimit = dashboard?.storage?.limit_bytes || 1073741824;
  const storagePct = Math.max(0, Math.round((storageBytes / storageLimit) * 100));

  // Departments taxonomy (fixed list - see note on the settings tab)
  const departments = DEPARTMENTS;

  useEffect(() => {
    // Deny by default. Requires a live vault session from /admin/login —
    // a student session holding the admin address is NOT enough, and the
    // server re-proves is_admin() on every call regardless of what we think.
    let cancelled = false;
    (async () => {
      try {
        const session = await api.getSession();
        if (cancelled) return;
        const email = session && !session.role ? session.email : "";
        setAdminEmail(email);

        const data = email ? await api.getAdminDashboard(email) : null;
        if (cancelled) return;

        if (!data) {
          setIsAuthorized(false);
          return;
        }

        setIsAuthorized(true);
        setDashboard(data);
        setVotingEnabled(data.voting_enabled);
      } catch (e: any) {
        // Deny by default: if we cannot prove the vault session, show nothing.
        console.error("[admin]", e);
        if (!cancelled) setIsAuthorized(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleLogout = async () => {
    sounds.playTap();
    await api.adminLogout();
    setIsAuthorized(false);
    setDashboard(null);
    router.push("/admin/login");
  };

  const refreshDashboard = async () => {
    try {
      const data = await api.getAdminDashboard(adminEmail);
      if (data) {
        setDashboard(data);
        setVotingEnabled(data.voting_enabled);
      }
    } catch (e: any) {
      // Keep whatever we already rendered; just say we could not refresh.
      console.error("[admin] refresh", e);
      setActionNotice(e?.message || "Could not refresh the dashboard.");
    }
  };

  const handleToggleKillSwitch = async () => {
    sounds.playTap();
    try {
      const next = await api.adminToggleVotingKillSwitch();
      const changed = next !== votingEnabled;
      setVotingEnabled(next);
      setActionNotice(
        changed
          ? `Emergency kill switch updated: Voting is now ${next ? "ACTIVE" : "HALTED"}.`
          : "The server refused the kill-switch change. Voting state is unchanged."
      );
      await refreshDashboard();
    } catch (e: any) {
      setActionNotice(e?.message || "Could not reach the server to change the kill switch.");
    }
  };

  const handleModeratePhoto = async (candidateId: string, status: "live" | "rejected" | "hidden") => {
    sounds.playTap();
    try {
      const ok = await api.adminModeratePhoto(candidateId, status);
      setActionNotice(
        ok
          ? `Candidate photo updated to: ${status.toUpperCase()}`
          : "That moderation action was refused by the server."
      );

      // Refresh
      await refreshDashboard();
    } catch (e: any) {
      setActionNotice(e?.message || "That moderation action failed to reach the server.");
    }
  };

  const handleBanVoter = async (userId: string, alias: string, banned: boolean) => {
    sounds.playTap();
    try {
      const ok = await api.adminSetProfileBanned(userId, banned);
      setActionNotice(
        ok
          ? `${alias} is now ${banned ? "BANNED" : "REINSTATED"}.`
          : "The server refused that judge action."
      );
      await refreshDashboard();
    } catch (e: any) {
      setActionNotice(e?.message || "That judge action failed to reach the server.");
    }
  };

  // If not authorized as the single admin
  if (!isAuthorized) {
    return (
      <div className="min-h-screen bg-cream flex flex-col justify-between">
        <Header />
        <main className="flex-1 flex flex-col items-center justify-center p-6 text-center max-w-md mx-auto">
          <div className="p-8 bg-cream border-4 border-ink retro-shadow-lg">
            <Lock className="h-12 w-12 text-red mx-auto mb-3" />
            <Sticker variant="red" size="md">
              403 FORBIDDEN
            </Sticker>
            <h1 className="font-display text-2xl text-ink mt-3">
              RESTRICTED ADMIN AREA
            </h1>
            <p className="font-body text-xs sm:text-sm text-ink-muted mt-2">
              You are not signed in to the admin vault. Unlock it to continue.
            </p>
            <div className="mt-6 flex flex-col sm:flex-row gap-3 justify-center">
              <Link href="/admin/login">
                <RetroButton variant="red" size="md">
                  ADMIN LOGIN →
                </RetroButton>
              </Link>
              <Link href="/">
                <RetroButton variant="lime" size="md">
                  RETURN TO HOME →
                </RetroButton>
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col justify-between">
      <Header role="admin" />
      <Marquee text="★ RMKEC ADMIN CONSOLE ★ SINGLE ADMIN AUTHORIZED ★ PHOTO MODERATION QUEUE ★ EMERGENCY KILL SWITCH ★" />

      <main className="flex-1 px-4 py-8 max-w-6xl mx-auto w-full">
        {/* Header Title & Kill Switch */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
          <div>
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-6 w-6 text-red" />
              <h1 className="font-display text-2xl sm:text-4xl text-ink uppercase tracking-tight">
                ADMIN COMMAND CENTER
              </h1>
            </div>
            <p className="font-mono text-xs text-ink-muted mt-0.5">
              Logged in as: <strong className="text-red">{adminEmail}</strong> (Superuser)
            </p>
            <button
              onClick={handleLogout}
              className="mt-2 flex items-center gap-1.5 px-2.5 py-1 border-2 border-ink bg-cream-dark font-mono text-[11px] font-bold text-ink retro-shadow-sm hover:bg-red hover:text-cream"
            >
              <LogOut className="h-3.5 w-3.5" />
              LOCK VAULT
            </button>
          </div>

          {/* Voting Kill Switch Button */}
          <button
            onClick={handleToggleKillSwitch}
            className={`flex items-center gap-2 px-4 py-2 border-3 border-ink font-display text-xs sm:text-sm tracking-wide retro-shadow ${
              votingEnabled ? "bg-red text-cream hover:bg-red-light" : "bg-lime text-ink hover:bg-lime-dark"
            }`}
          >
            <Power className="h-4 w-4" />
            <span>{votingEnabled ? "HALT ALL DUELS (KILL SWITCH)" : "RESUME DUELS (ACTIVE)"}</span>
          </button>
        </div>

        {actionNotice && (
          <div className="mb-4 p-3 bg-lime text-ink border-2 border-ink font-mono text-xs font-bold retro-shadow-sm flex items-center justify-between">
            <span>{actionNotice}</span>
            <button onClick={() => setActionNotice(null)} className="underline">Dismiss</button>
          </div>
        )}

        {/* Tab Navigation */}
        <div className="flex border-b-2 border-ink mb-6 gap-2 font-display text-xs sm:text-sm uppercase">
          <button
            onClick={() => setActiveTab("overview")}
            className={`px-4 py-2 border-t-2 border-x-2 border-ink -mb-[2px] ${
              activeTab === "overview" ? "bg-cream text-ink font-black retro-shadow-sm" : "bg-cream-dark text-ink-muted"
            }`}
          >
            Overview & Budget
          </button>
          <button
            onClick={() => { setActiveTab("activity"); refreshDashboard(); }}
            className={`px-4 py-2 border-t-2 border-x-2 border-ink -mb-[2px] flex items-center gap-1.5 ${
              activeTab === "activity" ? "bg-cream text-ink font-black retro-shadow-sm" : "bg-cream-dark text-ink-muted"
            }`}
          >
            <span>Live Activity</span>
            {(dashboard?.activity?.length || 0) > 0 && (
              <span className="bg-green text-cream px-1.5 py-0.2 text-[10px] rounded-full">
                {dashboard.activity.length}
              </span>
            )}
          </button>
          <button
            onClick={() => setActiveTab("moderation")}
            className={`px-4 py-2 border-t-2 border-x-2 border-ink -mb-[2px] flex items-center gap-1.5 ${
              activeTab === "moderation" ? "bg-cream text-ink font-black retro-shadow-sm" : "bg-cream-dark text-ink-muted"
            }`}
          >
            <span>Photo Queue</span>
            {dashboard?.pending_moderation?.length > 0 && (
              <span className="bg-red text-cream px-1.5 py-0.2 text-[10px] rounded-full">
                {dashboard.pending_moderation.length}
              </span>
            )}
          </button>
          <button
            onClick={() => setActiveTab("voters")}
            className={`px-4 py-2 border-t-2 border-x-2 border-ink -mb-[2px] ${
              activeTab === "voters" ? "bg-cream text-ink font-black retro-shadow-sm" : "bg-cream-dark text-ink-muted"
            }`}
          >
            Suspicious Voters
          </button>
          <button
            onClick={() => setActiveTab("settings")}
            className={`px-4 py-2 border-t-2 border-x-2 border-ink -mb-[2px] ${
              activeTab === "settings" ? "bg-cream text-ink font-black retro-shadow-sm" : "bg-cream-dark text-ink-muted"
            }`}
          >
            Depts & Rules
          </button>
        </div>

        {/* TAB 1: OVERVIEW & FREE-TIER BUDGET */}
        {activeTab === "overview" && (
          <div className="space-y-6">
            {/* Stat Cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="bg-cream border-3 border-ink p-4 retro-shadow">
                <span className="font-mono text-xs text-ink-muted uppercase">BOY CANDIDATES</span>
                <div className="font-display text-3xl sm:text-4xl text-ink mt-1">
                  {dashboard?.total_candidates ?? 0}
                </div>
                <span className="font-mono text-[10px] text-green-dark font-bold">Live in duels</span>
              </div>

              <div className="bg-cream border-3 border-ink p-4 retro-shadow">
                <span className="font-mono text-xs text-ink-muted uppercase">GIRL JUDGES</span>
                <div className="font-display text-3xl sm:text-4xl text-ink mt-1">
                  {dashboard?.total_judges ?? 0}
                </div>
                <span className="font-mono text-[10px] text-ink-muted">100% Anonymous</span>
              </div>

              <div className="bg-cream border-3 border-ink p-4 retro-shadow">
                <span className="font-mono text-xs text-ink-muted uppercase">VOTES CAST</span>
                <div className="font-display text-3xl sm:text-4xl text-red mt-1">
                  {dashboard?.total_votes ?? 0}
                </div>
                <span className="font-mono text-[10px] text-ink-muted">Server-authoritative</span>
              </div>

              <div className="bg-cream border-3 border-ink p-4 retro-shadow">
                <span className="font-mono text-xs text-ink-muted uppercase">STORAGE USED</span>
                <div className="font-display text-3xl sm:text-4xl text-ink mt-1">
                  {formatBytes(dashboard?.storage?.bytes ?? 0)}
                </div>
                <span className="font-mono text-[10px] text-green-dark font-bold">
                  {dashboard?.storage?.photos ?? 0} photo(s) · {storagePct}% of 1 GB
                </span>
              </div>
            </div>

            {/* Today strip: real daily activity */}
            <div className="grid grid-cols-2 gap-4">
              <div className="p-3 bg-lime/20 border-2 border-ink font-mono text-xs flex items-center justify-between">
                <span className="font-bold">VOTES TODAY</span>
                <span className="font-display text-2xl text-red">{dashboard?.votes_today ?? 0}</span>
              </div>
              <div className="p-3 bg-lime/20 border-2 border-ink font-mono text-xs flex items-center justify-between">
                <span className="font-bold">SIGNUPS TODAY</span>
                <span className="font-display text-2xl text-ink">{dashboard?.signups_today ?? 0}</span>
              </div>
            </div>

            {/* Free Tier Monitor */}
            <div className="p-6 bg-cream border-4 border-ink retro-shadow-lg">
              <h3 className="font-display text-xl text-ink uppercase mb-2">
                FREE-TIER BUDGET & CAPACITY (TARGET: 5,000 STUDENTS)
              </h3>
              <p className="font-body text-xs text-ink-muted mb-4">
                Architecture runs on Firebase Hosting (Spark) + Supabase Free — $0.
                Storage below is measured live; the other two bars are projections
                for a full 5,000-student campus.
              </p>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 font-mono text-xs">
                <div className="p-3 bg-cream-dark border-2 border-ink">
                  <div className="flex justify-between font-bold mb-1">
                    <span>DATABASE (500 MB)</span>
                    <span className="text-ink-muted">PROJECTED</span>
                  </div>
                  <div className="w-full bg-cream h-2 border border-ink">
                    <div className="bg-green-dark h-full" style={{ width: "2%" }}></div>
                  </div>
                  <p className="text-[10px] text-ink-muted mt-1">
                    5,000 accounts + 200k votes takes ~45 MB with composite indexes.
                  </p>
                </div>

                <div className="p-3 bg-cream-dark border-2 border-ink">
                  <div className="flex justify-between font-bold mb-1">
                    <span>STORAGE (1 GB)</span>
                    <span className="text-green-dark">{storagePct}% USED</span>
                  </div>
                  <div className="w-full bg-cream h-2 border border-ink">
                    <div className="bg-green-dark h-full" style={{ width: `${Math.max(1, storagePct)}%` }}></div>
                  </div>
                  <p className="text-[10px] text-ink-muted mt-1">
                    Live: {formatBytes(storageBytes)} across {dashboard?.storage?.photos ?? 0} photos.
                    5,000 boys x 70 KB WebP ≈ 350 MB.
                  </p>
                </div>

                <div className="p-3 bg-cream-dark border-2 border-ink">
                  <div className="flex justify-between font-bold mb-1">
                    <span>MAU (50,000)</span>
                    <span className="text-ink-muted">PROJECTED</span>
                  </div>
                  <div className="w-full bg-cream h-2 border border-ink">
                    <div className="bg-green-dark h-full" style={{ width: "10%" }}></div>
                  </div>
                  <p className="text-[10px] text-ink-muted mt-1">
                    Entire RMKEC campus population is ~4,500 active students.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB: LIVE ACTIVITY LOG */}
        {activeTab === "activity" && (
          <div className="bg-cream border-4 border-ink p-6 retro-shadow-lg">
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-display text-xl text-ink uppercase">
                LIVE ACTIVITY LOG
              </h3>
              <button
                onClick={refreshDashboard}
                className="px-3 py-1.5 bg-lime text-ink border-2 border-ink font-mono text-xs font-bold retro-shadow-sm hover:bg-lime-light"
              >
                ↻ REFRESH FEED
              </button>
            </div>
            <p className="font-body text-xs text-ink-muted mb-4">
              Every signup, login, vote, pause, moderation action and kill-switch flip — newest first.
            </p>

            {(dashboard?.activity?.length || 0) === 0 ? (
              <p className="font-mono text-xs text-ink-muted p-4 border-2 border-dashed border-ink text-center">
                No activity yet. Go smash some duels and come back!
              </p>
            ) : (
              <div className="border-2 border-ink divide-y divide-ink font-mono text-xs max-h-[480px] overflow-y-auto">
                {dashboard.activity.map((a: any) => (
                  <div key={a.id} className="p-2.5 bg-cream flex flex-wrap items-center gap-2">
                    <span className={`px-1.5 py-0.5 text-[10px] font-black border border-ink uppercase ${
                      a.kind === "vote" ? "bg-lime text-ink"
                      : a.kind === "signup" ? "bg-green text-cream"
                      : a.kind === "kill_switch" || a.kind === "photo_moderated" ? "bg-red text-cream"
                      : "bg-cream-dark text-ink"
                    }`}>
                      {a.kind.replace("_", " ")}
                    </span>
                    <span className="font-bold text-ink truncate max-w-[180px]">{a.actor}</span>
                    <span className="text-ink-muted flex-1 min-w-[200px]">{a.detail}</span>
                    <span className="text-[10px] text-ink-muted ml-auto">
                      {new Date(a.ts).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: PHOTO MODERATION QUEUE */}
        {activeTab === "moderation" && (
          <div className="bg-cream border-4 border-ink p-6 retro-shadow-lg">
            <h3 className="font-display text-xl text-ink uppercase mb-2">
              PHOTO MODERATION QUEUE
            </h3>
            <p className="font-body text-xs text-ink-muted mb-4">
              Real pending and reported photos. Approve to go live, hide or reject to remove.
            </p>

            {(dashboard?.pending_moderation?.length || 0) === 0 ? (
              <p className="font-mono text-xs text-ink-muted p-4 border-2 border-dashed border-ink text-center">
                Queue clear. No pending or reported photos. Campus is behaving!
              </p>
            ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
              {dashboard.pending_moderation.map((c: any) => (
                <div key={c.user_id} className="bg-cream-dark border-2 border-ink p-3 flex flex-col items-center text-center">
                  <div className="relative w-32 aspect-[4/5] border-2 border-ink overflow-hidden bg-cream mb-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={c.photo_path || "/avatars/avatar1.svg"} alt={c.stage_name} className="w-full h-full object-cover" />
                  </div>
                  <span className="font-display text-sm text-ink">{c.stage_name}</span>
                  <span className="font-mono text-[10px] text-ink-muted">{c.dept} · Year {c.year} · Sec {c.section} · {c.photo_status}</span>

                  <div className="flex gap-1.5 mt-3 w-full">
                    <button
                      onClick={() => handleModeratePhoto(c.user_id, "live")}
                      className="flex-1 py-1 bg-green text-cream font-mono text-[11px] font-bold border border-ink"
                    >
                      Approve
                    </button>
                    <button
                      onClick={() => handleModeratePhoto(c.user_id, "rejected")}
                      className="flex-1 py-1 bg-cream-dark text-ink font-mono text-[11px] font-bold border border-ink"
                    >
                      Reject
                    </button>
                    <button
                      onClick={() => handleModeratePhoto(c.user_id, "hidden")}
                      className="flex-1 py-1 bg-red text-cream font-mono text-[11px] font-bold border border-ink"
                    >
                      Hide
                    </button>
                  </div>
                </div>
              ))}
            </div>
            )}

            {/* Open photo reports */}
            <h4 className="font-display text-base text-ink uppercase mt-6 mb-1">
              OPEN PHOTO REPORTS
            </h4>
            <p className="font-mono text-[10px] text-ink-muted mb-2">
              Filed by judges from the arena. Three distinct reporters auto-hide the
              photo - this list is the raw report log, newest first.
            </p>
            <div className="border-2 border-ink divide-y divide-ink font-mono text-xs max-h-48 overflow-y-auto">
              {(dashboard?.reports?.length || 0) === 0 ? (
                <div className="p-3 bg-cream text-ink-muted">No reports filed.</div>
              ) : (
                dashboard.reports.map((r: any) => (
                  <div key={r.id} className="p-2.5 bg-cream flex flex-wrap gap-2 items-center">
                    <span className="font-bold">{r.stage_name || "unknown candidate"}</span>
                    {r.photo_status && (
                      <span
                        className={`px-1 text-[10px] font-black border border-ink uppercase ${
                          r.photo_status === "hidden" ? "bg-red text-cream" : "bg-lime text-ink"
                        }`}
                      >
                        {r.photo_status}
                      </span>
                    )}
                    <span className="text-ink-muted flex-1 min-w-[160px]">{r.reason}</span>
                    <span className="text-[10px] text-ink-muted ml-auto">
                      {new Date(r.created_at).toLocaleString()}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* TAB 3: SUSPICIOUS VOTERS */}
        {activeTab === "voters" && (
          <div className="bg-cream border-4 border-ink p-6 retro-shadow-lg">
            <h3 className="font-display text-xl text-ink uppercase mb-2">
              JUDGE IDENTITIES & SUSPICIOUS VOTERS
            </h3>
            <p className="font-body text-xs text-ink-muted mb-4">
              Vault-only view. Emails are returned by the server solely to this console so vote
              manipulation can be traced to an account; students never see another judge&apos;s
              email. BINGE marks a judge who emptied the battery 50 times in one sitting.
            </p>

            <div className="border-2 border-ink divide-y divide-ink font-mono text-xs">
              <div className="p-3 bg-cream-dark font-bold flex justify-between gap-2">
                <span>JUDGE / EMAIL</span>
                <span>ACTIVITY</span>
              </div>
              {(dashboard?.voter_watch?.length || 0) === 0 ? (
                <div className="p-3 bg-cream text-ink-muted">No judges onboarded yet.</div>
              ) : (
                dashboard.voter_watch.map((v: any) => (
                  <div key={v.user_id} className="p-3 bg-cream flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold">{v.alias}</span>
                        {v.banned && (
                          <span className="bg-red text-cream px-1 text-[10px] font-black border border-ink">BANNED</span>
                        )}
                      </div>
                      <div className="text-[10px] text-ink-muted break-all">{v.email || "no email on file"}</div>
                      <div className="text-[10px] text-ink-muted">
                        Joined {v.joined_at ? new Date(v.joined_at).toLocaleDateString() : "unknown"}
                        {v.last_active_date ? ` · Last active ${v.last_active_date}` : ""}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        <div className="font-bold">{v.votes_today} today · {v.votes_cast} total</div>
                        <div className="text-[10px] text-ink-muted">Energy {v.energy_left}/50 · Lv {v.level}</div>
                        <span className={`text-[10px] font-bold ${v.flag === "NORMAL" ? "text-green-dark" : "text-red"}`}>{v.flag}</span>
                      </div>
                      <button
                        onClick={() => handleBanVoter(v.user_id, v.alias, !v.banned)}
                        className={`px-2 py-1 text-[10px] font-black border-2 border-ink retro-shadow-sm ${v.banned ? "bg-lime text-ink" : "bg-red text-cream"}`}
                      >
                        {v.banned ? "REINSTATE" : "BAN"}
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Recent votes ledger */}
            <h4 className="font-display text-base text-ink uppercase mt-6 mb-2">
              RECENT VOTES LEDGER
            </h4>
            <div className="border-2 border-ink divide-y divide-ink font-mono text-xs max-h-64 overflow-y-auto">
              {(dashboard?.recent_votes?.length || 0) === 0 ? (
                <div className="p-3 bg-cream text-ink-muted">No votes cast yet.</div>
              ) : (
                dashboard.recent_votes.map((v: any) => (
                  <div key={v.id} className="p-2.5 bg-cream flex flex-wrap gap-2 items-center">
                    <span className="font-bold">{v.voter}</span>
                    <span className="text-ink-muted">picked</span>
                    <span className="font-bold text-green-dark">{v.winner}</span>
                    <span className="text-ink-muted">over {v.loser}</span>
                    {v.delta_note === "UPSET" && (
                      <span className="bg-red text-cream px-1 text-[10px] font-black border border-ink">UPSET</span>
                    )}
                    <span className="text-[10px] text-ink-muted ml-auto">{new Date(v.created_at).toLocaleString()}</span>
                  </div>
                ))
              )}
            </div>

            {/* Recent signups */}
            <h4 className="font-display text-base text-ink uppercase mt-6 mb-1">
              RECENT SIGNUPS
            </h4>
            <p className="font-mono text-[10px] text-ink-muted mb-2">
              Vault-only. Judge emails are shown here so duplicate accounts can be spotted; boys
              are known by their stage name. Students never see either.
            </p>
            <div className="border-2 border-ink divide-y divide-ink font-mono text-xs max-h-48 overflow-y-auto">
              {(dashboard?.recent_signups?.length || 0) === 0 ? (
                <div className="p-3 bg-cream text-ink-muted">No signups yet.</div>
              ) : (
                dashboard.recent_signups.map((s: any) => (
                  <div key={s.id} className="p-2.5 bg-cream flex flex-wrap gap-2 items-center">
                    <span className="font-bold">{s.label}</span>
                    <span className={`px-1 text-[10px] font-black border border-ink uppercase ${s.role === "boy" ? "bg-red text-cream" : "bg-lime text-ink"}`}>{s.role}</span>
                    {s.banned && <span className="text-red font-bold">BANNED</span>}
                    <span className="text-[10px] text-ink-muted ml-auto">
                      {s.email ? `${s.email} · ` : ""}
                      {new Date(s.created_at).toLocaleString()}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* TAB 4: DEPARTMENTS & CONFIG */}
        {activeTab === "settings" && (
          <div className="bg-cream border-4 border-ink p-6 retro-shadow-lg space-y-6">
            <div>
              <h3 className="font-display text-xl text-ink uppercase mb-2">
                CAMPUS DEPARTMENTS TAXONOMY
              </h3>
              <p className="font-body text-xs text-ink-muted mb-4">
                The official department codes available in every dropdown. This
                list is fixed in the codebase rather than editable at runtime so
                that a code added here could never disagree with the code the
                filters, onboarding and arena actually use.
              </p>

              <div className="flex flex-wrap gap-2 mb-4">
                {departments.map((d) => (
                  <div key={d.code} className="flex items-center gap-1.5 px-3 py-1 bg-lime text-ink border-2 border-ink font-mono text-xs font-bold retro-shadow-sm">
                    <span>{d.code}</span>
                    <span className="text-ink-muted text-[10px]">({d.label})</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
