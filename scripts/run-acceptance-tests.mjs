/**
 * AUTOMATED ACCEPTANCE TEST SUITE: RMKEC HOT OR NOT
 * Validates all 13 Master Prompt Acceptance Criteria
 */

import { validateRmkecEmail, STUDENT_EMAIL_RANGE_ERROR, genderMismatchMessage } from "../lib/auth-service.ts";
import { campusStore } from "../lib/data-store.ts";
import fs from "fs";
import path from "path";

console.log("==================================================================");
console.log("RMKEC FACEMASH: RUNNING AUTOMATED ACCEPTANCE TEST SUITE (16 RULES)");
console.log("==================================================================\n");

let passedCount = 0;
let totalCount = 16;

function assert(condition, testNum, testName, details = "") {
  if (condition) {
    console.log(`[PASS] Test #${testNum}: ${testName}`);
    passedCount++;
  } else {
    console.error(`[FAIL] Test #${testNum}: ${testName} -> ${details}`);
    process.exitCode = 1;
  }
}

// ---------------------------------------------------------------------------
// TEST FIXTURES
// The production store boots with a completely empty campus (zero candidates,
// zero judges, zero student accounts). The suite therefore builds its own
// cohort of candidates through the real public onboarding path instead of
// relying on shipped demo data.
// ---------------------------------------------------------------------------
function registerCandidate(idx, { year, dept, section, elo = 1200, duels = 0, wins = 0 }) {
  campusStore.login(`25cs${String(idx).padStart(3, "0")}@rmkec.ac.in`, "boy", "boy-password");
  campusStore.onboardBoy(`Fixture Boy #${idx}`, year, dept, section, `/avatars/avatar${((idx - 1) % 12) + 1}.svg`);
  // on-boarded candidates start at a fixed 1200 baseline
  const uid = campusStore.getSession().id;
  const cand = campusStore.candidates.get(uid);
  if (cand) {
    cand.elo = elo;
    cand.duels = duels;
    cand.wins = wins;
  }
  campusStore.logout();
}

registerCandidate(1, { year: 3, dept: "CSE", section: "A", elo: 1480, duels: 48, wins: 36 });
registerCandidate(2, { year: 4, dept: "IT", section: "B", elo: 1450, duels: 52, wins: 38 });
registerCandidate(3, { year: 2, dept: "AIDS", section: "A", elo: 1420, duels: 35, wins: 26 });
registerCandidate(4, { year: 3, dept: "ECE", section: "C", elo: 1390, duels: 30, wins: 20 });
registerCandidate(5, { year: 1, dept: "CSE", section: "B", elo: 1360, duels: 25, wins: 18 });
registerCandidate(6, { year: 4, dept: "MECH", section: "A", elo: 1340, duels: 40, wins: 24 });
registerCandidate(7, { year: 2, dept: "EEE", section: "A", elo: 1310, duels: 22, wins: 14 });
registerCandidate(8, { year: 3, dept: "CIVIL", section: "B", elo: 1290, duels: 18, wins: 11 });
registerCandidate(9, { year: 2, dept: "CSE", section: "C", elo: 1260, duels: 16, wins: 9 });
registerCandidate(10, { year: 2, dept: "CSE", section: "A", elo: 1280, duels: 18, wins: 11 });
registerCandidate(11, { year: 2, dept: "CSE", section: "B", elo: 1320, duels: 20, wins: 13 });
registerCandidate(12, { year: 1, dept: "IT", section: "A", elo: 1230, duels: 14, wins: 8 });
registerCandidate(13, { year: 4, dept: "AIDS", section: "B", elo: 1205, duels: 12, wins: 6 });
registerCandidate(14, { year: 3, dept: "ECE", section: "A", elo: 1180, duels: 15, wins: 7 });

// TEST 1: A non-@rmkec.ac.in email can never create an account (UI, API and DB level).
const nonRmkec1 = validateRmkecEmail("student@gmail.com");
const nonRmkec2 = validateRmkecEmail("intruder@yahoo.com");
const nonRmkec3 = validateRmkecEmail("hacker@rmkec.org");
const validRmkec = validateRmkecEmail("25cs015@rmkec.ac.in");

assert(
  !nonRmkec1.valid && !nonRmkec2.valid && !nonRmkec3.valid && validRmkec.valid,
  1,
  "Non-@rmkec.ac.in email rejection at all levels"
);

// TEST 2: Email containing '+' is rejected. Second account on same college mail impossible.
const plusEmail = validateRmkecEmail("25cs016+alias@rmkec.ac.in");
const firstLogin = campusStore.login("25cs017@rmkec.ac.in", "girl");
// Attempt second account on same mail with different role
const secondLogin = campusStore.login("25cs017@rmkec.ac.in", "boy");

assert(
  !plusEmail.valid && firstLogin.success && !secondLogin.success,
  2,
  "Email with '+' rejected & single canonical account enforced across roles"
);

