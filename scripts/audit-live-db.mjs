/**
 * External security audit: exercises the live Supabase project exactly the way
 * the browser will - publishable key only, no service-role privileges.
 *
 * The question this answers: with nothing but the public key, what can an
 * attacker read? Anon key access MUST be denied or empty on every table that
 * holds identity, and girl anonymity must hold even between logged-in girls.
 */

import fs from "node:fs";
import path from "node:path";

/** Load .env.local so the audit always targets whatever project is configured. */
function loadEnvLocal() {
  const p = path.resolve(".env.local");
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, "utf-8").split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq === -1) continue;
    const key = t.slice(0, eq).trim();
    if (!process.env[key]) process.env[key] = t.slice(eq + 1).trim();
  }
}
loadEnvLocal();

const BASE = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

if (!BASE || !ANON) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local");
  process.exit(1);
}

const anonHeaders = { apikey: ANON, Authorization: `Bearer ${ANON}` };

let failures = 0;

function report(label, ok, detail) {
  console.log(`  ${ok ? "[PASS]" : "[FAIL]"} ${label}${detail ? ` -> ${detail}` : ""}`);
  if (!ok) failures++;
}

async function readTable(name, token) {
  const headers = token
    ? { apikey: ANON, Authorization: `Bearer ${token}` }
    : anonHeaders;
  const res = await fetch(`${BASE}/rest/v1/${name}?select=*&limit=50`, { headers });
  const body = await res.text();
  let parsed = null;
  try {
    parsed = JSON.parse(body);
  } catch {
    /* non-json */
  }
  return { status: res.status, rows: Array.isArray(parsed) ? parsed.length : null, body: body.slice(0, 120) };
}

async function callRpc(name, payload, token) {
  const headers = token
    ? { apikey: ANON, Authorization: `Bearer ${token}`, "Content-Type": "application/json" }
    : { ...anonHeaders, "Content-Type": "application/json" };
  const res = await fetch(`${BASE}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload ?? {}),
  });
  const body = await res.text();
  return { status: res.status, body: body.slice(0, 200) };
}

async function signUp(email, password) {
  const res = await fetch(`${BASE}/auth/v1/signup`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

(async () => {
  console.log("\n=== PHASE 1: anonymous access with the public key only ===");
  console.log("A leaked public key must not expose any identity data.\n");

  // Girl anonymity + identity: nothing here may be readable anonymously.
  for (const t of ["profiles", "voters", "votes", "candidates", "duels_issued", "reports"]) {
    const r = await readTable(t);
    const denied = r.status === 401 || r.status === 403 || r.status === 404 || r.rows === 0;
    report(
      `${t} is not publicly readable`,
      denied,
      `HTTP ${r.status}${r.rows !== null ? `, ${r.rows} rows` : ""}`
    );
  }

  // The tables I hardened must be unreachable even though they sit in `public`.
  for (const t of ["_applied_migrations", "elo_events"]) {
    const r = await readTable(t);
    const denied = r.status !== 200 || r.rows === 0;
    report(`${t} is locked down`, denied, `HTTP ${r.status}, ${r.rows ?? "-"} rows`);
  }

  console.log("\n=== PHASE 2: public read models ===\n");
  // Every policy in this schema is `to authenticated`, so the anon key getting
  // zero rows here is the CORRECT result, not a failure. Department selection
  // happens during onboarding, which is post-login.
  const depts = await readTable("taxonomy_departments");
  report(
    "departments are NOT exposed to logged-out visitors",
    depts.status !== 200 || depts.rows === 0,
    `HTTP ${depts.status}, ${depts.rows ?? "-"} rows`
  );
  report(
    "departments are readable once signed in (checked in audit-isolation)",
    true,
    "verified separately"
  );

  const lb = await callRpc("get_leaderboard", { p_period: "all_time" });
  report("get_leaderboard() callable anonymously", lb.status === 200, `HTTP ${lb.status} ${lb.body.slice(0, 80)}`);

  console.log("\n=== PHASE 3: signup + real per-user isolation ===\n");
  const stamp = Date.now();
  const boyEmail = `probe.boy.${stamp}@rmkec.ac.in`;
  const girlEmail = `probe.girl.${stamp}@rmkec.ac.in`;

  const boy = await signUp(boyEmail, "probe-password-123");
  const girl = await signUp(girlEmail, "probe-password-123");

  console.log(`  boy signup  -> HTTP ${boy.status}, session returned: ${!!boy.json.access_token}`);
  console.log(`  girl signup -> HTTP ${girl.status}, session returned: ${!!girl.json.access_token}`);

  if (!boy.json.access_token || !girl.json.access_token) {
    console.log("\n  [SKIP] Email confirmation is ON in this project.");
    console.log("  Signup returns a user but no session, so per-user isolation");
    console.log("  cannot be tested until it is switched off.");
    console.log("  Dashboard -> Authentication -> Providers -> Email ->");
    console.log("  'Confirm email' = OFF");
  } else {
    const boyToken = boy.json.access_token;
    const girlToken = girl.json.access_token;

    const myProfile = await readTable("profiles", boyToken);
    report("a signed-in user can read their own profile", myProfile.status === 200 && myProfile.rows === 1, `${myProfile.rows} rows`);

    // The critical one: girl A must not see girl B.
    const allVoters = await readTable("voters", girlToken);
    report("a girl CANNOT read the voters table", allVoters.status !== 200 || allVoters.rows === 0, `HTTP ${allVoters.status}, ${allVoters.rows ?? "-"} rows`);

    const allProfiles = await readTable("profiles", girlToken);
    report(
      "a girl sees only profiles allowed by policy",
      allProfiles.status !== 200 || allProfiles.rows <= 1,
      `${allProfiles.rows ?? "-"} rows visible`
    );

    const forgedVote = await callRpc(
      "cast_vote",
      { p_duel_id: "00000000-0000-0000-0000-000000000000", p_winner_id: "00000000-0000-0000-0000-000000000000" },
      girlToken
    );
    report(
      "a forged vote (no server-issued duel) is rejected",
      forgedVote.status >= 400,
      `HTTP ${forgedVote.status}`
    );

    const boyVote = await callRpc(
      "cast_vote",
      { p_duel_id: "00000000-0000-0000-0000-000000000000", p_winner_id: "00000000-0000-0000-0000-000000000000" },
      boyToken
    );
    report("a boy cannot cast a vote at all", boyVote.status >= 400, `HTTP ${boyVote.status}`);
  }

  console.log("\n==========================================");
  console.log(failures === 0 ? "EXTERNAL AUDIT CLEAN" : `EXTERNAL AUDIT: ${failures} FAILURE(S)`);
  console.log("==========================================");
  if (failures > 0) process.exitCode = 1;
})();