// Generates the PWA icons (opaque PNG, full-bleed square; iOS rounds the corners).
// No dependencies: shapes are drawn per pixel and encoded with node:zlib.
// Run: npm run icons   Output: public/<app>/icons/icon-<size>.png
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const SIZES = [180, 192, 512]; // 180 = apple-touch-icon, 192/512 = manifest
const SUPERSAMPLING = 4; // 4 × 4 samples per pixel for smooth edges

const WHITE = [255, 255, 255];
const INK = [71, 85, 105];

/** Receipt: paper with a zigzag bottom edge and printed lines. */
function receipt(x, y) {
  const zigzag = 0.8 - 0.035 * Math.abs(((x - 0.3) / 0.08) % 1 - 0.5) * 2;
  if (x < 0.3 || x > 0.7 || y < 0.18 || y > zigzag) return null;
  const lines = [
    [0.29, 0.36, 0.56],
    [0.39, 0.36, 0.64],
    [0.49, 0.36, 0.6],
  ];
  for (const [top, left, right] of lines) {
    if (y >= top && y <= top + 0.035 && x >= left && x <= right) return INK;
  }
  if (y >= 0.62 && y <= 0.67 && x >= 0.36 && x <= 0.64) return INK; // total line
  return WHITE;
}

/** Counter: a plus sign. */
function plus(x, y) {
  const dx = Math.abs(x - 0.5);
  const dy = Math.abs(y - 0.5);
  return (dx <= 0.07 && dy <= 0.26) || (dy <= 0.07 && dx <= 0.26) ? WHITE : null;
}

const ICONS = {
  'receipt-calculator': { background: [37, 99, 235], paint: receipt },
  'receipt-lab': { background: [15, 118, 110], paint: receipt },
  counter: { background: [79, 70, 229], paint: plus },
};

function render(size, { background, paint }) {
  const rowLength = 1 + size * 3; // filter byte + RGB
  const raw = Buffer.alloc(rowLength * size);
  const n = SUPERSAMPLING;
  for (let py = 0; py < size; py++) {
    raw[py * rowLength] = 0; // filter: none
    for (let px = 0; px < size; px++) {
      const sum = [0, 0, 0];
      for (let sy = 0; sy < n; sy++) {
        for (let sx = 0; sx < n; sx++) {
          const color = paint((px + (sx + 0.5) / n) / size, (py + (sy + 0.5) / n) / size) ?? background;
          for (let c = 0; c < 3; c++) sum[c] += color[c];
        }
      }
      for (let c = 0; c < 3; c++) raw[py * rowLength + 1 + px * 3 + c] = Math.round(sum[c] / (n * n));
    }
  }
  return encodePng(size, raw);
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([length, typeAndData, crc]);
}

function encodePng(size, raw) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // colour type: RGB (opaque)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const [app, icon] of Object.entries(ICONS)) {
  const dir = new URL(`../../public/${app}/icons/`, import.meta.url);
  mkdirSync(dir, { recursive: true });
  for (const size of SIZES) {
    writeFileSync(new URL(`icon-${size}.png`, dir), render(size, icon));
  }
  console.log(`${app}: ${SIZES.map((s) => `icon-${s}.png`).join(', ')}`);
}
