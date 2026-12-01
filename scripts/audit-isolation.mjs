/**
 * END-TO-END AUDIT against the live Supabase database.
 *
 * Exercises the real product loop through the real RPCs, using only the public
 * API key, exactly as the deployed browser will:
 *
 *   boy signs up -> onboards -> gets approved -> appears in the arena
 *   girl signs up -> onboards -> receives a duel -> votes -> Elo moves
 *   the same girl is re-tested for anonymity against a second girl
 *   the vote kill-switch is proven to stop duels
 *   the admin address is proven to grant nothing without the vault
 *
 * The Postgres superuser connection is used only to (a) create the test
 * accounts, since the email signup endpoint is rate limited, and (b) approve
 * candidate photos, standing in for the admin action that has no RPC yet.
 */

import fs from "fs";
import path from "path";
import { Client } from "pg";
import bcrypt from "bcryptjs";

const PASSWORD = "audit-password-123";
const ADMIN_EMAIL = "admin@rmkec.ac.in";
const INSTANCE_ID = "00000000-0000-0000-0000-000000000000";

function loadEnvLocal() {
  for (const line of fs.readFileSync(path.resolve(".env.local"), "utf-8").split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq === -1) continue;
    if (!process.env[t.slice(0, eq).trim()]) process.env[t.slice(0, eq).trim()] = t.slice(eq + 1).trim();
  }
}
loadEnvLocal();

// Target whatever project .env.local points at - never a hardcoded ref.
const BASE = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!BASE || !ANON) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local");
  process.exit(1);
}

let failures = 0;
function report(label, ok, detail) {
  console.log(`  ${ok ? "[PASS]" : "[FAIL]"} ${label}${detail ? ` -> ${detail}` : ""}`);
  if (!ok) failures++;
}

async function authed(token, table, query = "select=*&limit=200") {
  const res = await fetch(`${BASE}/rest/v1/${table}?${query}`, {
    headers: { apikey: ANON, Authorization: `Bearer ${token}` },
  });
  const body = await res.text();
  let rows = null;
  try {
    const p = JSON.parse(body);
    rows = Array.isArray(p) ? p : null;
  } catch {
    /* non-json */
  }
  return { status: res.status, rows };
}

/** Insert a row through PostgREST so the table's own RLS policy is exercised. */
async function insertRow(token, table, row) {
  // Deliberately no `return=representation`: we only care whether the row is
  // accepted by the table's own RLS policy, not what comes back.
  const headers = { apikey: ANON, "Content-Type": "application/json" };
  // A logged-out visitor sends only the public key - no Bearer at all.
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}/rest/v1/${table}`, {
    method: "POST",
    headers,
    body: JSON.stringify(row),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not json */
  }
  return { status: res.status, text, json };
}

async function rpc(name, payload, token) {
  const res = await fetch(`${BASE}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      apikey: ANON,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload ?? {}),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not json */
  }
  return { status: res.status, text, json };
}

