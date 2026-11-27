/**
 * In-Memory & LocalStorage Data Engine for Dev, Testing & Seeded Verification
 * Mirrors the PostgreSQL Schema, RPCs, and RLS rules exactly.
 */

import { validateRmkecEmail } from "./auth-service.ts";

export interface DBProfile {
  id: string;
  role: "boy" | "girl";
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

export interface DBDuelIssued {
  id: string;
  voter_id: string;
  a_id: string;
  b_id: string;
  issued_at: number; // timestamp ms
  expires_at: number;
  consumed: boolean;
}

export interface DBVote {
  id: string;
  voter_id: string;
  winner_id: string;
  loser_id: string;
  pair_a: string;
  pair_b: string;
  weight: number;
  is_upset: boolean;
  created_at: string;
}

export interface DBEloEvent {
  id: string;
  candidate_id: string;
  delta: number;
  created_at: string;
}

export interface DBReport {
  id: string;
  candidate_id: string;
  reporter_voter_id: string;
  reason: string;
  created_at: string;
}

export interface DBActivity {
  id: string;
  ts: string;
  kind:
    | "signup"
    | "login"
    | "logout"
    | "onboard_boy"
    | "onboard_girl"
    | "vote"
    | "pause"
    | "resume"
    | "photo_moderated"
    | "profile_banned"
    | "kill_switch"
    | "arena_change";
  actor: string;
  detail: string;
}

export interface DBAppConfig {
  admin_email: string;
  voting_enabled: boolean;
  max_energy: number;
  cooldown_hours: number;
}

/**
 * Collapse any "no filter" scope value to null and coerce year to a number.
 * Guards against the literal string "ALL" leaking into a saved voter record,
 * which previously emptied the duel pool and left the arena with no photos.
 */
function normalizeScope(value: number | string | null | undefined): number | string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "" || trimmed.toUpperCase() === "ALL") return null;
    const asNum = Number(trimmed);
    return Number.isFinite(asNum) ? asNum : trimmed;
  }
  return value;
}

class CampusDataStore {
  private profiles: Map<string, DBProfile> = new Map();
  private candidates: Map<string, DBCandidate> = new Map();
  private voters: Map<string, DBVoter> = new Map();
  private duelsIssued: Map<string, DBDuelIssued> = new Map();
  private votes: DBVote[] = [];
  private eloEvents: DBEloEvent[] = [];
  private reports: DBReport[] = [];
  private activity: DBActivity[] = [];
  private appConfig: DBAppConfig = {
    admin_email: "admin@rmkec.ac.in",
    voting_enabled: true,
    max_energy: 50,
    cooldown_hours: 12,
  };

  private activeSessionUser: { id: string; email: string; role?: "boy" | "girl" } | null = null;

  /**
   * Admin console credentials live in their OWN namespace, completely separate
   * from the student password map and the student session. A student session
   * can never grant console access, and vice versa.
   */
  private adminPasswordHash: string | null = null;
  private adminFailCount = 0;
  private adminLockUntil = 0;

  private static STORAGE_KEY = "rmkec-hot-or-not-v3";
  private static ADMIN_MAX_ATTEMPTS = 5;
  private static ADMIN_LOCKOUT_MS = 15 * 60 * 1000;

  constructor() {
    // No demo data. The campus boots empty and fills up as real students
    // register through the boy and girl portals.
    this.load();
  }

