'use strict';
// 128x32 monochrome dot matrix: float buffer, drawing primitives and demo effects.
// Values are 0..1 and quantised to four shades with an ordered dither, like the 1993 displays.
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v + .5) / 16);

class Dmd {
  constructor() { this.b = new Float32Array(DW * DH); this.out = new Uint8Array(DW * DH); this.clip = [0, 0, DW, DH]; this.fire = new Float32Array(DW * (DH + 2)); this.fireT = 0; }
  clear(v = 0) { this.b.fill(v); this.clip = [0, 0, DW, DH]; }
  view(x, y, w, h) { this.clip = [x, y, x + w, y + h]; }
  full() { this.clip = [0, 0, DW, DH]; }
  px(x, y, v = 1) { x |= 0; y |= 0; const c = this.clip; if (x >= c[0] && y >= c[1] && x < c[2] && y < c[3]) this.b[y * DW + x] = v; }
  add(x, y, v) { x |= 0; y |= 0; const c = this.clip; if (x >= c[0] && y >= c[1] && x < c[2] && y < c[3]) this.b[y * DW + x] = Math.min(1, this.b[y * DW + x] + v); }
  rect(x, y, w, h, v = 1) { x = Math.floor(x); y = Math.floor(y); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.px(x + i, y + j, v); }
  frame(x, y, w, h, v = 1) { this.rect(x, y, w, 1, v); this.rect(x, y + h - 1, w, 1, v); this.rect(x, y, 1, h, v); this.rect(x + w - 1, y, 1, h, v); }
  invert(x = 0, y = 0, w = DW, h = DH) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.b[j * DW + i] = 1 - this.b[j * DW + i]; }
  dim(k) { for (let i = 0; i < this.b.length; i++) this.b[i] *= k; }
  line(x0, y0, x1, y1, v = 1) { const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)))); for (let i = 0; i <= n; i++) this.px(Math.round(lerp(x0, x1, i / n)), Math.round(lerp(y0, y1, i / n)), v); }
  disc(x, y, r, v = 1) { for (let j = Math.floor(y - r); j <= y + r; j++) for (let i = Math.floor(x - r); i <= x + r; i++) if ((i + .5 - x) ** 2 + (j + .5 - y) ** 2 <= r * r) this.px(i, j, v); }
  // text: font s/m/t/b, align -1 left, 0 centre, 1 right. outline clears a one dot border first.
  text(f, s, x, y, al = 0, v = 1, outline = false) {
    s = String(s).toUpperCase(); const w = FONT.width(f, s); x = Math.round(al === 0 ? x - w / 2 : al > 0 ? x - w : x); y = Math.round(y);
    const pass = (dx, dy, val) => { let cx = x + dx; for (const ch of s) { const g = FONT[f][ch] || FONT[f][' ']; for (let j = 0; j < g.length; j++) for (let i = 0; i < g[0].length; i++) if (g[j][i]) this.px(cx + i, y + dy + j, val); cx += g[0].length + FONT.gap[f]; } };
    if (outline) for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) if (a || b) pass(a, b, 0);
    pass(0, 0, v); return w;
  }
  fit(s, y, max = 124, x = 64, fonts = ['b', 't', 'm', 's'], v = 1, o = false) { s = String(s).toUpperCase(); const f = fonts.find(f => FONT.width(f, s) <= max) || 's'; this.text(f, s, x, y + (f === 'm' ? 3 : f === 's' ? 4 : 0) * (fonts[0] === 'b' || fonts[0] === 't' ? 1 : 0), 0, v, o); }
  tri(a, b, c, fn) {
    const x0 = Math.floor(Math.min(a[0], b[0], c[0])), x1 = Math.ceil(Math.max(a[0], b[0], c[0])), y0 = Math.floor(Math.min(a[1], b[1], c[1])), y1 = Math.ceil(Math.max(a[1], b[1], c[1]));
    const ar = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); if (Math.abs(ar) < .01) return;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + .5, py = y + .5, u = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / ar, v = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / ar;
      if (u >= 0 && v >= 0 && u + v <= 1) fn(x, y);
    }
  }
  // pixel art from artdata.js. key: how black dots are handled, 0 = opaque, 1 = transparent
  art(name, x = 0, y = 0, v = 1, key = 0) {
    const a = Dmd.cache[name] || (Dmd.cache[name] = (() => { const [w, h, s] = DMD_ART[name], q = []; for (const c of s) { const n = Dmd.B64.indexOf(c); q.push(n >> 4 & 3, n >> 2 & 3, n & 3); } return { w, h, q }; })());
    for (let j = 0; j < a.h; j++) for (let i = 0; i < a.w; i++) { const q = a.q[j * a.w + i]; if (q || !key) this.px(x + i, y + j, q / 3 * v); }
  }
  resolve() { for (let i = 0; i < this.b.length; i++) { const v = this.b[i] * 3, x = i % DW, y = i / DW | 0; this.out[i] = Math.min(3, Math.floor(v) + (v % 1 > BAYER[(y & 3) * 4 + (x & 3)] ? 1 : 0)); } return this.out; }
}

