/**
 * RMKEC campus data service.
 *
 * This is the single bridge between the React app and Supabase. It replaces
 * `lib/data-store.ts`, which kept everything in localStorage - so nothing ever
 * reached a database and no two students ever saw each other's data.
 *
 * It deliberately reproduces the old store's method names, arguments and
 * return shapes *exactly*, so the pages change only from synchronous to
 * asynchronous calls rather than being rewritten. Where the SQL engine returns
 * a different shape (the admin dashboard, the Hall of Fame), the translation
 * happens here, at the boundary, once.
 *
 * Rules this module exists to keep:
 *   - Everything reads and writes through SECURITY DEFINER RPCs. The client
 *     never issues a write the server did not authorise.
 *   - No secret ever reaches the bundle: only the publishable anon key.
 *   - Girls stay anonymous to every student. Judge emails are returned only by
 *     `admin_dashboard()`, which rejects any caller that is not the reserved
 *     admin, so the vault can investigate vote manipulation without widening
 *     what a student can read.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase";
import { validateRmkecEmail, genderMismatchMessage } from "@/lib/auth-service";

// -----------------------------------------------------------------------------
// Types (mirrors of the old store's contracts)
// -----------------------------------------------------------------------------

export type Role = "boy" | "girl";

export interface Session {
  id: string;
  email: string;
  /** Absent for the admin vault, which has no campus role. */
  role?: Role;
}

export interface DBProfile {
  id: string;
  role: Role;
  email_canonical: string;
  banned: boolean;
  created_at: string;
}

export interface DBCandidate {
  user_id: string;
  stage_name: string;
  year: number;
  dept: string;
  section: string;
  photo_path: string;
  photo_status: "pending" | "live" | "rejected" | "hidden";
  elo: number;
  duels: number;
  wins: number;
  paused: boolean;
  photo_changed_at: string;
}

export interface DBVoter {
  user_id: string;
  alias: string;
  year: number;
  dept: string;
  section: string;
  energy_left: number;
  cooldown_until: string | null;
  streak: number;
  last_active_date: string;
  xp: number;
  level: number;
  reliability: number;
  arena_year: number | null;
  arena_dept: string | null;
  arena_section: string | null;
}

export interface AuthResult {
  success: boolean;
  profile?: DBProfile;
  error?: string;
}

export interface OnboardBoyResult {
  success: boolean;
  candidate?: DBCandidate;
  error?: string;
}

export interface OnboardGirlResult {
  success: boolean;
  voter?: DBVoter;
  error?: string;
}

export interface CandidateSummary {
  id: string;
  stage_name: string;
  photo_path: string;
  year: number;
  dept: string;
  section: string;
}

export type DuelResult =
  | { status: "ERROR"; message: string }
  | { status: "PAUSED"; message: string }
  | { status: "COOLDOWN"; energy_left: number; cooldown_until: string | null; message: string }
  | {
      status: "EMPTY";
      message: string;
      reason?: "campus_empty" | "no_candidates_in_scope" | "only_one_candidate_in_scope" | "all_pairs_already_judged";
      scope?: { year: number | null; dept: string | null; section: string | null };
    }
  | {
      status: "READY";
      duel_id: string;
      energy_left: number;
      is_golden: boolean;
      is_boss: boolean;
      boy_left: CandidateSummary;
      boy_right: CandidateSummary;
    };

export interface VoteSuccess {
  success: true;
  winner_id: string;
  loser_id: string;
  winner_heat: number;
  loser_heat: number;
  winner_delta: number;
  loser_delta: number;
  is_upset: boolean;
  crowd_pct: number;
  energy_left: number;
  cooldown_until: string | null;
  xp: number;
  level: number;
}

export type VoteResult = VoteSuccess | { success: false; error: string };

export interface LeaderboardItem {
  user_id: string;
  stage_name: string;
  year: number;
  dept: string;
  section: string;
  photo_path: string;
  heat: number;
  duels: number;
  wins: number;
  period_delta: number;
  rank: number;
}

export interface LeaderboardData {
  top50: LeaderboardItem[];
  total_candidates: number;
  campus_live_candidates: number;
  my_standing: { rank_exact?: number; tier_display?: string; is_top50: boolean } | null;
}

export interface HallOfFame {
  overall: LeaderboardItem | null;
  years: LeaderboardItem[];
  departments: LeaderboardItem[];
}

