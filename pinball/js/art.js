'use strict';
// Composes the table pixel art at 1:1 (no anti-aliasing) from the baked paintings and the physics geometry.
const rgb = c => c[0] === '#' ? (c.length === 4 ? [1, 2, 3].map(i => parseInt(c[i] + c[i], 16)) : [1, 3, 5].map(i => parseInt(c.substr(i, 2), 16))) : c;

class Pix {
  constructor(w, h) { this.w = w; this.h = h; this.d = new Uint8Array(w * h * 4); }
  static from(img, w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingEnabled = false; g.drawImage(img, 0, 0, w, h); const p = new Pix(w, h); p.d.set(g.getImageData(0, 0, w, h).data); return p; }
  set(x, y, c, a = 1) {
    x = Math.floor(x); y = Math.floor(y); if (x < 0 || y < 0 || x >= this.w || y >= this.h || a <= 0) return;
    const i = (y * this.w + x) * 4, d = this.d, A = d[i + 3] / 255, o = a + A * (1 - a);
    for (let k = 0; k < 3; k++) d[i + k] = (c[k] * a + d[i + k] * A * (1 - a)) / o; d[i + 3] = o * 255;
  }
  get(x, y) { const i = (clamp(y | 0, 0, this.h - 1) * this.w + clamp(x | 0, 0, this.w - 1)) * 4; return [this.d[i], this.d[i + 1], this.d[i + 2]]; }
  mul(x, y, k) { if (x < 0 || y < 0 || x >= this.w || y >= this.h) return; const i = ((y | 0) * this.w + (x | 0)) * 4; for (let q = 0; q < 3; q++) this.d[i + q] *= k; }
  mark(x, y, v) { if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.d[((y | 0) * this.w + (x | 0)) * 4 + 3] = v; }
  rect(x, y, w, h, c, a = 1) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c, a); }
  text(f, s, x, y, c, o = {}) { // o.align -1/0/1, o.shear, o.a
    s = String(s); const w = FONT.width(f, s), x0 = x; x = Math.round(x - (o.align === 0 ? w / 2 : o.align === 1 ? w : 0));
    for (const ch of s) { const g = FONT[f][ch] || FONT[f][' ']; g.forEach((r, j) => r.forEach((v, i) => { if (v) { const X = x + i; this.set(X, y + j + Math.round((X - x0) * (o.shear || 0)), c, o.a ?? 1); } })); x += g[0].length + FONT.gap[f]; }
  }
  each(x0, y0, x1, y1, f) { for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(this.h - 1, Math.ceil(y1)); y++) for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(this.w - 1, Math.ceil(x1)); x++) f(x, y); }
}
const inPoly = (p, x, y) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, yi] = p[i], [xj, yj] = p[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
const box = (p, m = 0) => [Math.min(...p.map(v => v[0])) - m, Math.min(...p.map(v => v[1])) - m, Math.max(...p.map(v => v[0])) + m, Math.max(...p.map(v => v[1])) + m];
// distance to a polyline and the unit vector away from it
const lineDist = (p, x, y, close) => {
  let best = 1e9, nx = 0, ny = 0; const n = p.length - (close ? 0 : 1);
  for (let i = 0; i < n; i++) { const a = p[i], b = p[(i + 1) % p.length], dx = b[0] - a[0], dy = b[1] - a[1], t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1), ex = x - a[0] - dx * t, ey = y - a[1] - dy * t, d = Math.hypot(ex, ey); if (d < best) { best = d; nx = ex / (d || 1); ny = ey / (d || 1); } }
  return [best, nx, ny];
};
const METAL = ['#10142c', '#3a4470', '#7f8fc4', '#dfe8ff', '#8a98c8', '#414b78'].map(rgb);

