/**
 * Applies every SQL file in supabase/migrations to your Supabase Postgres
 * database, in filename order, exactly once.
 *
 * Usage:
 *   1. Supabase dashboard -> Project Settings -> Database -> Connection string
 *      -> URI (session mode). Append ?sslmode=require
 *   2. Put it in .env.local as:
 *      DATABASE_URL=postgresql://postgres.PROJECTREF:PASSWORD@aws-0-REGION.pooler.supabase.com:5432/postgres
 *   3. Run: node scripts/apply-migrations.mjs
 *
 * Already-applied migrations are recorded in the `_applied_migrations` table
 * and skipped, so this is safe to re-run after adding a new file.
 */

import fs from "fs";
import path from "path";
import { Client } from "pg";

function loadEnvLocal() {
  const envPath = path.resolve(".env.local");
  if (!fs.existsSync(envPath)) {
    console.error("No .env.local found. Copy .env.example and fill it in first.");
    process.exit(1);
  }
  const text = fs.readFileSync(envPath, "utf-8");
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = value;
  }
}

loadEnvLocal();

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DATABASE_URL is not set. Add it to .env.local (see the header of this file).");
  process.exit(1);
}

const MIGRATIONS_DIR = path.resolve("supabase", "migrations");

async function main() {
  const client = new Client({ connectionString, ssl: { rejectUnauthorized: false } });

  try {
    await client.connect();
    console.log("Connected to Supabase Postgres.\n");
  } catch (err) {
    console.error("Could not connect:", err.message);
    console.error("\nCheck that DATABASE_URL uses the *session mode* URI from the dashboard,");
    console.error("and that your IP is allowed if you enabled network restrictions.");
    process.exit(1);
  }

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS _applied_migrations (
        filename   TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);

    const { rows: applied } = await client.query(
      "SELECT filename FROM _applied_migrations"
    );
    const already = new Set(applied.map((r) => r.filename));

    const files = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith(".sql"))
      .sort();

    if (files.length === 0) {
      console.log("No .sql files found in supabase/migrations.");
      return;
    }

    let ran = 0;
    for (const file of files) {
      if (already.has(file)) {
        console.log(`  [skip] ${file} (already applied)`);
        continue;
      }

      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf-8");
      process.stdout.write(`  [run ] ${file} ... `);

      try {
        // Each migration is one transaction: it either lands whole or not at all.
        await client.query("BEGIN");
        await client.query(sql);
        await client.query(
          "INSERT INTO _applied_migrations (filename) VALUES ($1)",
          [file]
        );
        await client.query("COMMIT");
        console.log("ok");
        ran++;
      } catch (err) {
        await client.query("ROLLBACK");
        console.log("FAILED");
        console.error(`\n${file} failed: ${err.message}\n`);
        console.error("Nothing was applied. Fix the error above and re-run.");
        process.exitCode = 1;
        return;
      }
    }

    console.log(`\nDone. ${ran} migration(s) applied, ${files.length - ran} skipped.`);

    if (ran > 0) {
      console.log("\nNext: create the photo bucket (if you have not already):");
      console.log("  node scripts/setup-storage.mjs");
    }
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