/**
 * `not_onboarded` is present on every branch - required on the two that need
 * it, optional-false elsewhere - so pages can branch on it without casting.
 */
export type MyStats =
  | { role: Role; not_onboarded: true }
  | {
      role: "boy";
      not_onboarded?: false;
      stage_name: string;
      year: number;
      dept: string;
      section: string;
      photo_path: string;
      photo_status: string;
      heat: number;
      duels: number;
      wins: number;
      win_rate: number;
      paused: boolean;
      rank_exact: number | null;
      tier_display: string | null;
      picked_today: number;
      climb_heat_today: number;
    }
  | {
      role: "girl";
      not_onboarded?: false;
      alias: string;
      energy_left: number;
      cooldown_until: string | null;
      streak: number;
      xp: number;
      level: number;
      arena_year: number | null;
      arena_dept: string | null;
      arena_section: string | null;
    };

export interface AdminDashboard {
  admin_email: string;
  total_candidates: number;
  total_judges: number;
  total_votes: number;
  votes_today: number;
  signups_today: number;
  voting_enabled: boolean;
  pending_moderation: DBCandidate[];
  reports: Array<{ id: string; candidate_id: string; reason: string; created_at: string; stage_name?: string }>;
  recent_votes: Array<{
    id: string;
    voter: string;
    voter_id: string | null;
    winner: string;
    loser: string;
    delta_note: "UPSET" | "favourite";
    created_at: string;
  }>;
  /** Vault-only. `email` is returned by `admin_dashboard()` alone. */
  recent_signups: Array<{ id: string; label: string; role: Role; email: string | null; banned: boolean; created_at: string }>;
  voter_watch: Array<{
    user_id: string;
    alias: string;
    /** Vault-only identity, used to investigate vote manipulation. */
    email: string | null;
    banned: boolean;
    joined_at: string;
    last_active_date: string | null;
    votes_today: number;
    votes_cast: number;
    energy_left: number;
    level: number;
    flag: string;
  }>;
  activity: Array<{ id: string; kind: string; actor: string; detail: string; ts: string }>;
  storage: { bucket: string; photos: number; bytes: number; limit_bytes: number };
}

// -----------------------------------------------------------------------------
// Client plumbing
// -----------------------------------------------------------------------------

const PHOTO_BUCKET = "candidate-photos";
/** Signed links live long enough to cover a whole browsing session. */
const SIGNED_URL_TTL_SECONDS = 60 * 60;
/** A judge must look at the pair for at least this long before voting. */
const MIN_EVALUATION_MS = 600;

let client: SupabaseClient | null = null;
let cachedSession: Session | null | undefined = undefined;
let lastDuelIssuedAt = 0;

function sb(): SupabaseClient {
  if (!client) {
    client = createClient();
    // Any sign-in, sign-out or token refresh invalidates what we think we know.
    client.auth.onAuthStateChange(() => {
      cachedSession = undefined;
    });
  }
  return client;
}

/** PostgREST and GoTrue report failures differently; reduce both to a sentence. */
function errText(e: any, fallback = "Something went wrong. Please try again."): string {
  if (!e) return fallback;
  return e.message || e.error_description || e.error || fallback;
}

function isInvalidCredentials(e: any): boolean {
  const m = (e?.message || "").toLowerCase();
  return m.includes("invalid login credentials");
}

function isAlreadyRegistered(e: any): boolean {
  const m = (e?.message || "").toLowerCase();
  return (
    m.includes("already registered") ||
    m.includes("already been registered") ||
    m.includes("user_already_exists")
  );
}

/** GoTrue caps confirmation emails (2/hour on the built-in mailer). */
function isEmailRateLimited(e: any): boolean {
  const m = (e?.message || "").toLowerCase();
  return (
    e?.status === 429 ||
    m.includes("rate limit") ||
    m.includes("over_email_send_rate_limit")
  );
}

// -----------------------------------------------------------------------------
// Photo URLs
//
// The bucket is private and has no public read policy, so a raw path renders
// nothing. Every path returned to the UI is exchanged for a short-lived signed
// link here, at the boundary, so no page has to know about storage at all.
// -----------------------------------------------------------------------------

function isStoragePath(p: unknown): p is string {
  return typeof p === "string" && p.startsWith("candidates/");
}

/**
 * Deterministic stand-in for a photo we were not allowed to sign.
 *
 * The bucket is private and readable only by authenticated users, so a
 * logged-out visitor cannot be issued a signed link. Showing a broken image
 * would be worse than showing a generic campus avatar, so every un-signable
 * path falls back to one of the bundled avatars, chosen by hashing the path
 * (same boy always gets the same picture within a render).
 */
