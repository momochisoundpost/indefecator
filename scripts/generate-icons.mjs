// Generates crisp 4x4-supersampled 5-point paper crown PNG icons (16, 48, 128)
// with zero external dependencies.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

// 5-point BK paper crown polygon in normalized [0..1] coordinates (matches icons/icon.svg)
const CROWN_POLY = [
  [20 / 128, 94 / 128],
  [16 / 128, 48 / 128],
  [32 / 128, 64 / 128],
  [44 / 128, 40 / 128],
  [54 / 128, 60 / 128],
  [64 / 128, 32 / 128],
  [74 / 128, 60 / 128],
  [84 / 128, 40 / 128],
  [96 / 128, 64 / 128],
  [112 / 128, 48 / 128],
  [108 / 128, 94 / 128]
];

function pointInPolygon(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1];
    const xj = poly[j][0], yj = poly[j][1];
    const intersect = ((yi > py) !== (yj > py)) &&
      (px < ((xj - xi) * (py - yi)) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function roundedRectSdf(px, py, pad, radius) {
  const cx = Math.abs(px - 0.5) - (0.5 - pad - radius);
  const cy = Math.abs(py - 0.5) - (0.5 - pad - radius);
  const ox = Math.max(cx, 0);
  const oy = Math.max(cy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(cx, cy), 0) - radius;
}

function sampleColor(nx, ny) {
  const pad = 4 / 128;
  const radius = 22 / 128;
  const border = 5 / 128;
  const d = roundedRectSdf(nx, ny, pad, radius);
  if (d > 0) return [0, 0, 0, 0];

  if (pointInPolygon(nx, ny, CROWN_POLY)) {
    // Subtle cardboard brim band at the bottom of the crown
    if (ny >= 84 / 128) return [217, 159, 28, 255]; // #d99f1c
    return [245, 194, 66, 255]; // #f5c242
  }

  if (d > -border) return [52, 52, 64, 255]; // #343440
  return [28, 28, 35, 255]; // #1c1c23
}

function encodePng(size) {
  const ss = 4; // 4x4 supersampling for clean anti-aliased edges at 16px
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const nx = (x + (sx + 0.5) / ss) / size;
          const ny = (y + (sy + 0.5) / ss) / size;
          const [sr, sg, sb, sa] = sampleColor(nx, ny);
          const alpha = sa / 255;
          r += sr * alpha;
          g += sg * alpha;
          b += sb * alpha;
          a += sa;
        }
      }
      const samples = ss * ss;
      const outA = Math.round(a / samples);
      const norm = a > 0 ? (a / 255) : 1;
      const off = y * (size * 4 + 1) + 1 + x * 4;
      raw[off] = outA > 0 ? Math.round(r / norm) : 0;
      raw[off + 1] = outA > 0 ? Math.round(g / norm) : 0;
      raw[off + 2] = outA > 0 ? Math.round(b / norm) : 0;
      raw[off + 3] = outA;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0))
  ]);
}

const iconsDir = path.resolve(import.meta.dirname, "..", "icons");
fs.mkdirSync(iconsDir, { recursive: true });
for (const size of [16, 48, 128]) {
  fs.writeFileSync(path.join(iconsDir, `icon${size}.png`), encodePng(size));
}
console.log("Generated Paper Crown icons: icons/icon16.png, icon48.png, icon128.png");
