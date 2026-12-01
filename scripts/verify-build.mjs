/**
 * Deploy guard: refuse to upload a build that is not this app.
 *
 * On 1 Dec 2026 hot-or-not-rmk.web.app served an unrelated static export
 * ("Closed Loop"): its index.html replaced ours, every route 404'd, and because
 * the foreign root had no 404.html Firebase fell back to its own "Page Not
 * Found" page. Firebase happily deploys whatever `public` points at, so the
 * only place to catch this is before the upload starts.
 *
 * Runs as firebase.json's `predeploy` hook.
 */
import fs from "node:fs";

const REQUIRED = [
  "out/index.html",
  "out/404.html",
  "out/admin.html",
  "out/auth.html",
  "out/arena.html",
  "out/dashboard.html",
  "out/leaderboard.html",
];

const fail = (lines) => {
  console.error("\nDEPLOY BLOCKED - out/ is not the HOT OR NOT | RMKEC build.\n");
  for (const line of lines) console.error(`  - ${line}`);
  console.error("\nRun `npm run build` in this repo, then deploy again.\n");
  process.exit(1);
};

const missing = REQUIRED.filter((f) => !fs.existsSync(f));
if (missing.length) fail(missing.map((f) => `missing ${f}`));

const index = fs.readFileSync("out/index.html", "utf8");
const problems = [];
if (!index.includes("RMKEC")) problems.push("index.html does not mention RMKEC");
if (!index.includes("/_next/static/")) problems.push("index.html is not a Next.js export");
if (index.includes("Closed Loop")) problems.push("index.html is the Closed Loop app");
if (!/\/_next\/static\/[^"']+\.js/.test(index)) problems.push("index.html references no static chunks");

if (problems.length) fail(problems);

console.log(
  `deploy guard: out/ looks like HOT OR NOT | RMKEC (${REQUIRED.length} required pages present)`
);