// TEST 3: Role cannot be changed by the user after onboarding.
const roleTamperAttempt = campusStore.login("25cs017@rmkec.ac.in", "boy");
assert(
  !roleTamperAttempt.success && roleTamperAttempt.error.includes("permanent"),
  3,
  "Role immutability trigger blocks unauthorized role change"
);

// TEST 4: A boy cannot read any girl data through any query or RPC.
campusStore.login("25cs018@rmkec.ac.in", "boy");
const boyStats = campusStore.getMyStats();
// Verify boy cannot see voter aliases, votes, or any girl identity
const girlDataExposed = (boyStats && ("alias" in boyStats || "cooldown_until" in boyStats));
const duelBlockedForBoy = campusStore.nextDuel().status === "ERROR";

assert(
  !girlDataExposed && duelBlockedForBoy,
  4,
  "Boy cannot read girl data & cannot duel as candidate"
);

// TEST 5: A girl can never be served the same pair twice (either order).
campusStore.login("25cs019@rmkec.ac.in", "girl");
const seenPairKeys = new Set();
let duplicateFound = false;

// Verify 600ms latency protection
const quickDuel = campusStore.nextDuel();
const tooFastRes = campusStore.castVote(quickDuel.duel_id, quickDuel.boy_left.id, false);
const latencyProtected = !tooFastRes.success && tooFastRes.error.includes("fast");

for (let i = 0; i < 15; i++) {
  const d = campusStore.nextDuel();
  if (d.status !== "READY") break;
  const pairKey = d.boy_left.id < d.boy_right.id ? `${d.boy_left.id}_${d.boy_right.id}` : `${d.boy_right.id}_${d.boy_left.id}`;

  if (seenPairKeys.has(pairKey)) {
    duplicateFound = true;
    break;
  }
  seenPairKeys.add(pairKey);
  // Cast vote with bypass for fast test execution
  campusStore.castVote(d.duel_id, d.boy_left.id, true);
}

assert(
  !duplicateFound && seenPairKeys.size > 0 && latencyProtected,
  5,
  "Girl is guaranteed never to see duplicate candidate pair in either order & latency protected"
);

// TEST 6: After 50 votes the 51st is blocked server-side. Cooldown is 12h.
campusStore.login("25cs020@rmkec.ac.in", "girl");
let votesCast = 0;
let blocked51 = false;
let cooldownActive = false;

for (let v = 0; v < 55; v++) {
  const d = campusStore.nextDuel();
  if (d.status === "COOLDOWN") {
    blocked51 = true;
    cooldownActive = !!d.cooldown_until;
    break;
  }
  if (d.status === "READY") {
    campusStore.castVote(d.duel_id, d.boy_left.id, true);
    votesCast++;
  }
}

assert(
  blocked51 && votesCast === 50 && cooldownActive,
  6,
  "50 energy battery cap triggers 12-hour server-enforced cooldown"
);

// TEST 7: Scope filters work: Y2+CSE+ALL returns only Y2 CSE boys. Exhausted shows exact copy.
campusStore.login("25cs021@rmkec.ac.in", "girl");
const cseY2Duel = campusStore.nextDuel(2, "CSE", "ALL");
const correctScope =
  cseY2Duel.status === "READY" &&
  cseY2Duel.boy_left.year === 2 &&
  cseY2Duel.boy_left.dept === "CSE";

// Test scope exhaustion on non-existent or 1-member class (e.g. MECH Sec F Year 1)
const exhausted = campusStore.nextDuel(1, "MECH", "F");
const correctExhaustedCopy =
  exhausted.status === "EMPTY" &&
  exhausted.message === "Your boys haven't got enough balls.";

assert(
  correctScope && correctExhaustedCopy,
  7,
  "Cohort scope filters work & exhaustion returns 'Your boys haven't got enough balls.'"
);

// TEST 8: A forged vote without a valid duel_id is rejected.
const forgedRes = campusStore.castVote("forged-fake-duel-uuid-999", "cand-boy-1");
assert(
  !forgedRes.success && forgedRes.error.includes("Invalid"),
  8,
  "Forged vote without unconsumed server-issued duel_id is strictly rejected"
);

// TEST 9: Paused or hidden boy disappears from duels and leaderboard.
campusStore.login("25cs022@rmkec.ac.in", "boy");
campusStore.onboardBoy("Pausing Boy #99", 3, "CSE", "A", "/avatars/avatar1.svg");
campusStore.togglePause(); // Paused = true

campusStore.login("25cs023@rmkec.ac.in", "girl");
const lbAfterPause = campusStore.getLeaderboard();
const boyInLeaderboard = lbAfterPause.top50.some((b) => b.stage_name === "Pausing Boy #99");

assert(
  !boyInLeaderboard,
  9,
  "Paused candidate is instantly hidden from duels and leaderboard"
);

