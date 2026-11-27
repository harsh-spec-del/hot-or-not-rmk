import fs from "node:fs";
import pg from "pg";

function readEnv() {
  const out = {};
  for (const line of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line.trim());
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}

const env = readEnv();
const redacted = env.DATABASE_URL.replace(/:\/\/([^:]+):([^@]+)@/, "://$1:***@");
console.log("trying:", redacted);

const db = new pg.Client({
  connectionString: env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 15000,
});

try {
  await db.connect();
  const { rows } = await db.query("select version() as v, current_database() as db, current_user as u");
  console.log("CONNECT OK");
  console.log("  database:", rows[0].db);
  console.log("  user    :", rows[0].u);
  console.log("  version :", rows[0].v.split(",")[0]);
  await db.end();
} catch (e) {
  console.log("CONNECT FAILED");
  console.log("  code   :", e.code ?? "(none)");
  console.log("  message:", e.message);
  try { await db.end(); } catch {}
  process.exitCode = 1;
}
