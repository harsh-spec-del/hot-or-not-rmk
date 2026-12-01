/**
 * Load the college roster into public.student_roster.
 *
 * Source: quality-controlled JSON produced by `scripts/read-roster.py` from
 * `student_list_with_gender_and_email.xlsx`. Both files are gitignored - the
 * repository is public and this is real student data.
 *
 * Idempotent: upserts every row and removes rows no longer in the sheet, so the
 * table always mirrors the file. Emails not on the roster are still allowed to
 * register; the trigger only rejects a known mismatch.
 */
import fs from "node:fs";
import pg from "pg";

const SOURCE = "supabase/roster.local.json";

const env = {};
for (const line of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line.trim());
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

if (!fs.existsSync(SOURCE)) {
  console.warn(
    `\n[roster] ${SOURCE} not found - skipping.\n` +
      `[roster] Run: python scripts/read-roster.py\n` +
      `[roster] Until then, role/gender enforcement only covers existing roster rows.\n`
  );
  process.exit(0);
}

const rows = JSON.parse(fs.readFileSync(SOURCE, "utf8"));
const clean = [];
for (const row of rows) {
  const email = String(row.email || "").trim().toLowerCase();
  const gender = String(row.gender || "").trim().toLowerCase();
  if (!/^[^@\s]+@rmkec\.ac\.in$/.test(email) || !["boy", "girl"].includes(gender)) {
    throw new Error(`invalid roster row: ${JSON.stringify(row)}`);
  }
  clean.push({ email, gender });
}
if (!clean.length) throw new Error(`${SOURCE} contains no rows`);

const db = new pg.Client({ connectionString: env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await db.connect();

await db.query("begin");
try {
  await db.query(
    "delete from public.student_roster where email <> all($1::text[])",
    [clean.map((r) => r.email)]
  );
  for (const r of clean) {
    await db.query(
      `insert into public.student_roster (email, gender, updated_at)
       values ($1, $2, now())
       on conflict (email) do update set gender = excluded.gender, updated_at = now()`,
      [r.email, r.gender]
    );
  }
  await db.query("commit");
} catch (e) {
  await db.query("rollback");
  throw e;
}

const { rows: counts } = await db.query(
  "select gender, count(*)::int as n from public.student_roster group by gender order by gender"
);
for (const c of counts) console.log(`  ${c.gender.padEnd(5)} ${c.n}`);
console.log(`[roster] ${clean.length} students loaded from ${SOURCE}`);

await db.end();
