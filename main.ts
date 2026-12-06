// One Egg, One Legendary Breakfast
// A program that paints a single-egg breakfast and writes it to /output/entry.png.
// Pure Node.js, no dependencies, no network, fully deterministic (seeded RNG only).
// The dish: a golden cloud egg — whipped white baked into a fluffy cloud, a glossy
// molten yolk nested in the middle — on buttered sourdough, with roasted tomato,
// chives and chilli, plated on warm ceramic in morning light. One egg, stretched
// by plain kitchen ingredients into a breakfast worth remembering.

import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { createHash } from "node:crypto";
import { dirname } from "node:path";

const W = 1024;
const H = 1024;

// ---- deterministic RNG (mulberry32) ----
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261206);

// ---- canvas (RGB, 8 bit) ----
const img = new Uint8Array(W * H * 3);

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

// Blend a colour over the pixel at (x, y) with alpha 0..1.
function px(x: number, y: number, r: number, g: number, b: number, a: number): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || iy < 0 || ix >= W || iy >= H) return;
  const o = (iy * W + ix) * 3;
  if (a >= 1) {
    img[o] = clamp255(r);
    img[o + 1] = clamp255(g);
    img[o + 2] = clamp255(b);
    return;
  }
  img[o] = clamp255(img[o] * (1 - a) + r * a);
  img[o + 1] = clamp255(img[o + 1] * (1 - a) + g * a);
  img[o + 2] = clamp255(img[o + 2] * (1 - a) + b * a);
}

type RGB = [number, number, number];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function mix(c1: RGB, c2: RGB, t: number): RGB {
  return [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
}

// Filled ellipse; shade(x, y, nx, ny) returns [r, g, b, alpha] for the pixel,
// where nx, ny are normalised coords inside the ellipse (-1..1).
function ellipse(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  shade: (x: number, y: number, nx: number, ny: number) => [number, number, number, number],
): void {
  const x0 = Math.max(0, Math.floor(cx - rx));
  const x1 = Math.min(W - 1, Math.ceil(cx + rx));
  const y0 = Math.max(0, Math.floor(cy - ry));
  const y1 = Math.min(H - 1, Math.ceil(cy + ry));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const nx = (x + 0.5 - cx) / rx;
      const ny = (y + 0.5 - cy) / ry;
      const d = nx * nx + ny * ny;
      if (d > 1) continue;
      const c = shade(x, y, nx, ny);
      px(x, y, c[0], c[1], c[2], c[3]);
    }
  }
}

function circle(
  cx: number,
  cy: number,
  r: number,
  shade: (x: number, y: number, nx: number, ny: number) => [number, number, number, number],
): void {
  ellipse(cx, cy, r, r, shade);
}

// Soft shadow: stacked ellipses, darkest in the middle, fading out.
function softShadow(cx: number, cy: number, rx: number, ry: number, strength: number): void {
  const steps = 14;
  for (let i = steps; i >= 1; i--) {
    const t = i / steps;
    ellipse(cx, cy, rx * t, ry * t, () => [30, 16, 6, strength * (1 - t) * 0.16]);
  }
}

// A straight thick line (chive strips, herb stems).
function thickLine(x0: number, y0: number, x1: number, y1: number, w: number, c: RGB, a: number): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const steps = Math.ceil(len * 2);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = x0 + dx * t;
    const y = y0 + dy * t;
    for (let oy = -w; oy <= w; oy++) {
      for (let ox = -w; ox <= w; ox++) {
        if (ox * ox + oy * oy <= w * w + w) px(x + ox, y + oy, c[0], c[1], c[2], a);
      }
    }
  }
}