async function signIn(email, password) {
  const res = await fetch(`${BASE}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  return res.json().catch(() => ({}));
}

/**
 * Creates a confirmed, loginable account directly in auth.users.
 * The empty-string token columns matter: GoTrue's schema load fails when they
 * are NULL.
 */
async function createAccount(db, email) {
  await db.query(`delete from auth.users where email = $1`, [email]);
  const { rows } = await db.query(
    `insert into auth.users
       (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
        confirmation_token, confirmation_sent_at, recovery_token,
        email_change_token_new, email_change, raw_app_meta_data, raw_user_meta_data,
        created_at, updated_at, is_sso_user, is_anonymous)
     values ($1, gen_random_uuid(), 'authenticated', 'authenticated', $2, $3, now(),
             '', now(), '', '', '', '{"provider":"email","providers":["email"]}'::jsonb,
             '{}'::jsonb, now(), now(), false, false)
     returning id`,
    [INSTANCE_ID, email, bcrypt.hashSync(PASSWORD, 10)]
  );
  const id = rows[0].id;
  await db.query(
    `insert into auth.identities
       (id, user_id, provider, provider_id, identity_data,
        last_sign_in_at, created_at, updated_at)
     values (gen_random_uuid(), $1::uuid, 'email', $1::text,
             jsonb_build_object('sub',$1::text,'email',$2::text,
                                'email_verified',true,'phone_verified',false),
             now(), now(), now())`,
    [id, email]
  );
  return id;
}

(async () => {
  const db = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await db.connect();

  // This audit is built for a scratch database: it creates its own accounts and
  // removes the reserved admin address as "stale". Point it at a live campus
  // database and it would delete the real admin and then fail the final
  // "database is back to empty" check. Refuse unless explicitly forced.
  const { rows: live } = await db.query(
    `select
       (select count(*)::int from candidates) as candidates,
       (select count(*)::int from auth.users
         where email not like 'audit.%' and email not like 'shape.%'
           and email not like 'iso.%' and email not like 'probe.%'
           and email not like 'sqlprobe.%'
           and email <> 'admin@rmkec.ac.in') as other_users`
  );
  if ((live[0].candidates > 0 || live[0].other_users > 0) && process.env.FORCE_E2E !== "1") {
    console.error(
      `\nRefusing to run against a populated database:\n` +
      `  ${live[0].candidates} candidate(s), ${live[0].other_users} non-test user(s)\n\n` +
      `This audit deletes the reserved admin address and asserts an empty database.\n` +
      `Run it against a scratch Supabase project, or set FORCE_E2E=1 if you truly mean it.\n`
    );
    await db.end();
    process.exit(2);
  }

  // Everything created from here on belongs to this run, so the cleanup at the
  // end can be exact. Anything older is debris from an earlier run.
  const runStartedAt = new Date().toISOString();
  await db.query(`delete from admin_audit_logs where created_at < $1::timestamptz`, [runStartedAt]);

  const stamp = Date.now();
  const emails = {
    boy1: `audit.boy1.${stamp}@rmkec.ac.in`,
    boy2: `audit.boy2.${stamp}@rmkec.ac.in`,
    girlA: `audit.girlA.${stamp}@rmkec.ac.in`,
    girlB: `audit.girlB.${stamp}@rmkec.ac.in`,
    girlC: `audit.girlC.${stamp}@rmkec.ac.in`,
    // Two accounts whose roster role is the opposite of what they will attempt.
    probeBoy: `audit.probe.boy.${stamp}@rmkec.ac.in`,
    probeGirl: `audit.probe.girl.${stamp}@rmkec.ac.in`,
  };

  console.log("=== creating accounts ===\n");
  // Clear anything a previously crashed run left behind, including its app rows,
  // so counts like "exactly one vote exists" are meaningful.
  const { rows: stale } = await db.query(
    `select id from auth.users where email like 'audit.%' or email like 'shape.%' or email like 'iso.%' or email like 'probe.%' or email like 'sqlprobe.%' or email = 'admin@rmkec.ac.in'`
  );
  const staleIds = stale.map((r) => r.id);
  await db.query(
    `delete from public.student_roster
      where email like 'audit.%' or email like 'shape.%' or email like 'iso.%'
         or email like 'probe.%' or email like 'sqlprobe.%'`
  );
  if (staleIds.length) {
    await db.query(`delete from auth.sessions where user_id = any($1)`, [staleIds]);
    await db.query(`delete from auth.users where id = any($1)`, [staleIds]);
    await db.query(`delete from voters where user_id = any($1)`, [staleIds]);
    await db.query(`delete from candidates where user_id = any($1)`, [staleIds]);
    await db.query(`delete from profiles where id = any($1)`, [staleIds]);
    await db.query(
      `delete from storage.objects
       where bucket_id = 'candidate-photos'
         and (storage.foldername(name))[2] = any($1::text[])`,
      [staleIds.map(String)]
    );
    console.log(`  cleaned ${staleIds.length} account(s) from earlier runs`);
  }

  const ids = {};
  for (const [key, email] of Object.entries(emails)) {
    ids[key] = await createAccount(db, email);
    console.log(`  ${key.padEnd(6)} ${email}`);
  }

  const sessions = {};
  for (const [key, email] of Object.entries(emails)) {
    sessions[key] = await signIn(email, PASSWORD);
    if (!sessions[key].access_token) {
      console.log(`  [FAIL] could not sign in ${key}: ${sessions[key].error_description || sessions[key].msg}`);
      failures++;
    }
  }
  if (failures > 0) {
    await db.end();
    process.exit(1);
  }
  console.log("  all seven sessions issued\n");

  // Roster rows for the two probes. The other audit accounts stay off the
  // roster on purpose, which also proves unlisted students are not blocked.
  await db.query(
    `insert into public.student_roster (email, gender) values ($1, 'girl'), ($2, 'boy')
     on conflict (email) do update set gender = excluded.gender`,
    [emails.probeBoy, emails.probeGirl]
  );

  const allIds = Object.values(ids);

  // --- 1. Onboarding through the real RPCs --------------------------------
  console.log("=== 1. onboarding ===\n");
  const b1 = await rpc("onboard_boy", { p_stage_name: "Boy One", p_year: 3, p_dept: "CSE", p_section: "A", p_photo_path: "candidates/a/1.webp" }, sessions.boy1.access_token);
  report("boy 1 onboards via onboard_boy", b1.status === 200 && b1.json?.success === true, `HTTP ${b1.status} ${b1.text.slice(0, 80)}`);

  const b2 = await rpc("onboard_boy", { p_stage_name: "Boy Two", p_year: 3, p_dept: "CSE", p_section: "A", p_photo_path: "candidates/b/1.webp" }, sessions.boy2.access_token);
  report("boy 2 onboards via onboard_boy", b2.status === 200 && b2.json?.success === true, `HTTP ${b2.status}`);

  const gA = await rpc("onboard_girl", { p_alias: "judgeA", p_year: 3, p_dept: "CSE", p_section: "A" }, sessions.girlA.access_token);
  report("girl A onboards via onboard_girl", gA.status === 200 && gA.json?.success === true, `HTTP ${gA.status}`);

  const gB = await rpc("onboard_girl", { p_alias: "SECRET-ALIAS-B", p_year: 3, p_dept: "CSE", p_section: "A" }, sessions.girlB.access_token);
  report("girl B onboards via onboard_girl", gB.status === 200 && gB.json?.success === true, `HTTP ${gB.status}`);

  const gC = await rpc("onboard_girl", { p_alias: "judgeC", p_year: 2, p_dept: "ECE", p_section: "B" }, sessions.girlC.access_token);
  report("girl C onboards via onboard_girl", gC.status === 200 && gC.json?.success === true, `HTTP ${gC.status}`);

  // --- 1b. The roster decides the role -----------------------------------
  console.log("\n=== 1b. gender/role consistency ===\n");
  const probeExpected = await rpc("my_expected_role", {}, sessions.probeBoy.access_token);
  report(
    "a signed-in student can read only their own expected role",
    probeExpected.status === 200 && probeExpected.json === "girl",
    `HTTP ${probeExpected.status} ${JSON.stringify(probeExpected.json)}`
  );

  const probeWrong = await rpc(
    "onboard_boy",
    { p_stage_name: "Roster Probe", p_year: 1, p_dept: "CSE", p_section: "A", p_photo_path: "candidates/probe/1.webp" },
    sessions.probeBoy.access_token
  );
  report(
    "a student listed as a girl cannot onboard as a boy",
    probeWrong.status >= 400 && probeWrong.text.includes("Don't fuck around you are a girl"),
    `HTTP ${probeWrong.status} ${probeWrong.text.slice(0, 90)}`
  );

  const probeWrongGirl = await rpc(
    "onboard_girl",
    { p_alias: "rosterProbe", p_year: 1, p_dept: "CSE", p_section: "A" },
    sessions.probeGirl.access_token
  );
  report(
    "a student listed as a boy cannot onboard as a girl",
    probeWrongGirl.status >= 400 && probeWrongGirl.text.includes("Don't fuck around you are a boy"),
    `HTTP ${probeWrongGirl.status} ${probeWrongGirl.text.slice(0, 90)}`
  );

  const probeRight = await rpc(
    "onboard_girl",
    { p_alias: "rosterProbe", p_year: 1, p_dept: "CSE", p_section: "A" },
    sessions.probeBoy.access_token
  );
  report(
    "the matching role is still allowed",
    probeRight.status === 200 && probeRight.json?.success === true,
    `HTTP ${probeRight.status}`
  );
  // Remove the probe's judge row so the counts below stay meaningful.
  await db.query(`delete from voters where user_id = $1`, [ids.probeBoy]);
  await db.query(`delete from profiles where id = $1`, [ids.probeBoy]);

  // --- 2. Role immutability ----------------------------------------------
  console.log("\n=== 2. role immutability ===\n");
  const boyAsGirl = await rpc("onboard_girl", { p_alias: "sneaky", p_year: 1, p_dept: "ECE", p_section: "B" }, sessions.boy1.access_token);
  report("a boy cannot re-onboard as a girl", boyAsGirl.status >= 400, `HTTP ${boyAsGirl.status} ${boyAsGirl.text.slice(0, 90)}`);

  const girlAsBoy = await rpc("onboard_boy", { p_stage_name: "sneaky", p_year: 1, p_dept: "ECE", p_section: "B", p_photo_path: "x.webp" }, sessions.girlA.access_token);
  report("a girl cannot onboard as a candidate", girlAsBoy.status >= 400, `HTTP ${girlAsBoy.status} ${girlAsBoy.text.slice(0, 90)}`);

  // --- 3. Photo approval gate --------------------------------------------
  console.log("\n=== 3. unapproved candidates stay out of the arena ===\n");
  const arenaBefore = await rpc("next_duel", {}, sessions.girlA.access_token);
  report(
    "pending candidates are not duellable",
    arenaBefore.status === 200 && String(arenaBefore.json?.status).toUpperCase() === "EMPTY",
    `status=${arenaBefore.json?.status} reason=${arenaBefore.json?.reason ?? "-"}`
  );

  // Approve both, standing in for the missing admin RPC.
  await db.query(`update candidates set photo_status = 'live' where user_id = any($1)`, [[ids.boy1, ids.boy2]]);

  // --- 3b. Judges can actually mint photo URLs ---------------------------
  // Regression: the storage SELECT policy used to join `profiles`, which RLS
  // filters down to "own row or admin". Every judge therefore got a denial,
  // the arena silently fell back to bundled avatars, and nothing failed loudly.
  // Photo visibility must be decided by the data, not by the caller's ability
  // to read the profiles table.
  console.log("\n=== 3b. judges can sign live photos ===\n");
  const livePhotoPath = `candidates/${ids.boy1}/audit.webp`;
  const upload = await fetch(`${BASE}/storage/v1/object/candidate-photos/${livePhotoPath}`, {
    method: "POST",
    headers: {
      apikey: ANON,
      Authorization: `Bearer ${sessions.boy1.access_token}`,
      "Content-Type": "image/webp",
      "x-upsert": "true",
    },
    body: Buffer.from("audit-photo"),
  });
  report("a boy can upload into his own folder", upload.status === 200, `HTTP ${upload.status}`);

  const signLive = await fetch(`${BASE}/storage/v1/object/sign/candidate-photos`, {
    method: "POST",
    headers: {
      apikey: ANON,
      Authorization: `Bearer ${sessions.girlA.access_token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ expiresIn: 60, paths: [livePhotoPath] }),
  });
  const signLiveJson = await signLive.json().catch(() => []);
  const liveEntry = Array.isArray(signLiveJson) ? signLiveJson[0] : null;
  report(
    "a judge can mint a signed URL for a live photo",
    !!liveEntry?.signedURL,
    liveEntry?.error ?? "signed"
  );

  const arenaAfter = await rpc("next_duel", {}, sessions.girlA.access_token);
  report(
    "approved candidates produce a real duel",
    arenaAfter.status === 200 && arenaAfter.json?.status === "READY",
    `status=${arenaAfter.json?.status}`
  );

  // --- 4. The duel and the vote ------------------------------------------
  console.log("\n=== 4. voting ===\n");
  const duel = arenaAfter.json ?? {};
  console.log(`  duel_id:  ${duel.duel_id}`);
  console.log(`  left:     ${duel.boy_left?.stage_name} (${duel.boy_left?.id})`);
  console.log(`  right:    ${duel.boy_right?.stage_name} (${duel.boy_right?.id})`);
  console.log(`  golden:   ${duel.is_golden}  boss: ${duel.is_boss}  energy: ${duel.energy_left}`);

  const winnerId = duel.boy_left?.id;
  const loserId = duel.boy_right?.id;
  report("duel carries both candidates", !!winnerId && !!loserId, `left=${winnerId} right=${loserId}`);
  report("duel contains two different boys", winnerId !== loserId, `${winnerId} vs ${loserId}`);

  const { rows: beforeElo } = await db.query(
    `select user_id, elo, duels, wins from candidates where user_id = any($1)`,
    [[ids.boy1, ids.boy2]]
  );
  const eloBefore = Object.fromEntries(beforeElo.map((r) => [r.user_id, Number(r.elo)]));

  const { rows: energyBefore } = await db.query(
    `select energy_left, xp, level, streak from voters where user_id = $1`,
    [ids.girlA]
  );
  report("the judge starts with the full 50 energy", energyBefore[0].energy_left === 50, `energy_left=${energyBefore[0].energy_left}`);
  report("a fresh judge is level 1 with 0 xp", energyBefore[0].xp === 0 && energyBefore[0].level === 1, `xp=${energyBefore[0].xp} level=${energyBefore[0].level}`);

  const forged = await rpc("cast_vote", { p_duel_id: "00000000-0000-0000-0000-000000000000", p_picked_id: winnerId }, sessions.girlA.access_token);
  report("a forged duel_id is rejected", forged.status >= 400, `HTTP ${forged.status}`);

  const vote = await rpc("cast_vote", { p_duel_id: duel.duel_id, p_picked_id: winnerId }, sessions.girlA.access_token);
  report("a real vote is accepted", vote.status === 200 && vote.json?.success === true, `HTTP ${vote.status} ${vote.text.slice(0, 90)}`);

  const replay = await rpc("cast_vote", { p_duel_id: duel.duel_id, p_picked_id: loserId }, sessions.girlA.access_token);
  report("the same duel cannot be voted twice", replay.status >= 400, `HTTP ${replay.status} ${replay.text.slice(0, 70)}`);

  const boyVote = await rpc("cast_vote", { p_duel_id: duel.duel_id, p_picked_id: winnerId }, sessions.boy1.access_token);
  report("a boy cannot vote at all", boyVote.status >= 400, `HTTP ${boyVote.status}`);

  const { rows: afterElo } = await db.query(
    `select user_id, elo, duels, wins from candidates where user_id = any($1)`,
    [[ids.boy1, ids.boy2]]
  );
  const winnerRow = afterElo.find((r) => r.user_id === winnerId) ?? { elo: 0, duels: 0, wins: 0 };
  const loserRow = afterElo.find((r) => r.user_id === loserId) ?? { elo: 0, duels: 0, wins: 0 };
  report(
    "the winner's Elo rose and duels/wins incremented",
    Number(winnerRow.elo) > eloBefore[winnerId] && winnerRow.duels === 1 && winnerRow.wins === 1,
    `${eloBefore[winnerId]} -> ${winnerRow.elo}, duels=${winnerRow.duels}, wins=${winnerRow.wins}`
  );
  report("the loser dropped below 1200", Number(loserRow.elo) < 1200, `elo=${loserRow.elo}`);

  const { rows: voteCount } = await db.query("select count(*)::int as n from votes");
  report("exactly one vote row exists", voteCount[0].n === 1, `${voteCount[0].n} row(s)`);

  // --- 5. GIRL ANONYMITY --------------------------------------------------
  console.log("\n=== 5. girl anonymity ===\n");
  const girlVoters = await authed(sessions.girlA.access_token, "voters");
  const aliases = (girlVoters.rows ?? []).map((v) => v.alias);
  report("girl A sees only her own voter row", (girlVoters.rows ?? []).length === 1, `${(girlVoters.rows ?? []).length} row(s)`);
  report("girl A cannot see SECRET-ALIAS-B", !aliases.includes("SECRET-ALIAS-B"), `visible: ${JSON.stringify(aliases)}`);

  const { rows: totalVoters } = await db.query("select count(*)::int as n from voters");
  console.log(`     (${totalVoters[0].n} voters exist in the database; girl A sees ${aliases.length})`);

  const girlProfiles = await authed(sessions.girlA.access_token, "profiles");
  const emailsSeen = (girlProfiles.rows ?? []).map((p) => p.email_canonical);
  report("girl A cannot read another girl's profile", !emailsSeen.includes(emails.girlB), `saw ${emailsSeen.length}`);

  const girlVotes = await authed(sessions.girlA.access_token, "votes");
  report("girl A cannot read another girl's votes", (girlVotes.rows ?? []).every((v) => v.voter_id === ids.girlA), `${(girlVotes.rows ?? []).length} row(s)`);

  const boyVoters = await authed(sessions.boy1.access_token, "voters");
  report("a boy cannot read the voters table at all", (boyVoters.rows ?? []).length === 0, `${(boyVoters.rows ?? []).length} row(s)`);

  const girlReports = await authed(sessions.girlA.access_token, "reports");
  report("a girl cannot read the reports table", (girlReports.rows ?? []).length === 0, `${(girlReports.rows ?? []).length} row(s)`);

  const girlAudit = await authed(sessions.girlA.access_token, "admin_audit_logs");
  report("a girl cannot read the admin audit log", (girlAudit.rows ?? []).length === 0, `${(girlAudit.rows ?? []).length} row(s)`);

  // --- 6. Self-service pause ---------------------------------------------
  console.log("\n=== 6. pause is self-only ===\n");
  const boyPause = await rpc("toggle_pause", {}, sessions.boy1.access_token);
  report("a boy can hide his own candidate", boyPause.status === 200 && boyPause.json?.paused === true, `HTTP ${boyPause.status} ${boyPause.text.slice(0, 60)}`);

  const pausedArena = await rpc("next_duel", {}, sessions.girlA.access_token);
  const stillPairsBoy1 = [pausedArena.json?.boy_left?.id, pausedArena.json?.boy_right?.id].includes(ids.boy1);
  report("a paused candidate is pulled from duels", !stillPairsBoy1, `status=${pausedArena.json?.status} left=${pausedArena.json?.boy_left?.stage_name} right=${pausedArena.json?.boy_right?.stage_name}`);

  const girlPause = await rpc("toggle_pause", {}, sessions.girlA.access_token);
  report("a girl has no candidate row to pause", girlPause.status >= 400, `HTTP ${girlPause.status}`);

  await rpc("toggle_pause", {}, sessions.boy1.access_token);

  // --- 7. Global kill switch ---------------------------------------------
  console.log("\n=== 7. voting kill switch ===\n");
  await db.query(`update app_config set value = jsonb_set(value, '{voting_enabled}', 'false') where key = 'system'`);
  const pausedArena2 = await rpc("next_duel", {}, sessions.girlA.access_token);
  report("kill switch stops duels for everyone", pausedArena2.status === 200 && pausedArena2.json?.status === "PAUSED", `status=${pausedArena2.json?.status}`);
  const voteWhileOff = await rpc("cast_vote", { p_duel_id: duel.duel_id, p_picked_id: winnerId }, sessions.girlA.access_token);
  report("votes are refused while the switch is off", voteWhileOff.status >= 400, `HTTP ${voteWhileOff.status}`);
  await db.query(`update app_config set value = jsonb_set(value, '{voting_enabled}', 'true') where key = 'system'`);

  // --- 8. Admin authority -------------------------------------------------
  console.log("\n=== 8. admin authority ===\n");
  const girlAdmin = await rpc("is_admin", {}, sessions.girlA.access_token);
  report("is_admin() is false for a girl", girlAdmin.json === false, `returned ${girlAdmin.text}`);

  const boyAdmin = await rpc("is_admin", {}, sessions.boy1.access_token);
  report("is_admin() is false for a boy", boyAdmin.json === false, `returned ${boyAdmin.text}`);

  const adminGuess = await signIn(ADMIN_EMAIL, PASSWORD);
  if (adminGuess.access_token) {
    const t = adminGuess.access_token;
    const isAdmin = await rpc("is_admin", {}, t);
    const reports = await authed(t, "reports");
    const audit = await authed(t, "admin_audit_logs");
    report(
      "the admin address with a guessable password gets nothing",
      isAdmin.json !== true && (reports.rows ?? []).length === 0 && (audit.rows ?? []).length === 0,
      `is_admin=${isAdmin.text}`
    );
    await db.query(`delete from auth.users where email = $1`, [ADMIN_EMAIL]);
  } else {
    report("the admin account rejects a guessable password", true, adminGuess.error_description || adminGuess.msg || "invalid credentials");
  }

  // --- 9. Energy battery --------------------------------------------------
  console.log("\n=== 9. energy, xp and streak after voting ===\n");
  const { rows: energy } = await db.query(
    `select energy_left, xp, level, streak from voters where user_id = $1`,
    [ids.girlA]
  );
  report("one vote consumed exactly one energy", energy[0].energy_left === 49, `energy_left=${energy[0].energy_left}`);
  report("one vote awarded 10 xp", energy[0].xp === 10, `xp=${energy[0].xp}`);
  report("the streak was started", energy[0].streak === 1, `streak=${energy[0].streak}`);
  report("no cooldown is imposed above the cap", energy[0].energy_left > 0, `energy_left=${energy[0].energy_left}`);

  // --- 10. Admin console surface -----------------------------------------
  console.log("\n=== 10. admin console surface ===\n");

  // A girl must not be able to reach a single admin function.
  for (const fn of ["admin_dashboard", "admin_activity_log", "admin_list_reports"]) {
    const denied = await rpc(fn, {}, sessions.girlA.access_token);
    report(`a girl cannot call ${fn}()`, denied.status >= 400, `HTTP ${denied.status} ${denied.text.slice(0, 60)}`);
  }
  const girlModerate = await rpc("admin_set_photo_status", { p_user_id: ids.boy1, p_status: "live" }, sessions.girlA.access_token);
  report("a girl cannot approve a photo", girlModerate.status >= 400, `HTTP ${girlModerate.status}`);

  const boyDashboard = await rpc("admin_dashboard", {}, sessions.boy1.access_token);
  report("a boy cannot call admin_dashboard()", boyDashboard.status >= 400, `HTTP ${boyDashboard.status}`);

  // Logged-out access: the grants were revoked from anon.
  const anonAdmin = await rpc("admin_dashboard", {}, null);
  report("a logged-out visitor cannot call admin_dashboard()", anonAdmin.status >= 400, `HTTP ${anonAdmin.status}`);

  // Now sign in as the real admin address.
  const adminId = await createAccount(db, ADMIN_EMAIL);
  const adminSession = await signIn(ADMIN_EMAIL, PASSWORD);
  if (!adminSession.access_token) {
    report("the admin could sign in", false, adminSession.error_description || "no session");
  } else {
    const isAdmin = await rpc("is_admin", {}, adminSession.access_token);
    report("the admin address is recognised as admin", isAdmin.json === true, `is_admin=${isAdmin.text}`);

    const dash = await rpc("admin_dashboard", {}, adminSession.access_token);
    const d = dash.json ?? {};
    report("admin_dashboard() returns", dash.status === 200, `HTTP ${dash.status}`);
    report("dashboard counts are real", d.totals?.candidates === 2 && d.totals?.judges === 3 && d.totals?.votes === 1, JSON.stringify(d.totals));
    report("dashboard counts today's activity", d.today?.votes === 1, JSON.stringify(d.today));
    report("dashboard returns the live vote ledger", Array.isArray(d.recent_votes) && d.recent_votes.length === 1, `${d.recent_votes?.length} entr(ies)`);
    report("ledger entry names both boys", d.recent_votes?.[0]?.winner_name && d.recent_votes?.[0]?.loser_name, `${d.recent_votes?.[0]?.winner_name} beat ${d.recent_votes?.[0]?.loser_name}`);
    report("dashboard returns the judge watch list", Array.isArray(d.voter_watch) && d.voter_watch.length === 3, `${d.voter_watch?.length} entr(ies)`);
    report("dashboard returns the signups feed", Array.isArray(d.recent_signups) && d.recent_signups.length === 5, `${d.recent_signups?.length} entr(ies)`);
    const watchEmails = (d.voter_watch ?? []).map((v: any) => v.email ?? "");
    report(
      "the judge watch list carries each judge's email",
      watchEmails.length === 3 && watchEmails.every((e: string) => e.includes("@rmkec.ac.in")),
      `${watchEmails.filter(Boolean).length}/3`
    );
    const signupEmails = (d.recent_signups ?? []).map((s: any) => s.email ?? "");
    report(
      "the signups feed carries each account's email",
      signupEmails.length === 5 && signupEmails.every((e: string) => e.includes("@rmkec.ac.in")),
      `${signupEmails.filter(Boolean).length}/5`
    );
    report(
      "the vote ledger carries the judge's opaque id",
      typeof d.recent_votes?.[0]?.voter_id === "string",
      `${d.recent_votes?.[0]?.voter_id}`
    );
    report("dashboard reports voting state", d.voting_enabled === true, `voting_enabled=${d.voting_enabled}`);

    // Moderation actually works end to end.
    const approve = await rpc("admin_set_photo_status", { p_user_id: ids.boy1, p_status: "live" }, adminSession.access_token);
    report("admin can approve a photo", approve.status === 200 && approve.json?.photo_status === "live", `HTTP ${approve.status} ${approve.text.slice(0, 70)}`);

    const reject = await rpc("admin_set_photo_status", { p_user_id: ids.boy2, p_status: "rejected" }, adminSession.access_token);
    report("admin can reject a photo", reject.status === 200 && reject.json?.photo_status === "rejected", `HTTP ${reject.status}`);

    const pause = await rpc("admin_set_candidate_paused", { p_user_id: ids.boy1, p_paused: true }, adminSession.access_token);
    report("admin can pause a candidate", pause.status === 200 && pause.json?.paused === true, `HTTP ${pause.status}`);

    const ban = await rpc("admin_set_profile_banned", { p_user_id: ids.boy2, p_banned: true }, adminSession.access_token);
    report("admin can ban a profile", ban.status === 200 && ban.json?.banned === true, `HTTP ${ban.status}`);

    // An illegal status must be refused by the CHECK constraint.
    const bogus = await rpc("admin_set_photo_status", { p_user_id: ids.boy1, p_status: "gibberish" }, adminSession.access_token);
    report("an illegal photo status is refused", bogus.status >= 400, `HTTP ${bogus.status}`);

    const switchOff = await rpc("admin_set_voting_enabled", { p_enabled: false }, adminSession.access_token);
    report("admin can halt voting", switchOff.status === 200 && switchOff.json?.voting_enabled === false, `HTTP ${switchOff.status}`);
    const halted = await rpc("next_duel", {}, sessions.girlA.access_token);
    report("the halt is visible to girls immediately", halted.json?.status === "PAUSED", `status=${halted.json?.status}`);
    await rpc("admin_set_voting_enabled", { p_enabled: true }, adminSession.access_token);

    const log = await rpc("admin_activity_log", { p_limit: 50 }, adminSession.access_token);
    const entries = log.json?.entries ?? [];
    report("every admin action was written to the audit log", entries.length >= 5, `${entries.length} entries`);
    report("the audit log records the acting admin", entries.every((e) => e.admin_email === ADMIN_EMAIL), entries[0]?.admin_email);
    report("the audit log records distinct actions", new Set(entries.map((e) => e.action)).size >= 4, [...new Set(entries.map((e) => e.action))].join(", "));

    // Ban/pause must actually remove a boy from the arena.
    const afterBan = await rpc("next_duel", {}, sessions.girlA.access_token);
    const stillThere = [afterBan.json?.boy_left?.id, afterBan.json?.boy_right?.id].some((id) => id === ids.boy1 || id === ids.boy2);
    report("a paused and banned boy is out of the arena", !stillThere, `status=${afterBan.json?.status}`);
  }

  // --- 11. Photo reports: the 3-distinct-reports safety net ---------------
  console.log("\n=== 11. photo reports auto-hide the candidate ===\n");

  // A candidate is not a judge: he has no voters row, so the FK refuses him.
  const boyReport = await insertRow(sessions.boy1.access_token, "reports", {
    candidate_id: ids.boy2,
    reporter_voter_id: ids.boy1,
    reason: "he is not even good",
  });
  report("a candidate cannot file a report", boyReport.status >= 400, `HTTP ${boyReport.status}`);

  const anonReport = await insertRow(null, "reports", {
    candidate_id: ids.boy1,
    reporter_voter_id: ids.girlA,
    reason: "reported while logged out",
  });
  report("a logged-out visitor cannot file a report", anonReport.status >= 400, `HTTP ${anonReport.status}`);

  const rA = await insertRow(sessions.girlA.access_token, "reports", {
    candidate_id: ids.boy1,
    reporter_voter_id: ids.girlA,
    reason: "photo is not of him",
  });
  report("a judge files a real report", rA.status >= 200 && rA.status < 300, `HTTP ${rA.status} ${rA.text.slice(0, 70)}`);

  const dupA = await insertRow(sessions.girlA.access_token, "reports", {
    candidate_id: ids.boy1,
    reporter_voter_id: ids.girlA,
    reason: "reporting the same boy twice",
  });
  report("the same judge cannot report the same boy twice", dupA.status >= 400, `HTTP ${dupA.status}`);

  // Two distinct reporters: still under the threshold, so the photo stays up.
  const rB = await insertRow(sessions.girlB.access_token, "reports", {
    candidate_id: ids.boy1,
    reporter_voter_id: ids.girlB,
    reason: "obviously a stolen photo",
  });
  const { rows: after2 } = await db.query(`select photo_status from candidates where user_id = $1`, [ids.boy1]);
  report(
    "two reports are not enough to hide a photo",
    rB.status < 300 && after2[0].photo_status !== "hidden",
    `HTTP ${rB.status} photo_status=${after2[0].photo_status}`
  );

  // The third distinct reporter crosses the threshold.
  const rC = await insertRow(sessions.girlC.access_token, "reports", {
    candidate_id: ids.boy1,
    reporter_voter_id: ids.girlC,
    reason: "third report, threshold reached",
  });
  const { rows: after3 } = await db.query(`select photo_status from candidates where user_id = $1`, [ids.boy1]);
  report(
    "three distinct reports auto-hide the photo",
    rC.status < 300 && after3[0].photo_status === "hidden",
    `HTTP ${rC.status} photo_status=${after3[0].photo_status}`
  );

  // The database did it, not the client, and it recorded who asked.
  const { rows: hideLog } = await db.query(
    `select admin_email from admin_audit_logs where action = 'auto_hide_reported_candidate' and created_at >= $1::timestamptz`,
    [runStartedAt]
  );
  report(
    "the auto-hide is written to the audit log as a system action",
    hideLog.length === 1 && hideLog[0].admin_email === "system",
    `${hideLog.length} row(s)`
  );

  if (adminSession?.access_token) {
    const dash2 = await rpc("admin_dashboard", {}, adminSession.access_token);
    const rpts = dash2.json?.reports ?? [];
    report("the admin console lists the open reports", rpts.length === 3, `${rpts.length} entr(ies)`);
    report(
      "the report log names the candidate, never the reporter",
      rpts.every((r) => r.stage_name && !("reporter_voter_id" in r) && !("reporter" in r)),
      JSON.stringify(rpts[0] ?? {})
    );
  }

  // --- cleanup ------------------------------------------------------------
  console.log("\n=== cleanup ===\n");
  // Remove the audit photo through the API first, so the object and its row go.
  await fetch(`${BASE}/storage/v1/object/candidate-photos/${livePhotoPath}`, {
    method: "DELETE",
    headers: { apikey: ANON, Authorization: `Bearer ${sessions.boy1.access_token}` },
  }).catch(() => {});
  const purge = [...allIds, ...(adminSession?.access_token ? [adminId] : [])];
  await db.query(`delete from auth.sessions where user_id = any($1)`, [purge]);
  await db.query(`delete from auth.users where id = any($1)`, [purge]);
  // The audit log is append-only in production; the test just removes the lines
  // this run produced so the next run starts from a known state.
  await db.query(`delete from admin_audit_logs where created_at >= $1::timestamptz`, [runStartedAt]);
  await db.query(
    `delete from public.student_roster
      where email like 'audit.%' or email like 'shape.%' or email like 'iso.%'
         or email like 'probe.%' or email like 'sqlprobe.%'`
  );
  const { rows: residue } = await db.query(
    `select
       (select count(*)::int from profiles) as profiles,
       (select count(*)::int from voters) as voters,
       (select count(*)::int from candidates) as candidates,
       (select count(*)::int from votes) as votes,
       (select count(*)::int from duels_issued) as duels,
       (select count(*)::int from elo_events) as elo,
       (select count(*)::int from reports) as reports,
       (select count(*)::int from admin_audit_logs) as audit,
       (select count(*)::int from auth.users) as auth_users`
  );
  console.log(`  ${JSON.stringify(residue[0])}`);
  report("database is back to empty", Object.values(residue[0]).every((v) => v === 0), JSON.stringify(residue[0]));

  await db.end();

  console.log("\n==========================================");
  console.log(failures === 0 ? "END-TO-END AUDIT CLEAN" : `END-TO-END AUDIT: ${failures} FAILURE(S)`);
  console.log("==========================================");
  if (failures > 0) process.exitCode = 1;
})();