/**
 * Re-applies a migration that has already run, by clearing its tracking row.
 *
 * Only safe while a migration has never been consumed by a deployed app. The
 * migrations themselves are written to be re-runnable, so re-applying is a
 * no-op except for the statements you just edited.
 *
 * Usage:
 *   node scripts/reapply-migration.mjs 04
 *   node scripts/reapply-migration.mjs 20261004000004_admin_and_voting_fix.sql
 */

import fs from "fs";
import path from "path";
import { Client } from "pg";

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

const wanted = process.argv[2];
if (!wanted) {
  console.error("Pass a migration number or filename, e.g. 04");
  process.exit(1);
}

(async () => {
  const db = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await db.connect();

  const { rows } = await db.query("select filename from _applied_migrations order by filename");
  // Prefer an exact filename match; a bare "04" would otherwise match the
  // 20261004... prefix of every migration.
  const match =
    rows.find((r) => r.filename === wanted) ??
    rows.find((r) => r.filename.startsWith(`2026${wanted.padStart(6, "0")}`)) ??
    rows.find((r) => r.filename.includes(wanted));
  if (!match) {
    console.error(`No applied migration matches "${wanted}". Applied:`);
    rows.forEach((r) => console.log(`  ${r.filename}`));
    await db.end();
    process.exit(1);
  }

  await db.query("delete from _applied_migrations where filename = $1", [match.filename]);
  console.log(`cleared tracking row for ${match.filename}`);
  console.log("Now run: npm run db:migrate");
  await db.end();
})();