// Rounded rectangle, optionally rotated around its centre. SDF-based fill.
function roundedRect(
  cx: number,
  cy: number,
  hw: number,
  hh: number,
  rad: number,
  angle: number,
  shade: (x: number, y: number, u: number, v: number) => [number, number, number, number],
): void {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const ext = Math.hypot(hw, hh) + rad + 2;
  const x0 = Math.max(0, Math.floor(cx - ext));
  const x1 = Math.min(W - 1, Math.ceil(cx + ext));
  const y0 = Math.max(0, Math.floor(cy - ext));
  const y1 = Math.min(H - 1, Math.ceil(cy + ext));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      // rotate back
      const u = dx * cos + dy * sin;
      const v = -dx * sin + dy * cos;
      const qx = Math.abs(u) - (hw - rad);
      const qy = Math.abs(v) - (hh - rad);
      const ax = Math.max(qx, 0);
      const ay = Math.max(qy, 0);
      const d = Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - rad;
      if (d > 1.5) continue;
      const c = shade(x, y, u / hw, v / hh);
      const edge = d <= 0 ? 1 : 1 - (d - 0) / 1.5;
      px(x, y, c[0], c[1], c[2], c[3] * Math.max(0, Math.min(1, edge)));
    }
  }
}

// ---- 5x7 bitmap font (letters needed for the caption) ----
const FONT: Record<string, number[]> = {
  A: [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  B: [0x1e, 0x11, 0x11, 0x1e, 0x11, 0x11, 0x1e],
  D: [0x1e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1e],
  E: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f],
  F: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x10],
  G: [0x0e, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0f],
  K: [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11],
  L: [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
  N: [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
  O: [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  R: [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
  S: [0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e],
  T: [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  Y: [0x11, 0x11, 0x11, 0x0e, 0x04, 0x04, 0x04],
  "·": [0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00],
  ".": [0x00, 0x00, 0x00, 0x00, 0x00, 0x0c, 0x0c],
  " ": [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
};

function drawText(text: string, cx: number, y: number, scale: number, c: RGB, a: number): void {
  const advance = 6 * scale;
  const total = text.length * advance - scale;
  let x = cx - total / 2;
  for (const ch of text) {
    const glyph = FONT[ch] ?? FONT[" "];
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (glyph[row] & (1 << (4 - col))) {
          for (let sy = 0; sy < scale; sy++) {
            for (let sx = 0; sx < scale; sx++) {
              px(x + col * scale + sx, y + row * scale + sy, c[0], c[1], c[2], a);
            }
          }
        }
      }
    }
    x += advance;
  }
}

// ================= the scene =================

function paint(): void {
  // -- warm wooden table: vertical gradient + plank seams + soft light --
  const top: RGB = [104, 62, 32];
  const bottom: RGB = [146, 94, 50];
  for (let y = 0; y < H; y++) {
    const t = y / (H - 1);
    const c = mix(top, bottom, t);
    // gentle warm light pooling top-left
    const lx = 1 - Math.hypot(0.5 - 0.30, t - 0.22) * 0.9;
    const lift = Math.max(0, lx) * 26;
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 3;
      img[o] = clamp255(c[0] + lift);
      img[o + 1] = clamp255(c[1] + lift);
      img[o + 2] = clamp255(c[2] + lift);
    }
  }
  // plank seams
  for (const seamY of [256, 512, 768]) {
    for (let x = 0; x < W; x++) {
      const wob = Math.sin(x * 0.01 + seamY) * 1.5;
      px(x, seamY + wob, 52, 30, 14, 0.35);
      px(x, seamY + 1 + wob, 52, 30, 14, 0.2);
    }
  }
  // faint wood grain
  for (let i = 0; i < 90; i++) {
    const gy = rand() * H;
    const gx = rand() * W;
    const len = 120 + rand() * 260;
    for (let s = 0; s < len; s++) {
      const x = gx + s;
      const y = gy + Math.sin(s * 0.02 + i) * 2;
      px(x, y, 70, 42, 20, 0.05);
    }
  }

  // -- vignette: darken the corners so the plate glows --
  ellipse(512, 512, 760, 760, (_x, _y, nx, ny) => {
    const d = Math.min(1, Math.hypot(nx, ny));
    const v = Math.max(0, d - 0.55) / 0.45;
    return [20, 10, 4, v * v * 0.28];
  });

  // -- plate shadow + plate --
  softShadow(522, 578, 400, 306, 1.0);
  ellipse(512, 552, 388, 300, (x, y, nx, ny) => {
    const d = Math.hypot(nx, ny);
    // rim ring: slightly darker band near the edge
    const rim = d > 0.86 && d <= 1 ? 1 : 0;
    const base: RGB = rim ? [232, 220, 196] : [250, 246, 236];
    // soft light from top-left
    const light = Math.max(0, 0.5 - (nx * 0.4 + ny * 0.45)) * 14;
    return [base[0] + light, base[1] + light, base[2] + light, 1];
  });
  // plate well (inner circle, barely darker, gives the dish a seat)
  ellipse(512, 552, 330, 252, (_x, _y, nx, ny) => {
    const d = Math.hypot(nx, ny);
    const edge = Math.max(0, d - 0.92) / 0.08;
    return [238, 230, 210, edge * 0.55];
  });

  // -- sourdough toast: golden rounded slab, tilted -6 degrees --
  const toastAngle = -0.10;
  roundedRect(512, 566, 215, 148, 42, toastAngle, (x, y, u, v) => {
    // crumb gradient: golden centre, deeper toast toward the crust
    const edge = Math.max(Math.abs(u), Math.abs(v));
    const c = mix([233, 186, 104], [196, 128, 52], Math.pow(edge, 1.6));
    // toasting blotches
    const blotch = Math.sin(x * 0.05 + y * 0.043) * Math.sin(x * 0.021 - y * 0.03);
    const warm = blotch > 0.78 ? 10 : 0;
    return [c[0] + warm, c[1] + warm * 0.6, c[2] - warm * 0.4, 1];
  });
  // crust edge: darker outline of the same slab
  roundedRect(512, 566, 215, 148, 42, toastAngle, (_x, _y, u, v) => {
    const edge = Math.max(Math.abs(u), Math.abs(v));
    return [150, 88, 30, edge > 0.93 ? 0.85 : 0];
  });
  // char specks on the toast
  for (let i = 0; i < 46; i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand());
    const x = 512 + Math.cos(a) * r * 190;
    const y = 566 + Math.sin(a) * r * 128;
    circle(x, y, 1 + rand() * 2.2, () => [122, 66, 22, 0.25 + rand() * 0.25]);
  }

  // -- roasted tomato wedges on the plate, beside the toast --
  function tomato(cx: number, cy: number, rx: number, ry: number, rot: number): void {
    ellipse(cx, cy, rx, ry, (x, y, nx, ny) => {
      const d = Math.hypot(nx, ny);
      const c = mix([224, 84, 52], [168, 38, 26], Math.pow(d, 1.4));
      const gloss = Math.max(0, 0.6 - Math.hypot(nx + 0.35, ny + 0.4)) * 60;
      return [c[0] + gloss, c[1] + gloss * 0.5, c[2] + gloss * 0.4, 1];
    });
    // inner flesh ring
    ellipse(cx, cy, rx * 0.62, ry * 0.62, () => [232, 106, 66, 0.9]);
    ellipse(cx, cy, rx * 0.34, ry * 0.34, () => [240, 140, 90, 0.9]);
    // seeds
    for (let i = 0; i < 5; i++) {
      const a = rot + (i / 5) * Math.PI * 2;
      circle(cx + Math.cos(a) * rx * 0.42, cy + Math.sin(a) * ry * 0.42, 3.5, () => [250, 190, 120, 0.95]);
    }
    // glisten
    ellipse(cx - rx * 0.3, cy - ry * 0.35, rx * 0.28, ry * 0.18, () => [255, 210, 170, 0.5]);
  }
  tomato(322, 700, 74, 52, 0.4);
  tomato(716, 694, 68, 48, 2.2);

  // -- melting butter pat on the toast corner --
  roundedRect(668, 640, 34, 22, 8, 0.35, (_x, _y, u, v) => {
    const c = mix([255, 222, 110], [240, 190, 60], Math.max(Math.abs(u), Math.abs(v)));
    return [c[0], c[1], c[2], 1];
  });
  ellipse(676, 632, 16, 6, () => [255, 240, 170, 0.85]);

  // -- the cloud egg: a fluffy mound of whipped white --
  const cloudCx = 512;
  const cloudCy = 516;
  // base mound
  ellipse(cloudCx, cloudCy + 8, 168, 118, (x, y, nx, ny) => {
    const d = Math.hypot(nx, ny);
    const c = mix([255, 250, 238], [240, 222, 188], Math.pow(d, 1.5));
    const light = Math.max(0, 0.5 - (nx * 0.35 + ny * 0.5)) * 10;
    return [c[0] + light, c[1] + light, c[2] + light, 1];
  });
  // whipped bumps: overlapping circles with soft top light
  const bumps: Array<[number, number, number]> = [];
  for (let i = 0; i < 30; i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * 0.92;
    const bx = cloudCx + Math.cos(a) * r * 138;
    const by = cloudCy + Math.sin(a) * r * 92 - 6;
    const br = 34 + rand() * 32;
    bumps.push([bx, by, br]);
  }
  for (const [bx, by, br] of bumps) {
    circle(bx, by, br, (_x, _y, nx, ny) => {
      const d = Math.hypot(nx, ny);
      const c = mix([255, 252, 244], [238, 220, 184], Math.pow(d, 1.6));
      return [c[0], c[1], c[2], 0.6];
    });
  }
  // soft top light washing over the whole cloud, blending the bumps together
  ellipse(cloudCx, cloudCy - 18, 150, 96, (_x, _y, nx, ny) => {
    const d = Math.hypot(nx, ny);
    return [255, 252, 246, Math.max(0, 0.55 - d * 0.45)];
  });
  // toasted golden peaks on the bumps' upper edges
  for (let i = 0; i < 16; i++) {
    const [bx, by, br] = bumps[Math.floor(rand() * bumps.length)];
    const px0 = bx + (rand() - 0.5) * br;
    const py0 = by - br * (0.35 + rand() * 0.4);
    ellipse(px0, py0, 8 + rand() * 12, 5 + rand() * 7, () => {
      const gold: RGB = [216, 154, 52];
      return [gold[0], gold[1], gold[2], 0.5 + rand() * 0.3];
    });
  }

  // -- the yolk: glossy, molten, the star of the plate --
  const yolkCx = 512;
  const yolkCy = 500;
  const yolkR = 68;
  // soft contact shadow under the yolk
  ellipse(yolkCx, yolkCy + yolkR * 0.55, yolkR * 0.95, yolkR * 0.4, () => [150, 90, 20, 0.25]);
  circle(yolkCx, yolkCy, yolkR, (x, y, nx, ny) => {
    const d = Math.hypot(nx, ny);
    const c = mix([255, 205, 64], [240, 140, 8], Math.pow(d, 1.3));
    return [c[0], c[1], c[2], 1];
  });
  // yolk gloss: bright specular blob top-left + thin rim light
  ellipse(yolkCx - 22, yolkCy - 24, 26, 15, () => [255, 236, 170, 0.9]);
  ellipse(yolkCx - 24, yolkCy - 26, 12, 7, () => [255, 250, 220, 0.95]);
  circle(yolkCx, yolkCy, yolkR, (x, y, nx, ny) => {
    const d = Math.hypot(nx, ny);
    const rim = d > 0.9 ? (d - 0.9) / 0.1 : 0;
    return [200, 100, 0, rim * 0.35];
  });
  // a slow yolk drip hugging the cloud, just below the yolk's edge
  ellipse(540, 556, 17, 20, () => [244, 150, 12, 0.95]);
  circle(540, 572, 15, () => [244, 150, 12, 0.95]);
  ellipse(536, 548, 7, 10, () => [255, 210, 90, 0.8]);

  // -- chives, chilli flakes, flaky salt over the dish --
  const greens: RGB = [62, 122, 46];
  for (let i = 0; i < 22; i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand());
    const x = cloudCx + Math.cos(a) * r * 150;
    const y = cloudCy + Math.sin(a) * r * 100;
    const ang = rand() * Math.PI;
    const len = 10 + rand() * 14;
    thickLine(x, y, x + Math.cos(ang) * len, y + Math.sin(ang) * len, 1.6, greens, 0.95);
  }
  // chives on the tomato
  thickLine(300, 688, 332, 700, 1.6, greens, 0.95);
  thickLine(700, 682, 728, 694, 1.6, greens, 0.95);
  // chilli flakes
  for (let i = 0; i < 26; i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand());
    const x = cloudCx + Math.cos(a) * r * 165;
    const y = cloudCy + Math.sin(a) * r * 112;
    circle(x, y, 1.5 + rand() * 1.8, () => [168, 35, 15, 0.95]);
  }
  // flaky salt
  for (let i = 0; i < 30; i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand());
    const x = cloudCx + Math.cos(a) * r * 170;
    const y = cloudCy + Math.sin(a) * r * 115;
    px(x, y, 255, 255, 250, 0.9);
    px(x + 1, y, 255, 255, 250, 0.7);
  }
  // a parsley sprig resting on the plate rim
  thickLine(690, 760, 730, 730, 2, [52, 104, 40], 0.95);
  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    const x = 690 + (730 - 690) * t;
    const y = 760 + (730 - 760) * t;
    circle(x + 8, y - 6, 7, () => [58, 118, 44, 0.95]);
    circle(x - 6, y + 4, 6, () => [52, 104, 40, 0.95]);
  }

  // -- steam rising from the hot dish --
  for (const [sx, phase, amp] of [
    [452, 0.0, 16],
    [512, 1.8, 20],
    [574, 3.4, 15],
  ] as Array<[number, number, number]>) {
    for (let y = 430; y >= 268; y -= 2) {
      const t = (430 - y) / 162;
      const x = sx + Math.sin(y * 0.03 + phase) * amp * (0.4 + t);
      const a = 0.13 * Math.sin(Math.PI * Math.min(1, t * 1.15));
      circle(x, y, 13 + t * 8, () => [255, 250, 240, a]);
    }
  }

  // -- caption, stamped on the table below the plate --
  drawText("ONE EGG · ONE LEGENDARY BREAKFAST", 512, 946, 3, [58, 34, 16], 0.55);
  drawText("ONE EGG · ONE LEGENDARY BREAKFAST", 512, 944, 3, [247, 232, 200], 0.95);

  // -- a whisper of grain, for a photographic feel --
  for (let i = 0; i < 9000; i++) {
    const x = Math.floor(rand() * W);
    const y = Math.floor(rand() * H);
    const o = (y * W + x) * 3;
    const n = (rand() - 0.5) * 7;
    img[o] = clamp255(img[o] + n);
    img[o + 1] = clamp255(img[o + 1] + n);
    img[o + 2] = clamp255(img[o + 2] + n);
  }
}

