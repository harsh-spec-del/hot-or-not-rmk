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

const WANT = process.argv.slice(2);
const list = WANT.length ? WANT : ["toggle_pause", "cast_vote", "next_duel"];

(async () => {
  const c = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await c.connect();
  for (const name of list) {
    const { rows } = await c.query(
      `select pg_get_functiondef(p.oid) as def from pg_proc p
       join pg_namespace n on n.oid=p.pronamespace
       where n.nspname='public' and p.proname=$1`,
      [name]
    );
    console.log(`\n${"=".repeat(70)}\n${name}\n${"=".repeat(70)}`);
    console.log(rows[0]?.def ?? "(not found)");
  }
  await c.end();
})();