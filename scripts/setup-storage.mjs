/**
 * Creates the private photo bucket and applies the storage policies, then
 * verifies the whole database is actually in place.
 *
 * Runs over the direct Postgres connection (no service-role key needed),
 * and is safe to re-run: the bucket insert is ON CONFLICT DO NOTHING and every
 * policy is dropped before it is recreated.
 *
 * Usage: npm run db:storage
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
  for (const line of fs.readFileSync(envPath, "utf-8").split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq === -1) continue;
    const key = t.slice(0, eq).trim();
    let value = t.slice(eq + 1).trim();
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

const EXPECTED_TABLES = [
  "profiles", "candidates", "voters", "votes", "duels_issued", "elo_events",
  "reports", "app_config", "taxonomy_departments", "admin_audit_logs",
  "announcements", "badges",
];

const EXPECTED_FUNCTIONS = [
  "onboard_boy", "onboard_girl", "cast_vote", "next_duel", "get_leaderboard",
  "get_hall_of_fame", "get_my_stats", "set_arena", "toggle_pause", "is_admin",
  "is_public_candidate_photo",
  "check_rmkec_email_domain", "check_role_immutability",
  "check_candidate_scores_immutable", "check_voter_scores_immutable",
];

async function main() {
  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();

  // --- 1. Bucket ---------------------------------------------------------
  console.log("--- photo bucket ---");
  const { rows: bucketRows } = await client.query(
    `insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
     values ('candidate-photos', 'candidate-photos', false, 2097152,
             array['image/webp','image/jpeg'])
     on conflict (id) do update
       set file_size_limit = excluded.file_size_limit,
           allowed_mime_types = excluded.allowed_mime_types,
           public = false
     returning id, public, file_size_limit`
  );
  console.log(`  candidate-photos ready (public=${bucketRows[0].public}, max=${bucketRows[0].file_size_limit} bytes)`);

  // --- 2. Policies -------------------------------------------------------
  console.log("\n--- storage policies ---");
  const policiesSql = fs.readFileSync(
    path.resolve("supabase", "storage-policies.sql"),
    "utf-8"
  );
  await client.query(policiesSql);
  const { rows: pols } = await client.query(
    `select policyname from pg_policies
     where schemaname = 'storage' and tablename = 'objects'
     order by policyname`
  );
  pols.forEach((p) => console.log(`  [ok] ${p.policyname}`));

  // --- 3. Hardening ------------------------------------------------------
  // The migration bookkeeping table lives in `public`, which means PostgREST
  // will happily expose it. Lock it down: RLS on with no policies is deny-all,
  // and the migration script still works because it connects as `postgres`,
  // a superuser that bypasses RLS.
  console.log("\n--- hardening ---");
  await client.query(`alter table _applied_migrations enable row level security`);
  await client.query(
    `revoke all on table _applied_migrations from anon, authenticated`
  );
  const { rows: hk } = await client.query(
    `select relrowsecurity from pg_class where relname = '_applied_migrations'`
  );
  console.log(`  _applied_migrations: rls=${hk[0]?.relrowsecurity}, grants revoked`);

  // elo_events is an internal ledger reached only through SECURITY DEFINER RPCs.
  // RLS-enabled with no policies is deny-all, which is exactly what we want.
  await client.query(`revoke all on table elo_events from anon, authenticated`);
  console.log("  elo_events: deny-all for anon/authenticated (RPC-only)");

  // --- 4. Verification ---------------------------------------------------
  console.log("\n--- tables ---");
  const { rows: tables } = await client.query(
    `select table_name from information_schema.tables
     where table_schema = 'public' order by table_name`
  );
  const present = new Set(tables.map((t) => t.table_name));
  const missingTables = EXPECTED_TABLES.filter((t) => !present.has(t));
  console.log(`  ${present.size} tables in public schema`);
  console.log(`  missing: ${missingTables.length ? missingTables.join(", ") : "none"}`);

  console.log("\n--- functions ---");
  const { rows: fns } = await client.query(
    `select p.proname from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' order by p.proname`
  );
  const fnNames = new Set(fns.map((f) => f.proname));
  const missingFns = EXPECTED_FUNCTIONS.filter((f) => !fnNames.has(f));
  console.log(`  ${fnNames.size} functions`);
  console.log(`  missing: ${missingFns.length ? missingFns.join(", ") : "none"}`);

  console.log("\n--- row level security ---");
  const { rows: rls } = await client.query(
    `select c.relname as table, c.relrowsecurity as enabled,
            coalesce((select count(*)::int from pg_policies p
                      where p.schemaname = 'public' and p.tablename = c.relname), 0) as policies
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r'
     order by c.relname`
  );
  let unprotected = 0;
  // Tables that are intentionally deny-all: RLS on, zero policies, reachable
  // only through SECURITY DEFINER functions.
  const rpcOnly = new Set(["_applied_migrations", "elo_events"]);
  rls.forEach((t) => {
    const ok = t.enabled && (t.policies > 0 || rpcOnly.has(t.table));
    if (!ok) unprotected++;
    const label = rpcOnly.has(t.table) ? " (rpc-only, deny-all)" : "";
    console.log(`  ${ok ? "[ok]  " : "[WARN]"} ${t.table.padEnd(22)} rls=${t.enabled} policies=${t.policies}${label}`);
  });

  console.log("\n--- seeded configuration ---");
  const { rows: dept } = await client.query(
    "select count(*)::int as n from taxonomy_departments"
  );
  console.log(`  departments: ${dept[0].n}`);

  // app_config is key/value: the settings live in a JSONB blob under key='system'.
  const { rows: cfg } = await client.query(
    "select value from app_config where key = 'system'"
  );
  if (cfg[0]) {
    console.log(`  admin_email:     ${cfg[0].value.admin_email}`);
    console.log(`  voting_enabled:  ${cfg[0].value.voting_enabled}`);
    console.log(`  max_energy:      ${cfg[0].value.max_energy}`);
    console.log(`  cooldown_hours:  ${cfg[0].value.cooldown_hours}`);
    if (cfg[0].value.admin_email !== "admin@rmkec.ac.in") {
      console.log("  [WARN] admin_email is not the reserved address");
      unprotected++;
    }
  } else {
    console.log("  app_config has no 'system' row - the admin console cannot unlock");
    unprotected++;
  }

  await client.end();

  console.log("\n==========================================");
  if (missingTables.length === 0 && missingFns.length === 0 && unprotected === 0) {
    console.log("DATABASE READY");
  } else {
    console.log("INCOMPLETE - see [WARN]/missing above");
    process.exitCode = 1;
  }
  console.log("==========================================");
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});