function fallbackAvatar(path: string): string {
  let hash = 0;
  for (let i = 0; i < path.length; i++) hash = (hash * 31 + path.charCodeAt(i)) >>> 0;
  const n = (hash % 12) + 1;
  return `/avatars/avatar${n}.svg`;
}

async function signPhotos(paths: Array<string | undefined | null>): Promise<Record<string, string>> {
  const wanted = [...new Set(paths.filter(isStoragePath))];
  if (wanted.length === 0) return {};

  // Every requested path gets an entry; a real signed link simply overwrites
  // the fallback. That keeps every caller's `photos[path] ?? ...` correct even
  // when storage says no (signed out, offline, or the boy is not live yet).
  const map: Record<string, string> = {};
  for (const path of wanted) map[path] = fallbackAvatar(path);

  try {
    const { data, error } = await sb()
      .storage.from(PHOTO_BUCKET)
      .createSignedUrls(wanted, SIGNED_URL_TTL_SECONDS);
    if (error || !data) return map;

    for (const entry of data) {
      if (entry.signedUrl && entry.path && !entry.error) map[entry.path] = entry.signedUrl;
    }
  } catch (e) {
    console.warn("[api] photo signing unavailable, using avatars", e);
  }

  return map;
}

async function signOne(path: string | undefined | null): Promise<string> {
  if (!isStoragePath(path)) return path || "";
  const map = await signPhotos([path]);
  return map[path] ?? fallbackAvatar(path);
}

// -----------------------------------------------------------------------------
// Session
// -----------------------------------------------------------------------------

async function rawUser() {
  const { data } = await sb().auth.getUser();
  return data.user ?? null;
}