// ================= PNG encoder (RGB, 8-bit, adaptive row filter) =================

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function encodePNG(): Uint8Array {
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, W);
  v.setUint32(4, H);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = W * 3;
  const raw = new Uint8Array((stride + 1) * H);
  const prev = new Uint8Array(stride);
  for (let y = 0; y < H; y++) {
    const row = img.subarray(y * stride, (y + 1) * stride);
    // candidate filters: 0 none, 1 sub, 2 up — pick the smallest signed sum
    const cands: Array<[number, number, Uint8Array]> = [];
    for (const f of [0, 1, 2]) {
      const buf = new Uint8Array(stride);
      let score = 0;
      for (let i = 0; i < stride; i++) {
        let pred = 0;
        if (f === 1) pred = i >= 3 ? row[i - 3] : 0;
        else if (f === 2) pred = prev[i];
        const d = (row[i] - pred) & 0xff;
        buf[i] = d;
        score += Math.abs(d >= 128 ? d - 256 : d);
      }
      cands.push([score, f, buf]);
    }
    cands.sort((a, b) => a[0] - b[0]);
    const [/* bestScore */, fid, best] = cands[0];
    raw[y * (stride + 1)] = fid;
    raw.set(best, y * (stride + 1) + 1);
    prev.set(row);
  }

  const idat = deflateSync(raw, { level: 9 });
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const parts = [sig, chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", new Uint8Array(0))];
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

// ================= main =================

function main(): void {
  const outPath = process.argv[2] ?? "/output/entry.png";
  paint();
  const png = encodePNG();
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, png);
  const sha = createHash("sha256").update(png).digest("hex");
  console.log(JSON.stringify({ path: outPath, bytes: png.length, sha256: sha, width: W, height: H }));
}

main();