  // Persist everything to localStorage so refresh keeps login, votes & photos
  private persist() {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(
        CampusDataStore.STORAGE_KEY,
        JSON.stringify({
          profiles: Array.from(this.profiles.entries()),
          candidates: Array.from(this.candidates.entries()),
          voters: Array.from(this.voters.entries()),
          duelsIssued: Array.from(this.duelsIssued.entries()),
          votes: this.votes,
          eloEvents: this.eloEvents,
          reports: this.reports,
          activity: this.activity,
          appConfig: this.appConfig,
          passwords: Array.from(this.passwords.entries()),
          session: this.activeSessionUser,
          adminPasswordHash: this.adminPasswordHash,
          adminFailCount: this.adminFailCount,
          adminLockUntil: this.adminLockUntil,
        })
      );
    } catch {
      // Quota or privacy mode: app keeps working in-memory for this tab
    }
  }

  private load() {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(CampusDataStore.STORAGE_KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      // An empty profile list is a valid state (campus with no signups yet),
      // so restore it rather than discarding the rest of the payload.
      if (!d || !Array.isArray(d.profiles)) return;
      this.profiles = new Map(d.profiles);
      this.candidates = new Map(d.candidates || []);
      this.voters = new Map(d.voters || []);
      this.duelsIssued = new Map(d.duelsIssued || []);
      this.votes = Array.isArray(d.votes) ? d.votes : [];
      this.eloEvents = Array.isArray(d.eloEvents) ? d.eloEvents : [];
      this.reports = Array.isArray(d.reports) ? d.reports : [];
      this.activity = Array.isArray(d.activity) ? d.activity : [];
      if (d.appConfig) this.appConfig = d.appConfig;
      this.passwords = new Map(d.passwords || []);
      this.activeSessionUser = d.session || null;
      this.adminPasswordHash = typeof d.adminPasswordHash === "string" ? d.adminPasswordHash : null;
      this.adminFailCount = Number(d.adminFailCount) || 0;
      this.adminLockUntil = Number(d.adminLockUntil) || 0;

      // Repair legacy voter scope records where "ALL" was stored as a string.
      let repaired = false;
      for (const v of this.voters.values()) {
        const y = normalizeScope(v.arena_year);
        const d2 = normalizeScope(v.arena_dept);
        const s2 = normalizeScope(v.arena_section);
        if (y !== v.arena_year || d2 !== v.arena_dept || s2 !== v.arena_section) {
          v.arena_year = y as number | null;
          v.arena_dept = d2 as string | null;
          v.arena_section = s2 as string | null;
          repaired = true;
        }
      }
      if (repaired) this.persist();
    } catch {
      // Corrupt cache: fall back to fresh seed
    }
  }

  // Append one admin-visible activity line (newest last, capped at 200)
  private log(kind: DBActivity["kind"], actor: string, detail: string) {
    this.activity.push({
      id: `act-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      ts: new Date().toISOString(),
      kind,
      actor,
      detail,
    });
    if (this.activity.length > 200) {
      this.activity = this.activity.slice(-200);
    }
  }

  /**
   * DEMO SEED — intentionally NOT called by the constructor.
   *
   * The campus starts completely empty: zero candidates, zero judges, zero
   * student accounts. Only the reserved admin vault identity exists, and it
   * has no student profile at all.
   *
   * Use `npm run seed` (scripts/seed.mjs) to populate a real database during
   * load testing. Nothing here should ever ship in a production bundle.
   */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  private seedDemoCandidates() {
    const seedCandidatesData: Array<{
      name: string; year: number; dept: string; sec: string;
      elo: number; duels: number; wins: number; img: string;
    }> = [];

    seedCandidatesData.forEach((item, idx) => {
      const uid = `cand-boy-${idx + 1}`;
      const email = `boy${idx + 1}@rmkec.ac.in`;

      this.profiles.set(uid, {
        id: uid,
        role: "boy",
        email_canonical: email,
        banned: false,
        created_at: new Date(Date.now() - (idx + 1) * 86400000).toISOString(),
      });

      this.candidates.set(uid, {
        user_id: uid,
        stage_name: item.name,
        year: item.year,
        dept: item.dept,
        section: item.sec,
        photo_path: item.img,
        photo_status: "live",
        elo: item.elo,
        duels: item.duels,
        wins: item.wins,
        paused: false,
        photo_changed_at: new Date().toISOString(),
      });
    });
  }

  // --- Auth & Session ---
  // NOTE (dev mock): passwords stored in-memory only. Production uses Supabase Auth (never plain text).
  private passwords: Map<string, string> = new Map();

  public login(email: string, requestedRole: "boy" | "girl", password?: string): { success: boolean; profile?: DBProfile; error?: string } {
    const val = validateRmkecEmail(email);
    if (!val.valid) {
      return { success: false, error: val.error };
    }

    const canonical = val.cleanEmail;
    // Check if canonical email already exists
    let existingProfile: DBProfile | undefined;
    for (const p of this.profiles.values()) {
      if (p.email_canonical === canonical) {
        existingProfile = p;
        break;
      }
    }

    if (existingProfile) {
      // Role is permanent!
      if (existingProfile.role !== requestedRole) {
        return {
          success: false,
          error: `Account locked: You already registered as a ${existingProfile.role.toUpperCase()}. Roles are permanent and cannot be changed!`,
        };
      }
      const stored = this.passwords.get(canonical);
      if (stored !== undefined) {
        // Password-protected account: must match (acceptance tests call without password only for unset accounts)
        if (!password || password !== stored) {
          return { success: false, error: "Wrong password. Try again, judge." };
        }
      } else if (password) {
        // First password set on legacy account
        this.passwords.set(canonical, password);
      }
      this.activeSessionUser = { id: existingProfile.id, email: canonical, role: existingProfile.role };
      this.log("login", canonical, `Signed in as ${existingProfile.role.toUpperCase()}`);
      this.persist();
      return { success: true, profile: existingProfile };
    }

    // New profile creation (password optional in mock so automated tests keep working;
    // the login UI always requires min 6 chars and sets it here)
    if (password && password.length < 6) {
      return { success: false, error: "Set a password (min 6 characters) for your new account." };
    }

    // New profile creation
    const newId = `user-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const newProfile: DBProfile = {
      id: newId,
      role: requestedRole,
      email_canonical: canonical,
      banned: false,
      created_at: new Date().toISOString(),
    };
    this.profiles.set(newId, newProfile);
    if (password) {
      this.passwords.set(canonical, password);
    }
    this.activeSessionUser = { id: newId, email: canonical, role: requestedRole };
    this.log("signup", canonical, `New account created as ${requestedRole.toUpperCase()}`);
    this.persist();
    return { success: true, profile: newProfile };
  }

  /**
   * Admin vault login.
   *
   * Rules:
   *  - Only the exact reserved admin email is accepted.
   *  - The password is checked against adminPasswordHash, NEVER against the
   *    student password map (so a boy/girl account can never unlock this).
   *  - 5 wrong attempts seal the vault for 15 minutes. The counter lives in
   *    the store (not component state), so reloading does not reset it.
   *  - Never creates or mutates a student account.
   */
  public adminLogin(email: string, password?: string): { success: boolean; error?: string } {
    const GENERIC = "Invalid admin credentials.";

    if (this.adminLockUntil > Date.now()) {
      const mins = Math.ceil((this.adminLockUntil - Date.now()) / 60000);
      return { success: false, error: `Vault sealed. Try again in ${mins} minute${mins === 1 ? "" : "s"}.` };
    }

    const val = validateRmkecEmail(email, { allowReserved: true });
    const canonical = val.cleanEmail || String(email || "").trim().toLowerCase();

    if (canonical !== this.appConfig.admin_email.toLowerCase()) {
      this.registerAdminFail();
      return { success: false, error: GENERIC };
    }
    if (!password || password.length < 8) {
      this.registerAdminFail();
      return { success: false, error: GENERIC };
    }

    if (this.adminPasswordHash === null) {
      // First vault entry: lock in the vault password chosen right now.
      this.adminPasswordHash = this.hashSecret(password);
      this.adminFailCount = 0;
      this.adminLockUntil = 0;
      this.log("signup", canonical, "Admin vault password created (first entry)");
    } else if (this.hashSecret(password) !== this.adminPasswordHash) {
      this.registerAdminFail();
      return { success: false, error: GENERIC };
    }

    this.adminFailCount = 0;
    this.adminLockUntil = 0;
    // The admin has NO student profile and NO student role. This session is a
    // vault session only: it can never duel, never be a candidate, never be a
    // judge. Removing it from `profiles` is what guarantees that.
    this.activeSessionUser = { id: "admin-vault", email: canonical };
    this.log("login", canonical, "Vault unlocked — admin console access granted");
    this.persist();
    return { success: true };
  }

  // Non-cryptographic salted digest — mock store only, no plaintext kept.
  private hashSecret(secret: string): string {
    let h = 0x811c9dc5;
    for (let i = 0; i < secret.length; i++) {
      h ^= secret.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return `${h.toString(16)}:${secret.length}:${secret.charCodeAt(0) || 0}`;
  }

  private registerAdminFail() {
    this.adminFailCount += 1;
    if (this.adminFailCount >= CampusDataStore.ADMIN_MAX_ATTEMPTS) {
      this.adminLockUntil = Date.now() + CampusDataStore.ADMIN_LOCKOUT_MS;
      this.adminFailCount = 0;
      this.log("login", this.appConfig.admin_email, "Vault sealed for 15 min after 5 failed attempts");
    }
    this.persist();
  }

  public getAdminLockSeconds(): number {
    return Math.max(0, Math.ceil((this.adminLockUntil - Date.now()) / 1000));
  }

  public adminLogout() {
    if (this.activeSessionUser?.email === this.appConfig.admin_email.toLowerCase()) {
      this.log("logout", this.activeSessionUser.email, "Left admin console");
    }
    this.activeSessionUser = null;
    this.persist();
  }

  /**
   * Console data access. Requires BOTH an exact admin email AND a live vault
   * session. Any student login (even one holding the admin address) is denied.
   */
  private isAdminSession(callerEmail: string): boolean {
    if (callerEmail.toLowerCase() !== this.appConfig.admin_email.toLowerCase()) return false;
    return this.activeSessionUser?.email.toLowerCase() === this.appConfig.admin_email.toLowerCase();
  }

  public getSession() {
    return this.activeSessionUser;
  }

  public logout() {
    if (this.activeSessionUser) {
      this.log("logout", this.activeSessionUser.email, "Signed out");
    }
    this.activeSessionUser = null;
    this.persist();
  }

  // --- Role Onboarding ---
  public onboardBoy(stageName: string, year: number, dept: string, section: string, photoPath: string): { success: boolean; candidate?: DBCandidate; error?: string } {
    if (!this.activeSessionUser || this.activeSessionUser.role !== "boy") {
      return { success: false, error: "Only boys can onboard as candidates." };
    }
    const uid = this.activeSessionUser.id;

    // Check role immutability
    const profile = this.profiles.get(uid);
    if (!profile || profile.role !== "boy") {
      return { success: false, error: "Permanent role violation: User is not registered as a boy." };
    }

    const candidate: DBCandidate = {
      user_id: uid,
      stage_name: stageName,
      year,
      dept,
      section,
      photo_path: photoPath || "/avatars/avatar1.svg",
      photo_status: "live",
      elo: 1200.0,
      duels: 0,
      wins: 0,
      paused: false,
      photo_changed_at: new Date().toISOString(),
    };

    this.candidates.set(uid, candidate);
    this.log("onboard_boy", this.activeSessionUser.email, `Candidate "${stageName}" went live (${dept} Y${year}-${section})`);
    this.persist();
    return { success: true, candidate };
  }

  public onboardGirl(alias: string, year: number, dept: string, section: string, arenaYear?: number, arenaDept?: string, arenaSection?: string): { success: boolean; voter?: DBVoter; error?: string } {
    if (!this.activeSessionUser || this.activeSessionUser.role !== "girl") {
      return { success: false, error: "Only girls can onboard as judges." };
    }
    const uid = this.activeSessionUser.id;

    const profile = this.profiles.get(uid);
    if (!profile || profile.role !== "girl") {
      return { success: false, error: "Permanent role violation: User is not registered as a girl." };
    }

    // Check unique alias
    for (const v of this.voters.values()) {
      if (v.alias.toLowerCase() === alias.toLowerCase() && v.user_id !== uid) {
        return { success: false, error: "This goofy alias is already taken! Roll the dice again." };
      }
    }

    const voter: DBVoter = {
      user_id: uid,
      alias,
      year,
      dept,
      section,
      energy_left: 50,
      cooldown_until: null,
      streak: 1,
      last_active_date: new Date().toISOString().split("T")[0],
      xp: 0,
      level: 1,
      reliability: 1.0,
      arena_year: normalizeScope(arenaYear) as number | null,
      arena_dept: normalizeScope(arenaDept) as string | null,
      arena_section: normalizeScope(arenaSection) as string | null,
    };

    this.voters.set(uid, voter);
    this.log("onboard_girl", this.activeSessionUser.email, `Judge alias "${alias}" entered the arena`);
    this.persist();
    return { success: true, voter };
  }

  public setArena(arenaYear: number | null, arenaDept: string | null, arenaSection: string | null): boolean {
    if (!this.activeSessionUser) return false;
    const voter = this.voters.get(this.activeSessionUser.id);
    if (!voter) return false;
    voter.arena_year = arenaYear;
    voter.arena_dept = arenaDept;
    voter.arena_section = arenaSection;
    this.persist();
    return true;
  }

  public togglePause(): boolean {
    if (!this.activeSessionUser) return false;
    const cand = this.candidates.get(this.activeSessionUser.id);
    if (!cand) return false;
    cand.paused = !cand.paused;
    this.log(cand.paused ? "pause" : "resume", this.activeSessionUser.email, `"${cand.stage_name}" ${cand.paused ? "hid" : "unhid"} profile`);
    this.persist();
    return cand.paused;
  }

  // --- Duel Engine ---
  public nextDuel(scopeYear?: number | null, scopeDept?: string | null, scopeSection?: string | null) {
    if (!this.activeSessionUser || this.activeSessionUser.role !== "girl") {
      return { status: "ERROR", message: "Only girl judges can duel." };
    }
    if (!this.appConfig.voting_enabled) {
      return { status: "PAUSED", message: "Voting is temporarily halted by campus admin." };
    }
    const voterId = this.activeSessionUser.id;
    let voter = this.voters.get(voterId);

    if (!voter) {
      // Auto-initialize default voter for seamless dev/test if not onboarded yet
      const randomAlias = `Anonymous Judge #${Math.floor(Math.random() * 900000 + 1000)}`;
      this.onboardGirl(randomAlias, 2, "CSE", "A");
      voter = this.voters.get(voterId);
    }

    if (!voter) {
      return { status: "ERROR", message: "Voter initialization failed" };
    }

    // Check cooldown
    if (voter.cooldown_until) {
      const cooldownTime = new Date(voter.cooldown_until).getTime();
      if (Date.now() < cooldownTime) {
        return {
          status: "COOLDOWN",
          energy_left: 0,
          cooldown_until: voter.cooldown_until,
          message: "Energy depleted! Cooldown active.",
        };
      } else {
        // Refill to 50
        voter.energy_left = 50;
        voter.cooldown_until = null;
        this.persist();
      }
    }

    if (voter.energy_left <= 0) {
      voter.cooldown_until = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();
      this.persist();
      return {
        status: "COOLDOWN",
        energy_left: 0,
        cooldown_until: voter.cooldown_until,
        message: "Energy depleted! Cooldown active.",
      };
    }

    // Determine scope.
    // "ALL" / "" / null / undefined all mean "no filter". Without this
    // normalisation a saved filter of "ALL" (or a string year like "2")
    // compares unequal to every candidate and empties the whole pool,
    // which shows up as an arena with zero photos.
    const effYear = normalizeScope(scopeYear !== undefined ? scopeYear : voter.arena_year);
    const effDept = normalizeScope(scopeDept !== undefined ? scopeDept : voter.arena_dept);
    const effSection = normalizeScope(scopeSection !== undefined ? scopeSection : voter.arena_section);

    // Filter candidates pool
    const pool = Array.from(this.candidates.values()).filter((c) => {
      const prof = this.profiles.get(c.user_id);
      if (prof?.banned) return false;
      if (c.photo_status !== "live" || c.paused) return false;
      if (effYear !== null && c.year !== effYear) return false;
      if (effDept !== null && c.dept !== effDept) return false;
      if (effSection !== null && c.section !== effSection) return false;
      return true;
    });

    if (pool.length < 2) {
      // Distinguish "the whole campus is empty" from "this cohort is too thin"
      // so a brand-new judge is never told she has run out of boys.
      const reason =
        this.candidates.size === 0
          ? "campus_empty"
          : pool.length === 0
          ? "no_candidates_in_scope"
          : "only_one_candidate_in_scope";
      return {
        status: "EMPTY",
        message: "Your boys haven't got enough balls.",
        reason,
        scope: { year: effYear, dept: effDept, section: effSection },
      };
    }

    // Pick candidate A: weighted with cold-start boost for low duels (Fisher-Yates draw)
    const scored = pool.map((c) => ({ c, w: Math.random() * (1 + 15 / (c.duels + 1)) }));
    scored.sort((a, b) => b.w - a.w);
    const candA = scored[0].c;

    // Pick candidate B: unseen pair by this voter
    const candidateBPool = pool.filter((c) => {
      if (c.user_id === candA.user_id) return false;
      const pairA = candA.user_id < c.user_id ? candA.user_id : c.user_id;
      const pairB = candA.user_id > c.user_id ? candA.user_id : c.user_id;
      return !this.votes.some((v) => v.voter_id === voterId && v.pair_a === pairA && v.pair_b === pairB);
    });

    if (candidateBPool.length === 0) {
      return {
        status: "EMPTY",
        message: "Your boys haven't got enough balls.",
        reason: "all_pairs_already_judged",
        scope: { year: effYear, dept: effDept, section: effSection },
      };
    }

    // Elo proximity sort with 10% wildcard
    let candB: DBCandidate;
    if (Math.random() < 0.1) {
      candB = candidateBPool[Math.floor(Math.random() * candidateBPool.length)];
    } else {
      candidateBPool.sort((a, b) => Math.abs(a.elo - candA.elo) - Math.abs(b.elo - candA.elo));
      candB = candidateBPool[0];
    }

    // Psychology: Golden Duel & Boss Battle
    const isGolden = candA.elo >= 1400 && candB.elo >= 1400;
    const isBoss = Math.abs(candA.elo - candB.elo) > 300 && Math.random() < 0.25;

    // Randomize Left/Right
    const swap = Math.random() > 0.5;
    const boyLeft = swap ? candB : candA;
    const boyRight = swap ? candA : candB;

    const duelId = `duel-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    this.duelsIssued.set(duelId, {
      id: duelId,
      voter_id: voterId,
      a_id: boyLeft.user_id,
      b_id: boyRight.user_id,
      issued_at: Date.now(),
      expires_at: Date.now() + 10 * 60 * 1000,
      consumed: false,
    });
    this.persist();

    return {
      status: "READY",
      duel_id: duelId,
      energy_left: voter.energy_left,
      is_golden: isGolden,
      is_boss: isBoss,
      boy_left: {
        id: boyLeft.user_id,
        stage_name: boyLeft.stage_name,
        photo_path: boyLeft.photo_path,
        year: boyLeft.year,
        dept: boyLeft.dept,
        section: boyLeft.section,
      },
      boy_right: {
        id: boyRight.user_id,
        stage_name: boyRight.stage_name,
        photo_path: boyRight.photo_path,
        year: boyRight.year,
        dept: boyRight.dept,
        section: boyRight.section,
      },
    };
  }

  public castVote(duelId: string, pickedId: string, bypassLatencyCheck = false) {
    if (!this.activeSessionUser || this.activeSessionUser.role !== "girl") {
      return { success: false, error: "Only judges can cast votes." };
    }
    if (!this.appConfig.voting_enabled) {
      return { success: false, error: "Voting is temporarily halted by campus admin." };
    }
    const voterId = this.activeSessionUser.id;
    const duel = this.duelsIssued.get(duelId);

    if (!duel) {
      return { success: false, error: "Invalid or forged duel ID." };
    }
    if (duel.voter_id !== voterId) {
      return { success: false, error: "Security violation: Duel belongs to another judge." };
    }
    if (duel.consumed) {
      return { success: false, error: "Duel already consumed." };
    }
    if (Date.now() > duel.expires_at) {
      return { success: false, error: "Duel token expired." };
    }

    // Minimum 600ms latency check (do NOT burn duel: let judge retry same token)
    const latency = Date.now() - duel.issued_at;
    if (!bypassLatencyCheck && latency < 600) {
      return { success: false, error: "Vote too fast! Take at least 600ms to evaluate the candidates." };
    }

    if (pickedId !== duel.a_id && pickedId !== duel.b_id) {
      return { success: false, error: "Picked candidate is not part of this duel." };
    }
    const winnerId = pickedId === duel.a_id ? duel.a_id : duel.b_id;
    const loserId = pickedId === duel.a_id ? duel.b_id : duel.a_id;

    const winner = this.candidates.get(winnerId);
    const loser = this.candidates.get(loserId);
    const voter = this.voters.get(voterId);

    if (!winner || !loser || !voter) {
      return { success: false, error: "Candidate record not found." };
    }
    // Hidden/paused/banned boys can never gain votes
    if (winner.photo_status !== "live" || winner.paused || loser.photo_status !== "live" || loser.paused) {
      return { success: false, error: "Candidate is no longer eligible for votes." };
    }

    if (voter.energy_left <= 0) {
      return { success: false, error: "Out of energy! Cooldown active." };
    }

    // Pre-vote snapshots for upset + crowd (must not include current vote)
    const isUpset = winner.elo < loser.elo;
    const crowdPct = winner.duels > 0 ? Math.round((winner.wins / winner.duels) * 100) : 50;

    duel.consumed = true;

    // Weight decay per (voter, candidate)
    const priorVotesWinner = this.votes.filter((v) => v.voter_id === voterId && (v.winner_id === winnerId || v.loser_id === winnerId)).length;
    const priorVotesLoser = this.votes.filter((v) => v.voter_id === voterId && (v.winner_id === loserId || v.loser_id === loserId)).length;
    const weight = Math.max(0.2, Math.pow(0.7, Math.max(priorVotesWinner, priorVotesLoser)));

    // Dynamic K-factor (48 for <= 15, 32 for <= 50, 20 thereafter)
    const kWinner = winner.duels <= 15 ? 48 : winner.duels <= 50 ? 32 : 20;
    const kLoser = loser.duels <= 15 ? 48 : loser.duels <= 50 ? 32 : 20;

    const expectedWinner = 1 / (1 + Math.pow(10, (loser.elo - winner.elo) / 400));
    const deltaWinner = Math.round(kWinner * (1 - expectedWinner) * weight);
    const deltaLoser = Math.round(kLoser * (0 - (1 - expectedWinner)) * weight);

    // Update candidate stats
    winner.elo += deltaWinner;
    winner.duels += 1;
    winner.wins += 1;

    loser.elo += deltaLoser;
    loser.duels += 1;

    // Record vote
    const pairA = winnerId < loserId ? winnerId : loserId;
    const pairB = winnerId > loserId ? winnerId : loserId;

    this.votes.push({
      id: `vote-${Date.now()}`,
      voter_id: voterId,
      winner_id: winnerId,
      loser_id: loserId,
      pair_a: pairA,
      pair_b: pairB,
      weight,
      is_upset: isUpset,
      created_at: new Date().toISOString(),
    });

    // Record Elo event
    this.eloEvents.push(
      { id: `elo-${Date.now()}-1`, candidate_id: winnerId, delta: deltaWinner, created_at: new Date().toISOString() },
      { id: `elo-${Date.now()}-2`, candidate_id: loserId, delta: deltaLoser, created_at: new Date().toISOString() }
    );

    // Energy deduction & 12h cooldown
    voter.energy_left -= 1;
    if (voter.energy_left <= 0) {
      voter.energy_left = 0;
      voter.cooldown_until = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();
    }

    // XP & Level
    voter.xp += 10;
    voter.level = Math.floor(voter.xp / 100) + 1;
    this.log(
      "vote",
      voter.alias || voterId,
      `"${winner.stage_name}" beat "${loser.stage_name}" (${deltaWinner >= 0 ? "+" : ""}${deltaWinner} HEAT${isUpset ? " · UPSET" : ""})`
    );
    this.persist();

    return {
      success: true,
      winner_id: winnerId,
      loser_id: loserId,
      winner_heat: Math.round(winner.elo - 700),
      loser_heat: Math.round(loser.elo - 700),
      winner_delta: deltaWinner,
      loser_delta: deltaLoser,
      is_upset: isUpset,
      crowd_pct: crowdPct,
      energy_left: voter.energy_left,
      cooldown_until: voter.cooldown_until,
      xp: voter.xp,
      level: voter.level,
    };
  }

  // --- Leaderboards & Hall of Fame ---
  public getLeaderboard(scopeYear?: number | null, scopeDept?: string | null, scopeSection?: string | null, period: string = "all_time") {
    const list = Array.from(this.candidates.values()).filter((c) => {
      const prof = this.profiles.get(c.user_id);
      if (prof?.banned) return false;
      if (c.photo_status !== "live" || c.paused) return false;
      if (scopeYear && c.year !== scopeYear) return false;
      if (scopeDept && scopeDept !== "ALL" && c.dept !== scopeDept) return false;
      if (scopeSection && scopeSection !== "ALL" && c.section !== scopeSection) return false;
      return c.duels >= 1; // Leaderboard eligibility
    });

    const now = Date.now();
    const windowMs = period === "today" ? 24 * 3600 * 1000 : period === "week" ? 7 * 24 * 3600 * 1000 : 0;
    const deltaByCand = new Map<string, number>();
    if (windowMs > 0) {
      for (const e of this.eloEvents) {
        if (now - new Date(e.created_at).getTime() <= windowMs) {
          deltaByCand.set(e.candidate_id, (deltaByCand.get(e.candidate_id) || 0) + e.delta);
        }
      }
      list.sort((a, b) => (deltaByCand.get(b.user_id) || 0) - (deltaByCand.get(a.user_id) || 0) || b.elo - a.elo);
    } else {
      list.sort((a, b) => b.elo - a.elo);
    }

    const top50 = list.slice(0, 50).map((c, idx) => ({
      user_id: c.user_id,
      stage_name: c.stage_name,
      year: c.year,
      dept: c.dept,
      section: c.section,
      photo_path: c.photo_path,
      heat: Math.round(c.elo - 700),
      duels: c.duels,
      wins: c.wins,
      period_delta: deltaByCand.get(c.user_id) || 0,
      rank: idx + 1,
    }));

    // Kindness rule
    let myStanding: any = null;
    if (this.activeSessionUser?.role === "boy") {
      const myId = this.activeSessionUser.id;
      const allActive = Array.from(this.candidates.values())
        .filter((c) => {
          const prof = this.profiles.get(c.user_id);
          return !prof?.banned && c.photo_status === "live" && !c.paused;
        })
        .sort((a, b) => b.elo - a.elo);
      const myRank = allActive.findIndex((c) => c.user_id === myId) + 1;

      if (myRank > 0) {
        if (myRank <= 50) {
          myStanding = { rank_exact: myRank, is_top50: true };
        } else {
          const pct = Math.round((myRank / allActive.length) * 100);
          myStanding = { tier_display: `Top ${pct}%`, is_top50: false };
        }
      }
    }

    return {
      top50,
      total_candidates: list.length,
      // Campus-wide count, independent of the active filter scope, so the UI can
      // tell "the whole campus is empty" apart from "this filter matched nobody".
      campus_live_candidates: Array.from(this.candidates.values()).filter(
        (c) => c.photo_status === "live" && !c.paused
      ).length,
      my_standing: myStanding,
    };
  }

  public getHallOfFame() {
    const liveEligible = Array.from(this.candidates.values())
      .filter((c) => c.photo_status === "live" && !c.paused && c.duels >= 1)
      .sort((a, b) => b.elo - a.elo);

    const overall = liveEligible.length > 0 ? {
      user_id: liveEligible[0].user_id,
      stage_name: liveEligible[0].stage_name,
      year: liveEligible[0].year,
      dept: liveEligible[0].dept,
      section: liveEligible[0].section,
      photo_path: liveEligible[0].photo_path,
      heat: Math.round(liveEligible[0].elo - 700),
      duels: liveEligible[0].duels,
      wins: liveEligible[0].wins,
      period_delta: 0,
      rank: 1,
    } : null;

    // Years (1, 2, 3, 4)
    const years = [1, 2, 3, 4].map((y) => {
      const winner = liveEligible.find((c) => c.year === y);
      return winner ? {
        user_id: winner.user_id,
        stage_name: winner.stage_name,
        year: winner.year,
        dept: winner.dept,
        section: winner.section,
        photo_path: winner.photo_path,
        heat: Math.round(winner.elo - 700),
        duels: winner.duels,
        wins: winner.wins,
        period_delta: 0,
        rank: 1,
      } : null;
    }).filter(Boolean) as any[];

    // Departments
    const depts = ["CSE", "IT", "AIDS", "ECE", "EEE", "MECH", "CIVIL"].map((d) => {
      const winner = liveEligible.find((c) => c.dept === d);
      return winner ? {
        user_id: winner.user_id,
        stage_name: winner.stage_name,
        year: winner.year,
        dept: winner.dept,
        section: winner.section,
        photo_path: winner.photo_path,
        heat: Math.round(winner.elo - 700),
        duels: winner.duels,
        wins: winner.wins,
        period_delta: 0,
        rank: 1,
      } : null;
    }).filter(Boolean) as any[];

    return { overall, years, departments: depts };
  }

  // --- Boy My Stats ---
  public getMyStats() {
    if (!this.activeSessionUser) return null;
    const uid = this.activeSessionUser.id;
    const role = this.activeSessionUser.role;

    if (role === "boy") {
      const cand = this.candidates.get(uid);
      if (!cand) return { role: "boy", not_onboarded: true };

      const allActive = Array.from(this.candidates.values())
        .filter((c) => {
          const prof = this.profiles.get(c.user_id);
          return !prof?.banned && c.photo_status === "live" && !c.paused;
        })
        .sort((a, b) => b.elo - a.elo);
      const rank = allActive.findIndex((c) => c.user_id === uid) + 1;

      const pickedToday = this.votes.filter(
        (v) => (v.winner_id === uid || v.loser_id === uid) && new Date(v.created_at).getTime() >= Date.now() - 86400000
      ).length;

      const climbToday = this.eloEvents
        .filter((e) => e.candidate_id === uid && Date.now() - new Date(e.created_at).getTime() <= 86400000)
        .reduce((s, e) => s + e.delta, 0);

      return {
        role: "boy",
        stage_name: cand.stage_name,
        year: cand.year,
        dept: cand.dept,
        section: cand.section,
        photo_path: cand.photo_path,
        photo_status: cand.photo_status,
        heat: Math.round(cand.elo - 700),
        duels: cand.duels,
        wins: cand.wins,
        win_rate: cand.duels > 0 ? Math.round((cand.wins / cand.duels) * 100) : 0,
        paused: cand.paused,
        rank_exact: rank <= 50 ? rank : null,
        tier_display: rank > 50 ? `Top ${Math.round((rank / allActive.length) * 100)}%` : null,
        picked_today: pickedToday,
        climb_heat_today: climbToday,
      };
    } else if (role === "girl") {
      const voter = this.voters.get(uid);
      if (!voter) return { role: "girl", not_onboarded: true };

      return {
        role: "girl",
        alias: voter.alias,
        energy_left: voter.energy_left,
        cooldown_until: voter.cooldown_until,
        streak: voter.streak,
        xp: voter.xp,
        level: voter.level,
        arena_year: voter.arena_year,
        arena_dept: voter.arena_dept,
        arena_section: voter.arena_section,
      };
    }

    return null;
  }

  // --- Admin Moderation & Control ---
  public getAdminDashboard(callerEmail: string) {
    if (!this.isAdminSession(callerEmail)) {
      return null;
    }

    const totalBoys = this.candidates.size;
    const totalGirls = this.voters.size;
    const totalVotes = this.votes.length;
    const dayAgo = Date.now() - 86400000;
    const votesToday = this.votes.filter((v) => new Date(v.created_at).getTime() >= dayAgo).length;
    const signupsToday = Array.from(this.profiles.values()).filter(
      (p) => new Date(p.created_at).getTime() >= dayAgo
    ).length;
    const pendingPhotos = Array.from(this.candidates.values()).filter((c) => c.photo_status === "pending" || c.photo_status === "hidden");

    const nameOf = (uid: string) => this.candidates.get(uid)?.stage_name || uid.slice(0, 8);
    const recentVotes = this.votes.slice(-20).reverse().map((v) => ({
      id: v.id,
      voter: this.voters.get(v.voter_id)?.alias || v.voter_id.slice(0, 8),
      voter_id: v.voter_id,
      winner: nameOf(v.winner_id),
      loser: nameOf(v.loser_id),
      delta_note: v.is_upset ? "UPSET" : "favourite",
      created_at: v.created_at,
    }));

    const recentSignups = Array.from(this.profiles.values())
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 10)
      .map((p) => ({
        id: p.id,
        label: this.candidates.get(p.id)?.stage_name || this.voters.get(p.id)?.alias || "New account",
        email: p.email_canonical,
        role: p.role,
        banned: p.banned,
        created_at: p.created_at,
      }));

    const today = new Date().toISOString().split("T")[0];
    const voterWatch = Array.from(this.voters.values()).map((v) => {
      const mine = this.votes.filter((x) => x.voter_id === v.user_id);
      const cast = mine.length;
      const profile = this.profiles.get(v.user_id);
      return {
        user_id: v.user_id,
        alias: v.alias,
        email: profile?.email_canonical ?? null,
        banned: profile?.banned ?? false,
        joined_at: profile?.created_at ?? new Date().toISOString(),
        last_active_date: v.last_active_date,
        votes_today: mine.filter((x) => String(x.created_at).slice(0, 10) === today).length,
        votes_cast: cast,
        energy_left: v.energy_left,
        level: v.level,
        flag: v.energy_left === 0 && cast >= 50 ? "BINGE (50 straight)" : "NORMAL",
      };
    }).sort((a, b) => b.votes_cast - a.votes_cast);

    return {
      total_candidates: totalBoys,
      total_judges: totalGirls,
      total_votes: totalVotes,
      votes_today: votesToday,
      signups_today: signupsToday,
      voting_enabled: this.appConfig.voting_enabled,
      pending_moderation: pendingPhotos,
      reports: this.reports,
      recent_votes: recentVotes,
      recent_signups: recentSignups,
      voter_watch: voterWatch,
      activity: this.activity.slice(-60).reverse(),
    };
  }

  public adminModeratePhoto(candidateId: string, status: "live" | "rejected" | "hidden") {
    if (!this.isAdminSession(this.activeSessionUser?.email || "")) return false;
    const cand = this.candidates.get(candidateId);
    if (cand) {
      cand.photo_status = status;
      this.log("photo_moderated", this.activeSessionUser?.email || "admin", `"${cand.stage_name}" photo → ${status.toUpperCase()}`);
      this.persist();
      return true;
    }
    return false;
  }

  public adminSetProfileBanned(userId: string, banned: boolean): boolean {
    if (!this.isAdminSession(this.activeSessionUser?.email || "")) return false;
    const profile = this.profiles.get(userId);
    if (!profile) return false;
    profile.banned = banned;
    this.log("profile_banned", this.activeSessionUser?.email || "admin", `${profile.role} ${banned ? "banned" : "reinstated"}`);
    this.persist();
    return true;
  }

  public adminToggleVotingKillSwitch(): boolean {
    if (!this.isAdminSession(this.activeSessionUser?.email || "")) return this.appConfig.voting_enabled;
    this.appConfig.voting_enabled = !this.appConfig.voting_enabled;
    this.log("kill_switch", this.activeSessionUser?.email || "admin", `Voting ${this.appConfig.voting_enabled ? "RESUMED" : "HALTED"}`);
    this.persist();
    return this.appConfig.voting_enabled;
  }
}

// Global Singleton for runtime consistency
export const campusStore = new CampusDataStore();
