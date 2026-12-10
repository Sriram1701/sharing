import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const outDir = path.resolve(process.cwd(), 'apps/web/public/icons');
fs.mkdirSync(outDir, { recursive: true });

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function createTeamVaultIconPng(size, maskable = false) {
  const raw = Buffer.alloc(size * (1 + size * 4));
  const pad = maskable ? size * 0.14 : 0;
  const radius = maskable ? 0 : size * 0.22;

  function insideRoundedRect(x, y) {
    if (radius <= 0) return true;
    const minX = radius;
    const maxX = size - radius;
    const minY = radius;
    const maxY = size - radius;
    if (x >= minX && x <= maxX) return true;
    if (y >= minY && y <= maxY) return true;
    const cx = x < minX ? minX : maxX;
    const cy = y < minY ? minY : maxY;
    const dx = x - cx;
    const dy = y - cy;
    return dx * dx + dy * dy <= radius * radius;
  }

  function insideCloudOrArrow(nx, ny) {
    // Normalized coordinates in [-1, 1] inside safe zone
    const scale = maskable ? 0.78 : 0.92;
    const x = nx / scale;
    const y = ny / scale;

    // Cloud union of circles + base pill
    const c1 = (x + 0.24) ** 2 + (y + 0.04) ** 2 <= 0.27 ** 2;
    const c2 = (x - 0.02) ** 2 + (y + 0.16) ** 2 <= 0.34 ** 2;
    const c3 = (x - 0.28) ** 2 + (y + 0.01) ** 2 <= 0.24 ** 2;
    const base = x >= -0.34 && x <= 0.34 && y >= -0.02 && y <= 0.24;
    const inCloud = c1 || c2 || c3 || base;

    // Upload arrow cutout in blue inside white cloud
    const stem = Math.abs(x) <= 0.055 && y >= -0.06 && y <= 0.2;
    const head = y >= -0.2 && y <= -0.02 && Math.abs(x) <= (y + 0.2) * 1.1;
    const inArrow = stem || head;

    return inCloud && !inArrow;
  }

  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0; // PNG filter type 0
    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 4;
      if (!insideRoundedRect(x + 0.5, y + 0.5)) {
        raw[px] = 0;
        raw[px + 1] = 0;
        raw[px + 2] = 0;
        raw[px + 3] = 0;
        continue;
      }
      const t = (x + y) / (2 * size);
      const r = Math.round(15 + t * (37 - 15));
      const g = Math.round(61 + t * (99 - 61));
      const b = Math.round(142 + t * (235 - 142));

      const nx = ((x - pad) / (size - 2 * pad)) * 2 - 1;
      const ny = ((y - pad) / (size - 2 * pad)) * 2 - 1;

      if (insideCloudOrArrow(nx, ny)) {
        raw[px] = 255;
        raw[px + 1] = 255;
        raw[px + 2] = 255;
        raw[px + 3] = 255;
      } else {
        raw[px] = r;
        raw[px + 1] = g;
        raw[px + 2] = b;
        raw[px + 3] = 255;
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const specs = [
  { name: 'icon-192.png', size: 192, maskable: false },
  { name: 'icon-512.png', size: 512, maskable: false },
  { name: 'icon-maskable-512.png', size: 512, maskable: true },
  { name: 'apple-touch-icon.png', size: 180, maskable: false },
];

for (const spec of specs) {
  const buf = createTeamVaultIconPng(spec.size, spec.maskable);
  fs.writeFileSync(path.join(outDir, spec.name), buf);
  console.log(`Generated ${spec.name} (${buf.length} bytes)`);
}
