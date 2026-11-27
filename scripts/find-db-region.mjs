/**
 * Finds which Supabase pooler region hosts this project by attempting a real
 * authenticated session-mode Postgres connection against each candidate.
 *
 * The direct hostname (db.<ref>.supabase.co) is IPv6-only on newer projects and
 * does not resolve on IPv4-only networks, so the pooler is the working route.
 * Pooler usernames MUST be `postgres.<project-ref>`.
 */

import fs from "fs";
import path from "path";
import { Client } from "pg";

const envPath = path.resolve(".env.local");
const text = fs.readFileSync(envPath, "utf-8");
const env = {};
for (const line of text.split("\n")) {
  const t = line.trim();
  if (!t || t.startsWith("#")) continue;
  const eq = t.indexOf("=");
  if (eq === -1) continue;
  env[t.slice(0, eq).trim()] = t.slice(eq + 1).trim();
}

// Recover host, ref and password from the already-correct DATABASE_URL so
// nothing is retyped (and therefore mistyped) here.
const direct = new URL(env.DATABASE_URL);
const password = decodeURIComponent(direct.password);

// Project ref: prefer the public URL, fall back to the DB host / pooler username.
const REF =
  (env.NEXT_PUBLIC_SUPABASE_URL || "").match(/^https:\/\/([a-z0-9]+)\.supabase\.co/)?.[1] ||
  (direct.username.includes(".")
    ? direct.username.split(".")[1]
    : direct.hostname.split(".")[1]);

const REGIONS = [
  "ap-south-1",
  "ap-southeast-1",
  "ap-southeast-2",
  "ap-northeast-1",
  "us-east-1",
  "us-west-2",
  "eu-west-1",
  "eu-central-1",
];

async function tryRegion(region) {
  const connectionString =
    `postgresql://postgres.${REF}:${encodeURIComponent(password)}` +
    `@aws-0-${region}.pooler.supabase.com:5432/postgres`;

  const client = new Client({
    connectionString,
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 8000,
    query_timeout: 10000,
  });

  try {
    await client.connect();
    const { rows } = await client.query(
      "select current_database() as db, current_user as usr, version() as ver"
    );
    await client.end();
    return { ok: true, rows: rows[0], connectionString };
  } catch (err) {
    try {
      await client.end();
    } catch {
      /* already closed */
    }
    return { ok: false, code: err.code || err.message };
  }
}

(async () => {
  for (const region of REGIONS) {
    process.stdout.write(`  trying ${region} ... `);
    const res = await tryRegion(region);
    if (res.ok) {
      console.log("CONNECTED");
      console.log(`\n  database: ${res.rows.db}`);
      console.log(`  user:     ${res.rows.usr}`);
      console.log(`  version:  ${String(res.rows.ver).split(",")[0]}`);
      console.log(`\nCORRECT_REGION=${region}`);
      const updated = text
        .split("\n")
        .map((line) =>
          line.startsWith("DATABASE_URL=")
            ? `DATABASE_URL=${res.connectionString}`
            : line
        )
        .join("\n");
      fs.writeFileSync(path.resolve(".env.local"), updated);
      console.log("DATABASE_URL in .env.local updated to the working pooler URL.");
      return;
    }
    console.log(`no (${res.code})`);
  }
  console.log("\nNo region accepted the credentials. Check the password.");
})();