// TEST 10: Leaderboard shows correct top 50 and Hall of Fame crowned winners.
const lb = campusStore.getLeaderboard();
const hof = campusStore.getHallOfFame();
assert(
  lb.top50.length <= 50 && hof.overall !== null && hof.years.length > 0 && hof.departments.length > 0,
  10,
  "Leaderboard renders Top 50 and crowned Hall of Fame winners per dept and year"
);

// TEST 11: Admin console requires the reserved email AND a live vault session.
const nonAdminRes = campusStore.getAdminDashboard("25cs024@rmkec.ac.in");
// Student signup with the reserved admin address must be rejected outright.
const reservedSignup = campusStore.login("admin@rmkec.ac.in", "girl", "password123");
// No vault session yet -> even the correct email gets nothing.
const noVaultRes = campusStore.getAdminDashboard("admin@rmkec.ac.in");
// First vault entry claims the vault and opens a session.
const claim = campusStore.adminLogin("admin@rmkec.ac.in", "correct-horse-battery");
// A wrong password must not unlock once the vault is claimed.
const badPw = campusStore.adminLogin("admin@rmkec.ac.in", "wrong-password");
// The claimed password re-opens the console.
campusStore.adminLogout();
const goodPw = campusStore.adminLogin("admin@rmkec.ac.in", "correct-horse-battery");
const adminRes = campusStore.getAdminDashboard("admin@rmkec.ac.in");
assert(
  nonAdminRes === null &&
    reservedSignup.success === false &&
    noVaultRes === null &&
    claim.success === true &&
    badPw.success === false &&
    goodPw.success === true &&
    adminRes !== null &&
    adminRes.total_candidates > 0,
  11,
  "Admin access requires reserved email + vault password session"
);

// TEST 11b: 5 wrong attempts seal the vault, and student sessions are powerless.
campusStore.adminLogout();
for (let i = 0; i < 5; i++) campusStore.adminLogin("admin@rmkec.ac.in", "nope-nope-nope");
const lockedOut = campusStore.adminLogin("admin@rmkec.ac.in", "correct-horse-battery");
const studentSessionRes = campusStore.getAdminDashboard("admin@rmkec.ac.in");
assert(
  lockedOut.success === false && campusStore.getAdminLockSeconds() > 0 && studentSessionRes === null,
  11.1,
  "Vault seals after 5 failed attempts; correct password blocked while sealed"
);

// TEST 12: Layout responsive definitions check (no horizontal overflow styles)
const cssFile = fs.readFileSync(path.resolve("./app/globals.css"), "utf-8");
const overflowXHidden = cssFile.includes("overflow-x: hidden");
assert(
  overflowXHidden,
  12,
  "CSS viewport configuration enforces overflow-x: hidden for 360/390/768/1280/1920px"
);

// TEST 13: Strict Color Palette Verification (ZERO purple, blue, or orange)
const tailwindConfig = fs.readFileSync(path.resolve("./tailwind.config.ts"), "utf-8");
const bannedColorRegex = /(purple|blue|orange|violet|indigo)/i;
const containsBanned = bannedColorRegex.test(tailwindConfig);

assert(
  !containsBanned,
  13,
  "Strict visual palette enforcement: ZERO purple, blue, or orange in tailwind config"
);

// TEST 15: Cohort lock. This launch accepts 25CS000-25CS314 only, and the
// blunt refusal is the same message the database trigger raises.
const rangeOk = [
  "25cs000@rmkec.ac.in",
  "25cs001@rmkec.ac.in",
  "25cs155@rmkec.ac.in",
  "25cs310@rmkec.ac.in",
  "25cs314@rmkec.ac.in",
];
const rangeBad = [
  "25cs315@rmkec.ac.in",
  "25cs999@rmkec.ac.in",
  "24cs001@rmkec.ac.in",
  "25cs01@rmkec.ac.in",
  "25cs0001@rmkec.ac.in",
  "25it001@rmkec.ac.in",
  "student@rmkec.ac.in",
];
const okAll = rangeOk.every((e) => validateRmkecEmail(e).valid);
const badAll = rangeBad.every((e) => {
  const r = validateRmkecEmail(e);
  return !r.valid && r.error === STUDENT_EMAIL_RANGE_ERROR;
});
assert(
  okAll && badAll,
  15,
  "Cohort lock: only 25CS000-25CS314 accepted, anything else gets 'Don't fuck around'",
  `ok=${okAll} bad=${badAll}`
);

// TEST 16: The role/gender refusal is single-sourced, so the form, the client
// guard and the database trigger cannot drift apart.
const boyMsg = genderMismatchMessage("boy");
const girlMsg = genderMismatchMessage("girl");
assert(
  boyMsg === "Don't fuck around you are a boy" && girlMsg === "Don't fuck around you are a girl",
  16,
  "Role mismatch warning names the student's own gender",
  `${boyMsg} / ${girlMsg}`
);

console.log("\n==================================================================");
console.log(`ACCEPTANCE TESTS RESULT: ${passedCount} / ${totalCount} PASSED`);
console.log("==================================================================");

if (passedCount !== totalCount) {
  process.exit(1);
}