const Art = {
  async load() { const im = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; }); const [a, b] = await Promise.all([im(ART_TABLE), im(ART_PLASTIC)]); this.src = Pix.from(a, W, TH); this.plastic = Pix.from(b, W, 183); },

  build() {
    this.base = this.src; this.lit = new Pix(W, TH); this.over = new Pix(W, TH);
    const B = this.base; for (let i = 3; i < B.d.length; i += 4) B.d[i] = 255;    // alpha 255 = free floor, live effects may show here
    this.shadows(); this.outside(); this.solids(); this.metal(); this.holes(); this.lamps(); this.slings();
    this.ramps(); this.mini(); this.sprites();
    return this;
  },

  shadows() {
    const B = this.base, sh = new Uint8Array(W * TH), polys = [...Object.values(T.solids), T.sling, mir(T.sling)];
    for (const p of polys) { const q = p.map(([x, y]) => [x + 4, y + 7]), b = box(q); B.each(...b, (x, y) => { if (inPoly(q, x + .5, y + .5)) sh[y * W + x] = 1; }); }
    for (const k in T.rails) { const r = T.rails[k]; r.x.forEach((x, i) => { const up = i < r.climbS ? i / r.climbS : 1, w = i < r.climbS ? 7 : 3; for (let j = -w; j <= w; j++) for (let q = -w; q <= w; q++) { const X = Math.round(x + 5 * up + j), Y = Math.round(r.y[i] + 9 * up + q); if (X >= 0 && X < W && Y >= 0 && Y < TH) sh[Y * W + X] = 1; } }); }
    B.each(0, 0, W - 1, TH - 1, (x, y) => { if (sh[y * W + x]) B.mul(x, y, .5); });
  },

  // cabinet side, shooter lane and apron
  outside() {
    const B = this.base, O = [...T.outer, [316, 516], [299, 516], [299, 520], [60, 520]], lane = [[299, 100], [316, 80], [316, 516], [299, 516]];
    const apL = [[-1, 446], [6, 440], [60, 512], [60, 521], [-1, 521]], apR = [[299, 440], [299, 521], [245, 521], [245, 512]], wedge = [[299, 364], [299, 258], [289, 282], [289, 346]], wl = [[6, 364], [6, 258], [16, 282], [16, 346]];
    B.each(0, 0, W - 1, TH - 1, (x, y) => {
      const X = x + .5, Y = y + .5;
      if (inPoly(lane, X, Y)) { const c = (Math.floor(y / 2) + Math.floor(Math.abs(x - 307.5) / 2)) % 12, k = c < 2 ? 1 : .35; B.set(x, y, [30 * k + 10, 34 * k + 10, 110 * k + 14]); B.mark(x, y, 128); }
      else if (inPoly(apL, X, Y) || inPoly(apR, X, Y)) { const v = (x + y & 3) === 0 ? 34 : 24; B.set(x, y, [v, v * .9, v * 2.1]); B.mark(x, y, 128); }
      else if (inPoly(wedge, X, Y) || inPoly(wl, X, Y)) { B.set(x, y, [30, 24, 74]); B.mark(x, y, 128); }
      else if (!inPoly(O, X, Y)) { const v = hash2(x >> 1, y >> 3) * 10; B.set(x, y, [16 + v, 14 + v, 44 + v * 2]); B.mark(x, y, 128); }
    });
    const r = c => rgb(c);
    // left apron: logo plate. right apron: DF0: floppy drive
    ['MEGA', 'DEMO'].forEach((s, i) => { B.text('m', s, 5 + i * 5, 478 + i * 10, r('#000')); B.text('m', s, 4 + i * 5, 477 + i * 10, r(i ? '#ffb040' : '#ff5070')); });
    B.text('s', '3 BALLS', 6, 500, r('#8090d0')); B.text('s', 'PER GAME', 6, 507, r('#8090d0'));
    B.rect(264, 488, 33, 22, r('#0a0a1c')); B.rect(265, 489, 31, 20, r('#b8b09c')); B.rect(265, 489, 31, 1, r('#e8e2d0')); B.rect(265, 508, 31, 1, r('#7a7464'));
    B.rect(268, 494, 25, 3, r('#1a1820')); B.rect(276, 493, 9, 5, r('#8a8474')); B.rect(277, 495, 7, 1, r('#1a1820')); B.rect(288, 501, 5, 3, r('#6a6454')); B.text('s', 'DF0:', 268, 501, r('#5a5448'));
    // lane guides on the shooter lane
    for (let y = 130; y < 440; y += 26) for (let i = 0; i < 5; i++) { B.set(307 - i, y + i, r('#5a78ff')); B.set(308 + i, y + i, r('#5a78ff')); }
  },

  solids() {
    const B = this.base, P = this.plastic, tint = { left: [1.05, .85, 1.15], right: [.8, .95, 1.2], mid: [1.1, .8, .9] };
    for (const k in T.solids) {
      const p = T.solids[k], b = box(p, 1);
      B.each(...b, (x, y) => {
        if (!inPoly(p, x + .5, y + .5)) return; const [d, nx, ny] = lineDist(p, x + .5, y + .5, true), lum = nx * .55 + ny * .83, c = P.get(x, (y * .92 + (k === 'right' ? 20 : 0)) % 183);
        let v; if (d < 1) v = [8, 8, 24]; else if (d < 2.2) v = lum > .1 ? [150, 170, 255] : lum < -.4 ? [22, 20, 60] : [70, 74, 150]; else if (d < 3.2) v = lum > .1 ? [80, 90, 190] : [34, 32, 90];
        else v = c.map((q, i) => q * .62 * tint[k][i] + [10, 8, 26][i]);
        B.set(x, y, v); B.mark(x, y, 128);
      });
    }
    const t = (f, s, x, y, c, o) => { B.text(f, s, x + 1, y + 1, [4, 4, 20], o); B.text(f, s, x, y, rgb(c), o); };
    'MEGADEMO'.split('').forEach((c, i) => t('m', c, 254, 92 + i * 11, ['#ff5070', '#ff7050', '#ff9040', '#ffb040', '#ffd040', '#e0f060', '#90f090', '#50e0e0'][i], { align: 0 }));
    t('s', 'SCENE', 145, 178, '#ffd060', { align: 0 });
    // screws
    for (const [x, y] of [[98, 212], [196, 212], [213, 214], [264, 214], [270, 190], [187, 64], [196, 36], [84, 40], [165, 218]]) if (inPoly(T.solids.left, x, y) || inPoly(T.solids.right, x, y) || inPoly(T.solids.mid, x, y)) { B.rect(x - 1, y - 2, 3, 5, METAL[1]); B.rect(x - 2, y - 1, 5, 3, METAL[1]); B.rect(x - 1, y - 1, 3, 3, METAL[2]); B.set(x - 1, y - 1, METAL[3]); B.set(x, y, METAL[0]); B.set(x + 1, y + 1, METAL[0]); }
  },

  stroke(P, pts, r, close, ramp = METAL, mark) {
    const b = box(pts, r + 1);
    P.each(...b, (x, y) => { const [d, nx, ny] = lineDist(pts, x + .5, y + .5, close); if (d > r) return; const l = (nx * .6 + ny * .8) * d / r; P.set(x, y, ramp[d > r - .7 ? (l < 0 ? 1 : 0) : l < -.15 ? 3 : l < .3 ? 2 : 1]); if (mark) P.mark(x, y, mark); });
  },
  metal() {
    const B = this.base, s = (p, r, c, m) => this.stroke(B, p, r, c, m, 128);
    s(T.outer, 2); s(T.shooterWall, 1.6); s(T.rightWall, 2);
    const rub = ['#101020', '#803048', '#e06080', '#ffd0e0', '#c04868', '#601830'].map(rgb), brass = ['#1c1004', '#6a4010', '#d09030', '#fff0b0', '#a87020', '#503008'].map(rgb);
    T.thin.forEach((p, i) => s(p, 1.8, false, i > 4 ? METAL : brass));
    [[24, 386], [281, 386]].forEach(([x, y]) => { for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) if (i * i + j * j < 11) { B.set(x + i, y + j, rub[i + j < -2 ? 3 : i + j < 2 ? 2 : 1]); B.mark(x + i, y + j, 128); } });
  },
  holes() {
    const B = this.base, h = (x, y, r, name) => B.each(x - r - 2, y - r - 2, x + r + 2, y + r + 2, (X, Y) => { const d = Math.hypot(X + .5 - x, Y + .5 - y), l = (X - x + Y - y) / r; if (d > r + 1.6) return; B.set(X, Y, d > r ? METAL[l < -.3 ? 3 : l < .5 ? 2 : 1] : d > r - 2 && l > .6 ? [40, 40, 90] : [3, 2, 10]); B.mark(X, Y, 128); });
    for (const k in T.scoops) h(T.scoops[k].x, T.scoops[k].y, 6.4);
  },

  insert(l) {
    const w = l.w, h = l.h, c = rgb(l.color), arrow = l.shape === 'arrow', col = arrow ? [255, 255, 255] : c, put = (x, y, dim, lit) => { const X = Math.floor(l.x - w / 2) + x, Y = Math.floor(l.y - h / 2) + y + (l.shape === 'rect' ? Math.round((x - w / 2) * l.ang) : 0); this.base.set(X, Y, dim); this.base.mark(X, Y, 64); if (lit) this.lit.set(X, Y, lit); };
    const mix = (a, k, b = [6, 6, 24]) => a.map((v, i) => v * k + b[i] * (1 - k)), white = [255, 255, 255];
    let glyph = null; if (l.label) { const f = 's', tw = FONT.width(f, l.label), x0 = Math.round((w - tw) / 2), y0 = Math.ceil((h - 5) / 2); glyph = new Set(); let x = x0; for (const ch of l.label) { FONT.s[ch].forEach((r, j) => r.forEach((v, i) => v && glyph.add((y0 + j) * 100 + x + i))); x += 4; } }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let e; // distance to the edge in pixels, negative = outside
      if (l.shape === 'rect') { e = Math.min(x, y, w - 1 - x, h - 1 - y); if ((x === 0 || x === w - 1) && (y === 0 || y === h - 1)) continue; }
      else if (l.shape === 'circ') e = Math.floor(w / 2 + .25 - Math.hypot(x + .5 - w / 2, y + .5 - h / 2)); else { const hh = Math.ceil(h * .58), half = y < hh ? (y + 1) / hh * w / 2 : w * .24, s = y - (h - 1); e = Math.floor(Math.min(half - Math.abs(x + .5 - w / 2) + .5, -s, y < hh ? 9 : 9)); if (y === hh - 1 && Math.abs(x + .5 - w / 2) > w * .24) e = 0; }
      if (e < 0) continue;
      const g = glyph?.has(y * 100 + x), shine = (h - y) / h;
      put(x, y, e === 0 ? [4, 4, 16] : g ? mix(col, .75) : mix(col, .16 + .12 * shine), e === 0 ? mix(col, .55) : g ? [10, 6, 20] : mix(col, e === 1 && y < h / 2 ? .45 : .95 - .25 * (1 - shine), white));
    }
  },
  lamps() { LAMPS.forEach(l => this.insert(l)); },

  slings() {
    const B = this.base; [T.sling, mir(T.sling)].forEach((p, i) => {
      B.each(...box(p, 2), (x, y) => { if (!inPoly(p, x + .5, y + .5)) return; const c = this.plastic.get((x * 1.3 + i * 90) % W, (y * 1.1) % 183); B.set(x, y, c.map((v, k) => v * .7 + [60, 10, 40][k] * (i ? .3 : 1))); B.mark(x, y, 128); });
      this.stroke(B, p, 2, true, ['#1a1030', '#806080', '#e0d0e8', '#ffffff', '#b0a0c0', '#605070'].map(rgb), 128);
      const s = i ? 'C64' : 'AGA', x = i ? 244 : 50; B.text('s', s, x + 1, 405, [0, 0, 0]); B.text('s', s, x, 404, rgb(i ? '#a0b0ff' : '#ffc060'));
      p.forEach(([x, y]) => { B.rect(x - 1, y - 1, 3, 3, METAL[2]); B.set(x - 1, y - 1, METAL[3]); });
    });
  },

  // ramps, habitrails and other things that cover the ball
  ramps() {
    const O = this.over, wire = (r, i0, col = METAL) => {
      const L = 5; for (let i = i0; i < r.len; i++) { const tx = r.x[i + 1] - r.x[i], ty = r.y[i + 1] - r.y[i], q = Math.hypot(tx, ty) || 1, nx = -ty / q, ny = tx / q;
        if (i % 14 === 6) for (let j = -L; j <= L; j++) O.set(r.x[i] + nx * j, r.y[i] + ny * j, col[j & 1 ? 1 : 2]);
        for (const s of [-L, L]) { const x = Math.floor(r.x[i] + nx * s), y = Math.floor(r.y[i] + ny * s); O.set(x + 1, y + 1, col[0]); O.set(x, y, col[(i % 9) < 3 ? 3 : 2]); } }
    };
    const climb = (r, c, name) => {
      const n = r.climbS + 26, pts = r.x.slice(0, n).map((x, i) => [x, r.y[i]]), b = box(pts, 13);
      O.each(...b, (x, y) => {
        let bi = 0, bd = 1e9; for (let i = 0; i < n; i++) { const d = (pts[i][0] - x - .5) ** 2 + (pts[i][1] - y - .5) ** 2; if (d < bd) { bd = d; bi = i; } }
        bd = Math.sqrt(bd); const w = lerp(11.5, 7.5, smooth(0, 60, bi)); if (bd > w || (bi === 0 && y > pts[0][1] + 1)) return;
        const left = pts[bi][0] > x, k = 1 - bi / n; if (bd > w - 1) O.set(x, y, [10, 10, 40]); else if (bd > w - 2.2) O.set(x, y, left ? [235, 245, 255] : c.map(v => v * .8)); else {
          const lat = x - pts[bi][0], che = (Math.round(bi + Math.abs(lat) * .9) % 16) < 3 && bi < r.climbS - 12; O.set(x, y, che ? c : c.map(v => v * .4 + 20), che ? .85 : ((x + y) & 1 ? .5 : .38)); if (Math.abs(lat + w * .45) < 1) O.set(x, y, [255, 255, 255], .28); }
      });
      const [ex, ey] = pts[0]; for (let i = -12; i <= 12; i++) { O.set(ex + i, ey + 1, [255, 255, 255]); O.set(ex + i, ey + 2, [90, 100, 150]); }
      const tw = FONT.width('s', name) + 4; O.rect(Math.round(ex - tw / 2), ey - 14, tw, 9, [8, 8, 30]); O.rect(Math.round(ex - tw / 2) + 1, ey - 13, tw - 2, 7, c.map(v => v * .55)); O.text('s', name, ex, ey - 12, [255, 255, 255], { align: 0 });
    };
    const R = T.rails; wire(R.EXIT, 0); climb(R.RL, [255, 70, 110], 'TRACK'); climb(R.RR, [60, 170, 255], 'LINE'); wire(R.RL, R.RL.climbS + 18); wire(R.RR, R.RR.climbS + 18); wire(R.BRIDGE, 0, ['#1c1004', '#7a4a10', '#d8a040', '#fff0b0', '#a87020', '#503008'].map(rgb));
  },

  // the mini playfield: THE COMPO, a big disk with bugs for holes, on glass above the left orbit
  mini() {
    const O = this.over, p = T.mini.walls, col = rgb('#30ffb0');
    O.each(...box(p, 2), (x, y) => {
      if (!inPoly(p, x + .5, y + .5)) return; const g = (y % 12 === 0 || (x - 37) % 12 === 0); O.set(x, y, g ? [40, 190, 170] : [6, 26, 60], g ? .55 : (x + y & 1 ? .66 : .56));
      if (Math.abs(x + y - 150) < 5 || Math.abs(x + y - 162) < 2) O.set(x, y, [255, 255, 255], .12);
    });
    this.stroke(O, p.slice(1, -1), 1.8);
    for (const [x, y] of T.mini.holes) O.each(x - 8, y - 8, x + 8, y + 8, (X, Y) => { const d = Math.hypot(X + .5 - x, Y + .5 - y); if (d < 6) O.set(X, Y, [4, 2, 8]); else if (d < 7.3) O.set(X, Y, X + Y < x + y ? [255, 120, 100] : [140, 20, 40]); });
    T.mini.lights.forEach(([x, y]) => O.each(x - 6, y - 6, x + 6, y + 6, (X, Y) => { const d = Math.hypot(X + .5 - x, Y + .5 - y); if (d < 3.6) O.set(X, Y, col.map(v => v * .3)); else if (d < 4.8) O.set(X, Y, [6, 14, 24]); }));
    O.rect(13, 73, 49, 11, [6, 14, 30]); O.rect(14, 74, 47, 9, col.map(v => v * .35)); O.text('s', 'THE COMPO', 37, 76, [230, 255, 240], { align: 0 });
    O.text('s', 'PARTY', 37, 224, col, { align: 0 });
  },

  // small moving parts, 128x64 atlas: A.spr[name] = [x, y, w, h]
  sprites() {
    const S = this.atlas = new Pix(128, 64), spr = this.spr = {}, cell = (n, x, y, w, h) => (spr[n] = [x, y, w, h]);
    'DEMENE'.split('').forEach((c, i) => { const x = i * 10; cell('tgt' + i, x, 49, 9, 15); S.rect(x, 49, 9, 15, [12, 8, 20]); S.rect(x + 1, 50, 7, 13, rgb(i < 3 ? '#d02840' : '#2868d8')); S.rect(x + (i < 3 ? 7 : 1), 50, 1, 13, [255, 255, 255]); S.text('s', c, x + 2 + (i > 2), 54, [255, 255, 255]); });
    'OSC'.split('').forEach((c, i) => { const x = 50 + i * 18; cell('osc' + i, x, 0, 16, 10); S.rect(x, 0, 16, 10, [20, 10, 4]); S.rect(x + 1, 1, 14, 2, rgb('#fff0a0')); S.rect(x + 1, 3, 14, 6, rgb('#d08020')); S.text('s', c, x + 8, 4, [30, 10, 0], { align: 0 }); });
    cell('white', 104, 0, 4, 4); S.rect(104, 0, 4, 4, [255, 255, 255]);
    cell('spring', 110, 0, 9, 40); for (let y = 0; y < 40; y++) for (let x = 0; x < 9; x++) { const w = (y + x / 3) % 4; S.set(110 + x, y, w < 1.2 ? METAL[3] : w < 2.4 ? METAL[2] : METAL[0]); }
    cell('tip', 50, 12, 11, 5); S.rect(50, 12, 11, 5, METAL[0]); S.rect(51, 13, 9, 3, rgb('#ff5060')); S.rect(51, 13, 9, 1, [255, 200, 200]);
    // bumper skirt
    cell('skirt', 0, 18, 31, 31); S.each(0, 18, 30, 48, (x, y) => { const d = Math.hypot(x - 15, y - 33), a = Math.atan2(y - 33, x - 15), l = (x - 15 + y - 33) / 20; if (d > 14.6) return; S.set(x, y, d > 13.4 ? [8, 8, 24] : d > 11.6 ? METAL[l < -.3 ? 3 : l < .4 ? 2 : 1] : (Math.floor(a / TAU * 16 + 16) & 1) ? [240, 240, 255] : [200, 30, 60]); });
  },
};
