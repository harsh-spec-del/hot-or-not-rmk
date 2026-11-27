/**
 * Minimal static preview server for the `out/` export.
 *
 * `next start` refuses to run when `output: "export"` is set, and Firebase
 * Hosting does clean URLs, so we need a local server that mirrors what
 * Firebase will actually do:
 *
 *   /arena          -> out/arena.html
 *   /admin/login    -> out/admin/login.html
 *   /               -> out/index.html
 *   anything else   -> out/404.html with a 404 status
 *
 * No dependencies, so it works offline and cannot drift from the deploy.
 *
 * Usage: npm start   (or: node scripts/serve-out.mjs --port 4000)
 */

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "out");
const portArg = process.argv.indexOf("--port");
const PORT = Number(
  portArg !== -1 ? process.argv[portArg + 1] : process.env.PORT || 3000
);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".map": "application/json; charset=utf-8",
};

/** Long-lived cache only for content-hashed build output, as in firebase.json. */
function cacheControlFor(urlPath) {
  if (urlPath.startsWith("/_next/static/")) return "public, max-age=31536000, immutable";
  if (/\.(html|txt)$/.test(urlPath)) return "no-cache";
  if (/\.(svg|png|jpe?g|webp|ico|woff2)$/.test(urlPath)) return "public, max-age=31536000";
  return "no-cache";
}

/** Reject anything that would escape the export directory. */
function resolveSafe(relPath) {
  const abs = path.resolve(ROOT, "." + path.sep + relPath);
  if (abs !== ROOT && !abs.startsWith(ROOT + path.sep)) return null;
  return abs;
}

function candidates(urlPath) {
  const clean = urlPath.replace(/\/+$/, "") || "/";
  const rel = clean.replace(/^\/+/, "");
  const out = [];
  if (rel === "") {
    out.push("index.html");
  } else if (!path.extname(rel)) {
    out.push(`${rel}.html`, path.join(rel, "index.html"));
  } else {
    out.push(rel);
  }
  out.push("404.html");
  return out;
}

function send(res, status, filePath, urlPath) {
  const ext = path.extname(filePath).toLowerCase();
  const stat = fs.statSync(filePath);
  res.writeHead(status, {
    "Content-Type": TYPES[ext] || "application/octet-stream",
    "Content-Length": stat.size,
    "Cache-Control": cacheControlFor(urlPath),
  });
  fs.createReadStream(filePath).pipe(res);
}

if (!fs.existsSync(path.join(ROOT, "index.html"))) {
  console.error("No out/index.html found. Run `npm run build` first.");
  process.exit(1);
}

http
  .createServer((req, res) => {
    try {
      const urlPath = decodeURIComponent(new URL(req.url, "http://x").pathname);
      const list = candidates(urlPath);
      for (let i = 0; i < list.length; i++) {
        const abs = resolveSafe(list[i]);
        if (abs && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
          // The last candidate is always 404.html, so hitting it means miss.
          send(res, i === list.length - 1 ? 404 : 200, abs, urlPath);
          return;
        }
      }
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("404 Not Found");
    } catch (e) {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("500 " + e.message);
    }
  })
  .listen(PORT, () => {
    console.log(`Serving ${ROOT} at http://localhost:${PORT}`);
  });
