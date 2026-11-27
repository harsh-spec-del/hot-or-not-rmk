/**
 * Assembles public/favicon.ico from the PNGs produced by scripts/make-icons.ps1.
 *
 * Modern .ico files may embed PNG payloads directly (Windows Vista+ and every
 * current browser), which lets one file carry crisp 16/32/48 variants without
 * falling back to BMP encoding.
 *
 * Called by scripts/make-icons.ps1; run it after the PNGs exist.
 */
import fs from "node:fs";

const SIZES = [16, 32, 48];
const entries = SIZES.map((size) => ({
  size,
  data: fs.readFileSync(`public/icons/icon-${size}.png`),
}));

const HEADER_BYTES = 6;
const DIR_ENTRY_BYTES = 16;
let offset = HEADER_BYTES + DIR_ENTRY_BYTES * entries.length;

const header = Buffer.alloc(HEADER_BYTES);
header.writeUInt16LE(0, 0); // reserved, must be 0
header.writeUInt16LE(1, 2); // type: 1 = icon (2 = cursor)
header.writeUInt16LE(entries.length, 4);

const dir = Buffer.alloc(DIR_ENTRY_BYTES * entries.length);
entries.forEach((entry, i) => {
  const p = i * DIR_ENTRY_BYTES;
  dir.writeUInt8(entry.size >= 256 ? 0 : entry.size, p + 0); // width, 0 means 256
  dir.writeUInt8(entry.size >= 256 ? 0 : entry.size, p + 1); // height, 0 means 256
  dir.writeUInt8(0, p + 2); // palette colour count (0 = truecolour)
  dir.writeUInt8(0, p + 3); // reserved
  dir.writeUInt16LE(1, p + 4); // colour planes
  dir.writeUInt16LE(32, p + 6); // bits per pixel
  dir.writeUInt32LE(entry.data.length, p + 8);
  dir.writeUInt32LE(offset, p + 12);
  offset += entry.data.length;
});

fs.writeFileSync("public/favicon.ico", Buffer.concat([header, dir, ...entries.map((e) => e.data)]));

// Re-parse what we just wrote so a malformed container fails loudly here
// rather than silently in a browser.
const written = fs.readFileSync("public/favicon.ico");
const count = written.readUInt16LE(4);
const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

console.log(`  public/favicon.ico  ${written.length} bytes, ${count} entries`);
let ok = written.readUInt16LE(2) === 1 && count === entries.length;
for (let i = 0; i < count; i++) {
  const p = HEADER_BYTES + i * DIR_ENTRY_BYTES;
  const w = written.readUInt8(p) || 256;
  const len = written.readUInt32LE(p + 8);
  const off = written.readUInt32LE(p + 12);
  const isPng = written.subarray(off, off + 8).equals(pngMagic);
  const inBounds = off + len <= written.length;
  ok = ok && isPng && inBounds;
  console.log(`    ${w}x${w}  ${len} bytes  png=${isPng}  inBounds=${inBounds}`);
}
if (!ok) {
  console.error("favicon.ico failed validation");
  process.exit(1);
}