export const api = {
  /**
   * Resolves the live session. `null` means nobody is signed in; an object
   * without `role` is the admin vault, which has no campus identity.
   */
  async getSession(): Promise<Session | null> {
    if (cachedSession !== undefined) return cachedSession;

    const user = await rawUser();
    if (!user) {
      cachedSession = null;
      return null;
    }

    const email = (user.email || "").toLowerCase();

    // The admin vault owns admin@rmkec.ac.in and holds no campus profile, so
    // ask the server rather than looking for a row that must not exist.
    const { data: isAdmin } = await sb().rpc("is_admin");
    if (isAdmin === true) {
      cachedSession = { id: "admin-vault", email };
      return cachedSession;
    }

    const { data: profile } = await sb()
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle();

    const role = profile?.role as Role | undefined;
    cachedSession = role
      ? { id: user.id, email, role }
      : { id: user.id, email };
    return cachedSession;
  },

  /** Force a re-read of the session (after a role claim, for example). */
  invalidateSession() {
    cachedSession = undefined;
  },

  /**
   * Student sign-in. If no account exists yet this creates one, then claims a
   * permanent role on the first authenticated request - which is why the role
   * is stored the moment a session exists and can never be changed after.
   */
  async login(email: string, requestedRole: Role, password?: string): Promise<AuthResult> {
    const val = validateRmkecEmail(email);
    if (!val.valid) return { success: false, error: val.error };

    if (!password || password.length < 6) {
      return { success: false, error: "Set a password (min 6 characters) for your new account." };
    }

    const auth = sb().auth;

    // 1. Existing account?
    const signIn = await auth.signInWithPassword({ email: val.cleanEmail, password });
    if (!signIn.error) return this.claimRole(val.cleanEmail, requestedRole);

    if (!isInvalidCredentials(signIn.error)) {
      return { success: false, error: errText(signIn.error) };
    }

    // 2. No such account - create one.
    const signUp = await auth.signUp({ email: val.cleanEmail, password });

    if (signUp.error) {
      if (isAlreadyRegistered(signUp.error)) {
        return { success: false, error: "Wrong password. Try again, judge." };
      }
      if (isEmailRateLimited(signUp.error)) {
        return {
          success: false,
          error:
            "Too many confirmation emails were sent in the last hour. Ask the site owner to turn OFF " +
            "'Confirm email' in Supabase (Authentication -> Providers -> Email), then try again.",
        };
      }
      return { success: false, error: errText(signUp.error) };
    }

    if (!signUp.data?.session) {
      // Email confirmation is still switched on in the Supabase dashboard:
      // the account exists now but has no session until the link is clicked.
      return {
        success: false,
        error:
          "Check your RMKEC inbox and confirm your account, then sign in again. " +
          "(If this address already has an account, your password was wrong.)",
      };
    }

    return this.claimRole(val.cleanEmail, requestedRole);
  },

  /**
   * The roster's answer for the signed-in caller. Returns null when the caller
   * is not on the roster, which means no gender rule can be applied to them.
   * The RPC only ever reveals the caller's own row.
   */
  async myExpectedRole(): Promise<Role | null> {
    const { data, error } = await sb().rpc("my_expected_role");
    if (error) return null;
    return data === "boy" || data === "girl" ? (data as Role) : null;
  },

  /**
   * Reads (or first writes) the caller's campus role.
   *
   * Existing profiles are never re-judged: the roster gate applies to the first
   * claim only, so accounts created before the roster existed keep working.
   * A wrong first choice is refused here and again by the database trigger.
   */
  async claimRole(email: string, requestedRole: Role): Promise<AuthResult> {
    const user = await rawUser();
    if (!user) return { success: false, error: "Sign in failed. Please try again." };

    const { data: existing, error: readErr } = await sb()
      .from("profiles")
      .select("id, role, email_canonical, banned, created_at")
      .eq("id", user.id)
      .maybeSingle();

    if (readErr) return { success: false, error: errText(readErr) };

    if (existing) {
      if (existing.role !== requestedRole) {
        await sb().auth.signOut();
        cachedSession = undefined;
        return {
          success: false,
          error: `Account locked: You already registered as a ${String(existing.role).toUpperCase()}. Roles are permanent and cannot be changed!`,
        };
      }
      if (existing.banned) {
        await sb().auth.signOut();
        cachedSession = undefined;
        return { success: false, error: "This account has been suspended by the campus admin." };
      }
      cachedSession = { id: user.id, email, role: existing.role as Role };
      return { success: true, profile: existing as DBProfile };
    }

    // First sign-in: the roster decides, not the toggle. Existing profiles have
    // already returned above, so nobody who was here before this rule is blocked.
    const expected = await this.myExpectedRole();
    if (expected && expected !== requestedRole) {
      await sb().auth.signOut();
      cachedSession = undefined;
      return { success: false, error: genderMismatchMessage(expected) };
    }

    // First sign-in: claim the role. Only the owner of this mailbox can reach
    // this point, so the claim is made exactly once and then frozen.
    const { data: inserted, error: insertErr } = await sb()
      .from("profiles")
      .insert({ id: user.id, role: requestedRole, email_canonical: email })
      .select("id, role, email_canonical, banned, created_at")
      .single();

    if (insertErr) {
      if ((insertErr.message || "").toLowerCase().includes("already exists")) {
        return { success: false, error: "That account is already registered with a different role." };
      }
      return { success: false, error: errText(insertErr) };
    }

    cachedSession = { id: user.id, email, role: requestedRole };
    return { success: true, profile: inserted as DBProfile };
  },

  async logout(): Promise<void> {
    await sb().auth.signOut();
    cachedSession = undefined;
  },

  // -------------------------------------------------------------------------
  // Onboarding
  // -------------------------------------------------------------------------

  /**
   * Uploads the compressed portrait into the caller's own folder. The storage
   * policy only permits `candidates/<own-uid>/...`, so a boy cannot place a
   * file anywhere another boy could read it from.
   */
  async uploadCandidatePhoto(blob: Blob): Promise<{ path: string; error?: string }> {
    const user = await rawUser();
    if (!user) return { path: "", error: "Sign in before uploading a photo." };

    const path = `candidates/${user.id}/${Date.now()}.webp`;
    const { error } = await sb().storage.from(PHOTO_BUCKET).upload(path, blob, {
      contentType: "image/webp",
      upsert: true,
      cacheControl: "31536000",
    });

    if (error) return { path: "", error: errText(error, "Photo upload failed.") };
    return { path };
  },

  async onboardBoy(
    stageName: string,
    year: number,
    dept: string,
    section: string,
    photoPath: string
  ): Promise<OnboardBoyResult> {
    const session = await this.getSession();
    if (!session?.role) return { success: false, error: "Only boys can onboard as candidates." };
    if (session.role !== "boy") {
      return { success: false, error: "Permanent role violation: User is not registered as a boy." };
    }

    const { data, error } = await sb().rpc("onboard_boy", {
      p_stage_name: stageName,
      p_year: year,
      p_dept: dept,
      p_section: section,
      p_photo_path: photoPath || null,
    });

    if (error) return { success: false, error: errText(error) };
    if (!data?.success) return { success: false, error: "Onboarding failed." };

    const { data: candidate } = await sb()
      .from("candidates")
      .select("*")
      .eq("user_id", session.id)
      .maybeSingle();

    return { success: true, candidate: (candidate as DBCandidate) ?? undefined };
  },

  async onboardGirl(
    alias: string,
    year: number,
    dept: string,
    section: string,
    arenaYear?: number | null,
    arenaDept?: string | null,
    arenaSection?: string | null
  ): Promise<OnboardGirlResult> {
    const session = await this.getSession();
    if (!session?.role) return { success: false, error: "Only girls can onboard as judges." };
    if (session.role !== "girl") {
      return { success: false, error: "Permanent role violation: User is not registered as a girl." };
    }

    const { data, error } = await sb().rpc("onboard_girl", {
      p_alias: alias,
      p_year: year,
      p_dept: dept,
      p_section: section,
      p_arena_year: arenaYear ?? null,
      p_arena_dept: arenaDept ?? null,
      p_arena_section: arenaSection ?? null,
    });

    if (error) return { success: false, error: errText(error) };
    if (!data?.success) return { success: false, error: "Onboarding failed." };

    const { data: voter } = await sb()
      .from("voters")
      .select("*")
      .eq("user_id", session.id)
      .maybeSingle();

    return { success: true, voter: (voter as DBVoter) ?? undefined };
  },

  async setArena(
    arenaYear: number | null,
    arenaDept: string | null,
    arenaSection: string | null
  ): Promise<boolean> {
    const { data, error } = await sb().rpc("set_arena", {
      p_arena_year: arenaYear,
      p_arena_dept: arenaDept,
      p_arena_section: arenaSection,
    });
    return !error && data?.success === true;
  },

  // -------------------------------------------------------------------------
  // Arena
  // -------------------------------------------------------------------------

  /** Returns the NEW paused state, so `true` means "now hidden". */
  async togglePause(): Promise<boolean> {
    const { data, error } = await sb().rpc("toggle_pause");
    if (error || !data?.success) return false;
    return data.paused === true;
  },

  async nextDuel(
    scopeYear?: number | null,
    scopeDept?: string | null,
    scopeSection?: string | null
  ): Promise<DuelResult> {
    const session = await this.getSession();
    if (!session?.role) return { status: "ERROR", message: "Only girl judges can duel." };

    const { data, error } = await sb().rpc("next_duel", {
      p_scope_year: scopeYear ?? null,
      p_scope_dept: scopeDept ?? null,
      p_scope_section: scopeSection ?? null,
    });

    if (error) return { status: "ERROR", message: errText(error, "The arena is unavailable right now.") };
    if (!data) return { status: "ERROR", message: "Voter initialization failed" };

    if (data.status === "PAUSED") {
      return { status: "PAUSED", message: data.message ?? "Voting is temporarily halted by the campus admin." };
    }

    if (data.status === "COOLDOWN") {
      return {
        status: "COOLDOWN",
        energy_left: data.energy_left ?? 0,
        cooldown_until: data.cooldown_until ?? null,
        message: data.message ?? "Energy depleted! Cooldown active.",
      };
    }

    if (data.status === "EMPTY") {
      return {
        status: "EMPTY",
        message: data.message ?? "Your boys haven't got enough balls.",
        reason: data.reason,
        scope: data.scope,
      };
    }

    if (data.status !== "READY") {
      return { status: "ERROR", message: data.message ?? "The arena is unavailable right now." };
    }

    lastDuelIssuedAt = Date.now();

    const photos = await signPhotos([data.boy_left?.photo_path, data.boy_right?.photo_path]);
    const resolve = (s: any): CandidateSummary => ({
      id: s.id,
      stage_name: s.stage_name,
      photo_path: isStoragePath(s.photo_path) ? photos[s.photo_path] ?? s.photo_path : s.photo_path,
      year: s.year,
      dept: s.dept,
      section: s.section,
    });

    return {
      status: "READY",
      duel_id: data.duel_id,
      energy_left: data.energy_left ?? 0,
      is_golden: data.is_golden === true,
      is_boss: data.is_boss === true,
      boy_left: resolve(data.boy_left),
      boy_right: resolve(data.boy_right),
    };
  },

  async castVote(duelId: string, pickedId: string, bypassLatencyCheck = false): Promise<VoteResult> {
    const session = await this.getSession();
    if (session?.role !== "girl") return { success: false, error: "Only judges can cast votes." };

    if (!bypassLatencyCheck && lastDuelIssuedAt > 0 && Date.now() - lastDuelIssuedAt < MIN_EVALUATION_MS) {
      return {
        success: false,
        error: `Vote too fast! Take at least ${MIN_EVALUATION_MS}ms to evaluate the candidates.`,
      };
    }

    const { data, error } = await sb().rpc("cast_vote", {
      p_duel_id: duelId,
      p_picked_id: pickedId,
    });

    if (error) return { success: false, error: errText(error) };
    if (!data?.success) return { success: false, error: "That vote could not be recorded." };

    return {
      success: true,
      winner_id: data.winner_id,
      loser_id: data.loser_id,
      winner_heat: data.winner_heat ?? 0,
      loser_heat: data.loser_heat ?? 0,
      winner_delta: data.winner_delta ?? 0,
      loser_delta: data.loser_delta ?? 0,
      is_upset: data.is_upset === true,
      crowd_pct: data.crowd_pct ?? 50,
      energy_left: data.energy_left ?? 0,
      cooldown_until: data.cooldown_until ?? null,
      xp: data.xp ?? 0,
      level: data.level ?? 1,
    };
  },

  /**
   * File a report against a candidate's photo.
   *
   * Girls do this anonymously in the sense that only their voter id is stored,
   * and it is never surfaced back to anyone but the admin. Three distinct
   * reporters auto-hide the photo (tr_check_report_threshold in the database),
   * so the trigger - not the client - decides when a photo comes down.
   */
  async reportCandidate(candidateId: string, reason: string): Promise<{ success: boolean; error?: string }> {
    const trimmed = reason.trim();
    if (trimmed.length < 3) return { success: false, error: "Give a reason of at least 3 characters." };

    const user = await rawUser();
    if (!user) return { success: false, error: "Sign in before reporting a photo." };

    const { error } = await sb().from("reports").insert({
      candidate_id: candidateId,
      reporter_voter_id: user.id,
      reason: trimmed.slice(0, 300),
    });

    if (error) {
      // uq_reporter_candidate: one report per reporter per candidate.
      if (error.code === "23505") return { success: false, error: "You already reported this candidate." };
      return { success: false, error: errText(error, "Could not file the report.") };
    }

    return { success: true };
  },

  // -------------------------------------------------------------------------
  // Reads
  // -------------------------------------------------------------------------

  async getLeaderboard(
    scopeYear?: number | null,
    scopeDept?: string | null,
    scopeSection?: string | null,
    period: string = "all_time"
  ): Promise<LeaderboardData> {
    const { data, error } = await sb().rpc("get_leaderboard", {
      p_scope_year: scopeYear ?? null,
      p_scope_dept: scopeDept ?? null,
      p_scope_section: scopeSection ?? null,
      p_period: period,
    });

    if (error || !data) {
      return { top50: [], total_candidates: 0, campus_live_candidates: 0, my_standing: null };
    }

    const rows: any[] = Array.isArray(data.top50) ? data.top50 : [];
    const photos = await signPhotos(rows.map((r) => r.photo_path));

    return {
      top50: rows.map((r, i) => ({
        user_id: r.user_id,
        stage_name: r.stage_name,
        year: r.year,
        dept: r.dept,
        section: r.section,
        photo_path: isStoragePath(r.photo_path) ? photos[r.photo_path] ?? r.photo_path : r.photo_path,
        heat: r.heat ?? 0,
        duels: r.duels ?? 0,
        wins: r.wins ?? 0,
        period_delta: r.period_delta ?? 0,
        rank: r.rank ?? i + 1,
      })),
      total_candidates: data.total_candidates ?? 0,
      campus_live_candidates: data.campus_live_candidates ?? 0,
      my_standing: data.my_standing ?? null,
    };
  },

  async getHallOfFame(): Promise<HallOfFame> {
    const { data, error } = await sb().rpc("get_hall_of_fame");
    if (error || !data) return { overall: null, years: [], departments: [] };

    const rawAll = [data.overall, ...(data.years ?? []), ...(data.departments ?? [])].filter(Boolean);
    if (rawAll.length === 0) return { overall: null, years: [], departments: [] };

    // The RPC returns heat but not the record line the cards render.
    const { data: rows } = await sb()
      .from("candidates")
      .select("user_id, duels, wins")
      .in(
        "user_id",
        rawAll.map((c: any) => c.user_id)
      );

    const records = new Map<string, { duels: number; wins: number }>(
      (rows ?? []).map((r: any) => [r.user_id, { duels: r.duels ?? 0, wins: r.wins ?? 0 }])
    );

    const photos = await signPhotos(rawAll.map((c: any) => c.photo_path));

    const toItem = (raw: any): LeaderboardItem => {
      const rec = records.get(raw.user_id) ?? { duels: 0, wins: 0 };
      const path = raw.photo_path;
      return {
        user_id: raw.user_id,
        stage_name: raw.stage_name,
        year: raw.year,
        dept: raw.dept,
        section: raw.section,
        photo_path: isStoragePath(path) ? photos[path] ?? path : path ?? "",
        heat: raw.heat ?? 0,
        duels: rec.duels,
        wins: rec.wins,
        period_delta: 0,
        rank: 1,
      };
    };

    return {
      overall: data.overall ? toItem(data.overall) : null,
      years: (data.years ?? []).map(toItem),
      departments: (data.departments ?? []).map(toItem),
    };
  },

  async getMyStats(): Promise<MyStats | null> {
    const session = await this.getSession();
    if (!session?.role) return null;

    const { data, error } = await sb().rpc("get_my_stats");
    if (error || !data) return null;
    if (!data.role) return null;

    if (data.photo_path) data.photo_path = await signOne(data.photo_path);
    return data as MyStats;
  },

  // -------------------------------------------------------------------------
  // Admin console
  // -------------------------------------------------------------------------

  /**
   * Failed attempts seal the vault locally. This is a speed bump for a human
   * mistyping, not the security boundary - the real gate is that only
   * admin@rmkec.ac.in can produce a session for which `is_admin()` is true,
   * and every admin RPC re-checks that server-side.
   */
  getAdminLockSeconds(): number {
    if (typeof window === "undefined") return 0;
    try {
      const raw = window.localStorage.getItem("rmkec-admin-lock");
      if (!raw) return 0;
      const { until, attempts } = JSON.parse(raw);
      if (!until || until <= Date.now()) {
        if (attempts) window.localStorage.setItem("rmkec-admin-lock", JSON.stringify({ attempts }));
        return 0;
      }
      return Math.max(0, Math.ceil((until - Date.now()) / 1000));
    } catch {
      return 0;
    }
  },

  async adminLogin(email: string, password?: string): Promise<{ success: boolean; error?: string }> {
    const clean = (email || "").trim().toLowerCase();
    if (!clean) return { success: false, error: "Invalid admin credentials." };

    if (this.getAdminLockSeconds() > 0) {
      const secs = this.getAdminLockSeconds();
      const mins = Math.ceil(secs / 60);
      return { success: false, error: `Vault sealed. Try again in ${mins} minute${mins === 1 ? "" : "s"}.` };
    }
    if (!password || password.length < 8) return { success: false, error: "Invalid admin credentials." };

    const auth = sb().auth;
    const { error } = await auth.signInWithPassword({ email: clean, password });

    if (error) {
      this.recordAdminFailure();
      if (isAlreadyRegistered(error) || isInvalidCredentials(error)) {
        return { success: false, error: "Invalid admin credentials." };
      }
      return { success: false, error: errText(error, "Invalid admin credentials.") };
    }

    cachedSession = undefined;

    // Prove the address really is the vault before letting anything render.
    const { data: isAdmin } = await sb().rpc("is_admin");
    if (isAdmin !== true) {
      await auth.signOut();
      cachedSession = undefined;
      return { success: false, error: "Invalid admin credentials." };
    }

    this.clearAdminFailures();
    return { success: true };
  },

  recordAdminFailure() {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem("rmkec-admin-lock");
      const attempts = ((raw && JSON.parse(raw).attempts) || 0) + 1;
      if (attempts >= 5) {
        window.localStorage.setItem(
          "rmkec-admin-lock",
          JSON.stringify({ attempts: 0, until: Date.now() + 15 * 60 * 1000 })
        );
      } else {
        window.localStorage.setItem("rmkec-admin-lock", JSON.stringify({ attempts }));
      }
    } catch {
      /* storage unavailable - the server still holds the line */
    }
  },

  clearAdminFailures() {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.removeItem("rmkec-admin-lock");
    } catch {
      /* ignore */
    }
  },

  async adminLogout(): Promise<void> {
    await sb().auth.signOut();
    cachedSession = undefined;
  },

  /**
   * Returns `null` for anyone who is not the vault. The server enforces this
   * independently - `admin_dashboard()` calls `admin_require()` first - so a
   * tampered client simply gets an error it cannot render.
   */
  async getAdminDashboard(callerEmail: string): Promise<AdminDashboard | null> {
    const session = await this.getSession();
    if (!session || session.role) return null;
    if (!callerEmail || session.email !== callerEmail) return null;

    const { data, error } = await sb().rpc("admin_dashboard");
    if (error || !data) return null;

    const photos = await signPhotos((data.photo_queue ?? []).map((p: any) => p.photo_path));

    return {
      admin_email: data.admin_email ?? session.email,
      total_candidates: data.totals?.candidates ?? 0,
      total_judges: data.totals?.judges ?? 0,
      total_votes: data.totals?.votes ?? 0,
      votes_today: data.today?.votes ?? 0,
      signups_today: data.today?.signups ?? 0,
      voting_enabled: data.voting_enabled === true,
      pending_moderation: (data.photo_queue ?? []).map((p: any) => ({
        user_id: p.user_id,
        stage_name: p.stage_name,
        year: p.year,
        dept: p.dept,
        section: p.section,
        photo_path: isStoragePath(p.photo_path) ? photos[p.photo_path] ?? p.photo_path : p.photo_path,
        photo_status: p.photo_status,
        elo: 1200,
        duels: 0,
        wins: 0,
        paused: false,
        photo_changed_at: p.queued_at ?? new Date().toISOString(),
      })) as DBCandidate[],
      reports: data.reports ?? [],
      recent_votes: (data.recent_votes ?? []).map((v: any) => ({
        id: v.id,
        voter: v.voter_alias || "anonymous judge",
        voter_id: v.voter_id ?? null,
        winner: v.winner_name,
        loser: v.loser_name,
        delta_note: v.is_upset ? "UPSET" : "favourite",
        created_at: v.created_at,
      })),
      recent_signups: (data.recent_signups ?? []).map((s: any) => ({
        id: s.id,
        label: s.label,
        role: s.role,
        email: s.email ?? null,
        banned: s.banned === true,
        created_at: s.created_at,
      })),
      voter_watch: (data.voter_watch ?? []).map((v: any) => ({
        user_id: v.user_id,
        alias: v.alias,
        email: v.email ?? null,
        banned: v.banned === true,
        joined_at: v.joined_at,
        last_active_date: v.last_active_date ?? null,
        votes_today: v.votes_today ?? 0,
        votes_cast: v.votes_cast ?? 0,
        energy_left: v.energy_left ?? 0,
        level: v.level ?? 1,
        flag: v.flag ?? "NORMAL",
      })),
      activity: (data.activity ?? []).map((a: any) => ({
        id: a.id,
        kind: a.kind,
        actor: a.actor,
        detail: a.detail,
        ts: a.ts,
      })),
      storage: data.storage ?? { bucket: PHOTO_BUCKET, photos: 0, bytes: 0, limit_bytes: 1073741824 },
    };
  },

  async adminModeratePhoto(candidateId: string, status: "live" | "rejected" | "hidden"): Promise<boolean> {
    const { data, error } = await sb().rpc("admin_set_photo_status", {
      p_user_id: candidateId,
      p_status: status,
    });
    return !error && data?.success === true;
  },

  /**
   * Suspends or reinstates a judge by opaque user id. The admin acts on the id
   * shown in the vault, never on an identity looked up from an email, and the
   * RPC re-checks `is_admin()` on the server.
   */
  async adminSetProfileBanned(userId: string, banned: boolean): Promise<boolean> {
    if (!userId) return false;
    const { data, error } = await sb().rpc("admin_set_profile_banned", {
      p_user_id: userId,
      p_banned: banned,
    });
    return !error && data?.success === true;
  },

  async adminToggleVotingKillSwitch(): Promise<boolean> {
    const { data: cfg } = await sb()
      .from("app_config")
      .select("value")
      .eq("key", "system")
      .maybeSingle();

    const current = cfg?.value?.voting_enabled !== false;
    const { data, error } = await sb().rpc("admin_set_voting_enabled", { p_enabled: !current });
    if (error) return current;
    return data?.voting_enabled === !current;
  },
};

export default api;