Dmd.cache = {}; Dmd.B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

const rot3 = (p, a, b, c = 0) => {
  let [x, y, z] = p, s = Math.sin(a), k = Math.cos(a); [y, z] = [y * k - z * s, y * s + z * k];
  s = Math.sin(b); k = Math.cos(b); [x, z] = [x * k + z * s, z * k - x * s];
  s = Math.sin(c); k = Math.cos(c); return [x * k - y * s, x * s + y * k, z];
};
const CUBE = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]];
const CFACE = [[0, 1, 2, 3], [5, 4, 7, 6], [4, 0, 3, 7], [1, 5, 6, 2], [4, 5, 1, 0], [3, 2, 6, 7]];

// Every effect draws in the viewport x,y,w,h at time t.
const FX = {
  boingBall(d, cx, cy, r, spin, tilt = .3, hi = 1) {
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      const u = (i + .5) / r, v = (j + .5) / r, q = u * u + v * v; if (q > 1) continue;
      const c = Math.cos(tilt), s = Math.sin(tilt), x = u * c + v * s, y = v * c - u * s, z = Math.sqrt(1 - q);
      const lon = Math.atan2(x, z) + spin, lat = Math.asin(clamp(y, -1, 1));
      const ck = (Math.floor(lon / Math.PI * 8) + Math.floor(lat / Math.PI * 8 + 40)) & 1;
      d.px(cx + i, cy + j, ck ? hi : .22 * hi);
    }
  },
  boing(d, x, y, w, h, t) {
    d.view(x, y, w, h);
    for (let i = 0; i <= w; i += 8) d.line(x + i, y, x + i, y + h - 5, .3);
    for (let j = 0; j < h - 4; j += 8) d.line(x, y + j, x + w, y + j, .3);
    d.line(x, y + h - 5, x + w, y + h - 5, .3); d.line(x, y + h - 1, x + w, y + h - 1, .3);
    const r = Math.round(h * .32), px = w - 2 * r - 2, ph = (t * 34) % (2 * px), bx = x + r + 1 + (ph < px ? ph : 2 * px - ph), by = y + h - r - 2 - Math.abs(Math.sin(t * 3)) * (h - 2 * r - 2);
    d.disc(bx + 4, by + 2, r, .12); FX.boingBall(d, Math.round(bx), Math.round(by), r, (ph < px ? -1 : 1) * t * 3); d.full();
  },
  roto(d, x, y, w, h, t, txt = 'TRSI') {
    d.view(x, y, w, h); const a = t * .9, z = 1.1 + Math.sin(t * 1.3) * .75, c = Math.cos(a) * z, s = Math.sin(a) * z;
    const tw = FONT.width('m', txt) + 4;
    if (FX._rt !== txt) { FX._rt = txt; FX._rb = [...Array(10)].map(() => Array(tw).fill(0)); let cx = 2; for (const ch of txt) { const g = FONT.m[ch]; g.forEach((r, j) => r.forEach((v, i) => { FX._rb[j + 1][cx + i] = v; })); cx += g[0].length + 1; } }
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const u = i - w / 2, v = j - h / 2, p = Math.floor(u * c - v * s + 500 * tw + t * 6), q = Math.floor(u * s + v * c + 5000);
      const odd = (Math.floor(p / tw) + Math.floor(q / 10)) & 1, b = FX._rb[q % 10][p % tw];
      d.px(x + i, y + j, b ? (odd ? 0 : 1) : (odd ? .55 : 0));
    }
    d.full();
  },
  fire(d, x, y, w, h, t, heat = 1) {
    const F = d.fire;
    if (Math.abs(t - d.fireT) > .025) {
      d.fireT = t;
      for (let i = 0; i < DW; i++) F[(DH + 1) * DW + i] = F[DH * DW + i] = Math.random() < .55 ? rnd(.8, 1.25) * heat : 0;
      for (let j = 0; j < DH; j++) for (let i = 0; i < DW; i++) { const n = (j + 1) * DW, l = i ? i - 1 : i, r = i < DW - 1 ? i + 1 : i; F[j * DW + i] = Math.max(0, (F[n + l] + F[n + i] + F[n + r] + F[Math.min(DH + 1, j + 2) * DW + i]) / 4.03 - .012 * (1.7 - heat)); }
    }
    d.view(x, y, w, h); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) d.px(x + i, y + j, clamp(F[(DH - h + j) * DW + x + i] * 1.5, 0, 1)); d.full();
  },
  vball(d, x, y, r, k = 1) { for (let j = Math.floor(-r); j <= r; j++) for (let i = Math.floor(-r); i <= r; i++) { const q = (i * i + j * j) / (r * r + .3); if (q <= 1) d.px(x + i, y + j, k * clamp(1.1 - Math.hypot(i + r * .4, j + r * .4) / (r * 1.5), .12, 1)); } },
  vectors(d, x, y, w, h, t, morph = 0) {
    d.view(x, y, w, h); const P = [];
    for (let i = 0; i < 18; i++) {
      const a = i / 18 * TAU, cube = [(i % 3 - 1) * .8, (Math.floor(i / 3) % 3 - 1) * .8, (i / 9 | 0) * 1.4 - .7], ring = [Math.cos(a), Math.sin(a * 2) * .5, Math.sin(a)];
      const m = clamp(Math.sin(t * .8) * 1.5 + .5, 0, 1); P.push(rot3(cube.map((v, k) => lerp(v, ring[k], m)), t * 1.3, t * 1.7, t * .4));
    }
    P.sort((a, b) => b[2] - a[2]); const s = h * .34;
    for (const p of P) { const k = 2.6 / (2.6 + p[2] * .8); FX.vball(d, Math.round(x + w / 2 + p[0] * s * k), Math.round(y + h / 2 + p[1] * s * k), h / 11 * k, lerp(1, .5, (p[2] + 1.3) / 2.6)); }
    d.full();
  },
  glenz(d, x, y, w, h, t) {
    d.view(x, y, w, h); const s = h * .42;
    const cube = (sc, a, b, base) => { const p = CUBE.map(v => { const q = rot3(v, a, b, a * .5), k = 3 / (3 + q[2] * .7); return [x + w / 2 + q[0] * sc * k * .62, y + h / 2 + q[1] * sc * k * .62]; });
      CFACE.forEach((f, i) => { const c = [0, 1].map(k => (p[f[0]][k] + p[f[1]][k] + p[f[2]][k] + p[f[3]][k]) / 4); for (let k = 0; k < 4; k++) if ((k + i) & 1) d.tri(p[f[k]], p[f[(k + 1) & 3]], c, (X, Y) => d.add(X, Y, base)); else d.tri(p[f[k]], p[f[(k + 1) & 3]], c, (X, Y) => d.add(X, Y, base * .35)); }); };
    cube(s * 1.05, t, t * 1.3, .33); cube(s * .55, -t * 1.4, t * .8, .5); d.full();
  },
  copper(d, x, y, w, h, t) {
    d.view(x, y, w, h);
    for (let i = 0; i < 5; i++) { const c = h / 2 + Math.sin(t * 2.1 + i * .7) * h * .4, z = Math.cos(t * 2.1 + i * .7); for (let j = -4; j <= 4; j++) { const v = 1 - Math.abs(j) / 5; d.rect(x, Math.round(y + c + j), w, 1, v * (z > 0 ? 1 : .55)); } }
    d.full();
  },
  tunnel(d, x, y, w, h, t, ox = 0) {
    d.view(x, y, w, h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const u = i + .5 - w / 2 - ox, v = (j + .5 - h / 2) * 1.05, r = Math.hypot(u, v), z = 26 / (r + .5), a = Math.atan2(v, u) / Math.PI * 6;
      const c = (Math.floor(z * 1.4 + t * 6) + Math.floor(a + t * .8 + 50)) & 1; d.px(x + i, y + j, (c ? 1 : .3) * clamp(r / (h * .55), 0, 1));
    }
    d.full();
  },
  scroller(d, x, y, w, h, t, txt = 'GREETINGS TO ALL MEGADEMO LOVERS ... ', f = 'm', amp = .3) {
    d.view(x, y, w, h); const cols = FX._sc?.k === f + txt ? FX._sc.c : (() => { const c = []; for (const ch of txt) { const g = FONT[f][ch] || FONT[f][' ']; for (let i = 0; i < g[0].length; i++) c.push(g.map(r => r[i])); c.push([]); } FX._sc = { k: f + txt, c }; return c; })();
    const hh = FONT[f].A.length;
    for (let i = 0; i < w; i++) { const c = cols[Math.floor(i + t * 40) % cols.length], o = (h - hh) / 2 + Math.sin(i * .07 + t * 4) * (h - hh) * amp; c.forEach((v, j) => { if (v) d.px(x + i, Math.round(y + o + j), 1); }); }
    d.full();
  },
  plasma(d, x, y, w, h, t) {
    d.view(x, y, w, h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const v = Math.sin(i * .16 + t * 1.7) + Math.sin(j * .28 - t * 1.3) + Math.sin((i + j) * .13 + t) + Math.sin(Math.hypot(i - w / 2 + Math.sin(t) * 12, j - h / 2) * .35 - t * 2); d.px(x + i, y + j, .5 + .5 * Math.sin(v * 1.9)); }
    d.full();
  },
  stars(d, x, y, w, h, t, sp = 1) {
    d.view(x, y, w, h);
    for (let i = 0; i < 70; i++) { const a = hash2(i, 1) * 2 - 1, b = hash2(i, 2) * 2 - 1, z = 1 - (hash2(i, 3) + t * sp * .5) % 1, k = .28 / (z + .02), z2 = Math.min(1, z + .035 * sp), k2 = .28 / (z2 + .02), X = x + w / 2, Y = y + h / 2; d.line(X + a * k * w, Y + b * k * h * 1.6, X + a * k2 * w, Y + b * k2 * h * 1.6, clamp(1.15 - z, .15, 1)); }
    d.full();
  },
  LAMER: [['00100100', '00011000', '01111110', '11011011', '11111111', '10111101', '10100101', '00011000'], ['00100100', '10011001', '11111111', '11011011', '11111111', '00111100', '01000010', '10000001']],
  lamer(d, x, y, f, v = 1) { FX.LAMER[f & 1].forEach((r, j) => { for (let i = 0; i < 8; i++) if (r[i] === '1') d.px(x + i, y + j, v); }); },
  lamers(d, x, y, w, h, t) { d.view(x, y, w, h); const f = Math.floor(t * 3); for (let r = 0; r < 2; r++) for (let i = 0; i < w / 10 - 1; i++) FX.lamer(d, x + 2 + i * 10 + (Math.sin(t * 2) * 2 | 0), y + 3 + r * 10, f + r); const sx = x + w / 2 + Math.sin(t * 1.4) * w * .35; d.rect(sx - 3, y + h - 3, 7, 2); d.rect(sx, y + h - 5, 1, 2); const by = h - 6 - (t * 40) % (h - 6); d.rect(sx, y + by, 1, 3); d.full(); },
  disk(d, x, y, big = 1, v = 1) { // 3.5" floppy, 14x14 or 22x22
    const s = big ? 22 : 14, k = s / 22; x |= 0; y |= 0; d.rect(x, y, s, s, v); d.px(x + s - 1, y, 0); d.rect(x + 5 * k, y, 12 * k, 7 * k, .35 * v); d.rect(x + 12 * k, y + k, 3 * k, 5 * k, 0); d.rect(x + 3 * k, y + 10 * k, 16 * k, s - 10 * k, .12); d.rect(x + 5 * k, y + 13 * k, 12 * k, 1, .7 * v); d.rect(x + 5 * k, y + 16 * k, 12 * k, 1, .7 * v);
  },
  moire(d, x, y, w, h, t) { d.view(x, y, w, h); const ax = w / 2 + Math.sin(t) * w * .3, ay = h / 2 + Math.cos(t * 1.3) * h * .4, bx = w / 2 + Math.sin(t * 1.7 + 2) * w * .3, by = h / 2 + Math.cos(t * .9) * h * .4; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) d.px(x + i, y + j, ((Math.hypot(i - ax, j - ay) / 3 | 0) ^ (Math.hypot(i - bx, j - by) / 3 | 0)) & 1); d.full(); },
  rasters(d, t, v = .5) { for (let y = 0; y < DH; y++) { const k = Math.sin(y * .5 + t * 9); if (k > .3) d.rect(0, y, DW, 1, v * k); } },
  galaxy(d, x, y, w, h, t) { d.view(x, y, w, h); for (let i = 0; i < 260; i++) { const r = Math.pow(hash2(i, 5), .7) * .5, a = (i & 1) * Math.PI + r * 9 + hash2(i, 6) * .9 - t * (.9 - r * .8), X = Math.cos(a) * r * w, Y = Math.sin(a) * r * h * .95 + Math.cos(a) * r * 6; d.add(x + w / 2 + X, y + h / 2 + Y, .25 + (1 - r * 2) * .5); } d.disc(x + w / 2, y + h / 2, 2.6, 1); d.full(); },
  raster(d, t, k) { for (let i = 0; i < 6; i++) { const y = 3 + i * 5; d.rect(0, y, DW, 3, .12); d.rect(0, y, (k * 6 - i) * DW, 3, i & 1 ? .6 : 1); } },
};
