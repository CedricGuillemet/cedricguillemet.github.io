'use strict';
// The twelve adventures ("parts" of the megademo) and the video modes.
const M1 = 1e6;
const ARROWS = ['LL', 'CAP', 'LR', 'SL', 'LOCK', 'MID', 'RR', 'SR', 'RL'];

// ---- video modes: the ball is held while the player plays on the dot matrix ----
class TunnelGame { // steer left / centre / right around the walls
  constructor(g) { this.g = g; this.lane = 1; this.x = 0; this.t = 0; this.n = 0; this.need = 12; this.obs = []; this.next = 1.6; this.end = 0; this.total = 0; this.title = 'DODGE THE BLOCKS'; }
  key(k) { if (this.end) return; if (k === 'L') this.lane = Math.max(0, this.lane - 1); if (k === 'R') this.lane = Math.min(2, this.lane + 1); this.g.sfx('blip'); }
  update(dt) {
    this.t += dt; this.x = lerp(this.x, (this.lane - 1) * 30, 1 - Math.exp(-dt * 16));
    if (this.end) { this.end -= dt; return this.end <= 0; }
    if ((this.next -= dt) < 0) { this.next = Math.max(.62, 1.05 - this.n * .035); const open = irnd(3), two = this.n > 3 && Math.random() < .6; this.obs.push({ z: 1, l: [0, 1, 2].filter(i => i !== open && (two || i === (open + 1 + irnd(2)) % 3)), hit: 0 }); }
    for (const o of this.obs) { o.z -= dt * (.62 + this.n * .02);
      if (o.z < .12 && !o.hit) { o.hit = 1; if (o.l.includes(this.lane)) { this.fail = true; this.end = 1.6; this.g.sfx('crash'); } else { this.n++; this.total += M1; this.g.add(M1); this.g.sfx('ping', this.n); if (this.n >= this.need) { this.won = true; this.end = 1.6; this.g.sfx('award'); } } } }
    this.obs = this.obs.filter(o => o.z > .02);
  }
  draw(d) {
    d.clear(); FX.tunnel(d, 0, 0, DW, DH, this.t, -this.x * .35); d.dim(.42);
    for (const o of [...this.obs].sort((a, b) => b.z - a.z)) for (const l of o.l) { const k = .16 / (o.z + .04), s = clamp(24 * k, 1, 40), x = 64 - this.x * .35 + (l - 1) * 38 * k, y = 16 + 9 * k; d.rect(x - s / 2, y - s * .4, s, s * .8, 0); d.frame(x - s / 2, y - s * .4, s, s * .8, 1); if (s > 5) d.frame(x - s / 4, y - s * .2, s / 2, s * .4, .6); }
    const X = 64 + this.x * .75, b = Math.floor(this.t * 12) & 1; [[-1, 0, 3], [-3, 1, 7], [-6, 2, 13], [-6, 3, 3], [4, 3, 3]].forEach(([a, r, w]) => d.rect(X + a, 26 + r, w, 1, 1)); d.rect(X - 1, 30, 3, 1 + b, .7);
    d.text('s', this.n + '/' + this.need, 126, 1, 1, 1, true);
    if (this.end) d.fit(this.won ? 'WARPED!' : 'CRASHED', 8, 120, 64, ['b'], 1, true); else if (this.t < 1.5) d.text('m', 'DODGE THE BLOCKS', 64, 8, 0, 1, true);
  }
}

class LamerGame { // exterminate the lamers before they reach the disk drive
  constructor(g) { this.g = g; this.x = 64; this.t = 0; this.n = 0; this.need = 18; this.a = []; for (let r = 0; r < 2; r++) for (let i = 0; i < 9; i++) this.a.push([i * 11, r * 10]); this.ox = 2; this.oy = 1; this.dir = 1; this.shots = []; this.cd = 0; this.end = 0; this.total = 0; this.pops = []; }
  key(k) { if (k === 'A') this.cd = 0; }
  update(dt) {
    this.t += dt; if (this.end) { this.end -= dt; return this.end <= 0; }
    if (this.t < 1.2) return;
    const i = this.g.input; this.x = clamp(this.x + ((i.R ? 1 : 0) - (i.L ? 1 : 0)) * 74 * dt, 4, 123);
    if ((this.cd -= dt) < 0) { this.cd = .34; this.shots.push([this.x, 26]); this.g.sfx('laser'); }
    const xs = this.a.map(a => a[0]), sp = 9 + this.n * 1.5; this.ox += this.dir * sp * dt;
    if (this.ox + Math.max(...xs) + 8 > 127 && this.dir > 0 || this.ox + Math.min(...xs) < 1 && this.dir < 0) { this.dir *= -1; this.oy += 1.6; }
    for (const s of this.shots) { s[1] -= 58 * dt; for (const a of this.a) if (s[0] >= this.ox + a[0] - .5 && s[0] <= this.ox + a[0] + 8 && s[1] >= this.oy + a[1] && s[1] < this.oy + a[1] + 8) { a.dead = 1; s[1] = -9; this.n++; this.total += M1; this.g.add(M1); this.g.sfx('pop'); this.pops.push([this.ox + a[0] + 4, this.oy + a[1] + 4, .3]); break; } }
    this.a = this.a.filter(a => !a.dead); this.shots = this.shots.filter(s => s[1] > 0); this.pops = this.pops.filter(p => (p[2] -= dt) > 0);
    if (!this.a.length) { this.won = true; this.end = 1.7; this.g.sfx('award'); } else if (this.oy + Math.max(...this.a.map(a => a[1])) + 8 > 26 || this.t > 26) { this.end = 1.7; this.g.sfx('crash'); }
  }
  draw(d) {
    d.clear(); for (let i = 0; i < 24; i++) d.px(hash2(i, 9) * 128, (hash2(i, 8) * 32 + this.t * (2 + i % 4)) % 32, .33);
    const f = Math.floor(this.t * 3); for (const a of this.a) FX.lamer(d, Math.round(this.ox + a[0]), Math.round(this.oy + a[1]), f + a[1] / 10, a[1] ? 1 : .7);
    for (const s of this.shots) d.rect(s[0], s[1], 1, 3); for (const p of this.pops) for (let k = 0; k < 8; k++) d.px(p[0] + Math.cos(k * .785) * (.35 - p[2]) * 22, p[1] + Math.sin(k * .785) * (.35 - p[2]) * 22, 1);
    const X = Math.round(this.x); d.rect(X - 4, 30, 9, 2); d.rect(X - 2, 29, 5, 1); d.rect(X, 27, 1, 2);
    if (this.end) d.fit(this.won ? 'NO LAMERS!' : 'LAMERIZED', 8, 122, 64, ['t', 'm'], 1, true); else if (this.t < 1.2) d.text('m', 'KILL ALL LAMERS', 64, 20, 0, 1, true);
  }
}

class DiskGame { // follow the good disk: one of three is not a read error
  constructor(g) { this.g = g; this.t = 0; this.pos = [0, 1, 2]; this.good = irnd(3); this.sw = null; this.left = 8; this.phase = 0; this.sel = 1; this.pt = 0; this.total = 0; this.end = 0; this.px = [0, 1, 2]; }
  key(k) { if (this.phase !== 2) return; if (k === 'L') this.sel = Math.max(0, this.sel - 1); if (k === 'R') this.sel = Math.min(2, this.sel + 1); if (k === 'A') this.pick(); else this.g.sfx('blip'); }
  pick() { this.phase = 3; this.end = 2.2; this.won = this.pos[this.good] === this.sel; if (this.won) { this.total = 20 * M1; this.g.add(this.total); } this.g.sfx(this.won ? 'award' : 'crash'); }
  update(dt) {
    this.t += dt; this.pt += dt;
    if (this.phase === 0 && this.pt > 2) { this.phase = 1; this.pt = 0; }
    if (this.phase === 1) {
      if (!this.sw) { if (!this.left--) { this.phase = 2; this.pt = 0; return; } const a = irnd(3), b = (a + 1 + irnd(2)) % 3; this.sw = { a, b, t: 0, d: .24 + this.left * .035 }; this.g.sfx('drive'); }
      const s = this.sw; s.t += dt / s.d; const k = smooth(0, 1, s.t); this.px[s.a] = lerp(this.pos[s.a], this.pos[s.b], k); this.px[s.b] = lerp(this.pos[s.b], this.pos[s.a], k); s.k = Math.sin(Math.min(1, s.t) * Math.PI);
      if (s.t >= 1) { [this.pos[s.a], this.pos[s.b]] = [this.pos[s.b], this.pos[s.a]]; this.px = [...this.pos]; this.sw = null; }
    }
    if (this.phase === 2 && this.pt > 9) this.pick();
    if (this.phase === 3) { this.end -= dt; return this.end <= 0; }
  }
  draw(d) {
    d.clear(); const show = this.phase === 0 || this.phase === 3;
    for (let i = 0; i < 3; i++) { const dy = this.sw ? (i === this.sw.a ? -4 : i === this.sw.b ? 3 : 0) * this.sw.k : 0, x = Math.round(20 + this.px[i] * 34), y = Math.round(5 + dy); FX.disk(d, x, y, 1); if (show) { if (i === this.good) { d.rect(x + 3, y + 10, 16, 12, 1); d.text('m', 'OK', x + 11, y + 13, 0, 0); } else { d.rect(x + 3, y + 10, 16, 12, 0); d.line(x + 5, y + 12, x + 16, y + 20); d.line(x + 16, y + 12, x + 5, y + 20); } } }
    if (this.phase === 2 && Math.floor(this.t * 6) & 1 || this.phase === 3) { const x = 20 + this.sel * 34; d.frame(x - 2, 3, 26, 27, 1); }
    if (this.phase === 0) d.text('s', 'FOLLOW THE GOOD DISK', 64, 0, 0, 1, true);
    if (this.phase === 2) d.text('s', 'FLIPPERS SELECT - FIRE', 64, 0, 0, 1, true);
    if (this.phase === 3 && this.end < 1.4) d.fit(this.won ? 'WELL SWAPPED' : 'READ ERROR', 9, 122, 64, ['t', 'm'], 1, true);
  }
}

// ---- adventures ----
const loops = ['LL', 'RL'], ramps = ['LR', 'RR'];
const MODES = [
  { name: 'BOING!', hint: 'HIT THE BUMPERS', fx: 'boing', time: 35, need: 12, col: '#ff4040', lit: () => ['JET', 'MID'], val: m => .75 * M1 + m.n * .15 * M1, on: s => s === 'JET' },
  { name: 'ROTOZOOM', hint: 'SHOOT THE LOOPS', fx: 'roto', time: 40, need: 3, col: '#ffb020', lit: () => loops, val: m => (4 + m.n * 3) * M1, on: s => loops.includes(s) },
  { name: 'FIRE', hint: 'BURN THE RAMPS', fx: 'fire', time: 40, need: 3, col: '#ff7020', lit: () => ramps, val: m => m.v, start: m => { m.v = 10 * M1; }, tick: (m, dt) => { m.v = Math.max(3 * M1, m.v - dt * .4 * M1); }, on: (s, m) => { if (!ramps.includes(s)) return false; m.reset = 1; return true; } },
  { name: 'VECTORS', hint: 'HIT 6 TARGETS', fx: 'vectors', time: 40, need: 6, col: '#40c0ff', lit: () => ['TGT'], val: m => (2 + m.n * .5) * M1, on: s => s === 'TGT' },
  { name: 'GLENZ', hint: 'CHASE THE SHOT', fx: 'glenz', time: 45, need: 4, col: '#60ffe0', start: m => { m.i = 0; m.w = 0; }, lit: m => [['LL', 'LR', 'MID', 'RR', 'RL', 'RR', 'MID', 'LR'][m.i % 8]], tick: (m, dt) => { if ((m.w += dt) > 5) { m.w = 0; m.i++; } }, val: m => (4 + m.n * 2) * M1, on: (s, m) => { const h = MODES[4].lit(m)[0] === s; if (h) { m.i += 2; m.w = 0; } return h; } },
  { name: 'COPPER', hint: 'HIT DROP TARGETS', fx: 'copper', time: 35, need: 4, col: '#ffd040', lit: () => ['DROP', 'LOCK'], val: m => (3 + m.n) * M1, on: s => s === 'DROP' || s === 'LOCK' },
  { name: 'TUNNEL', hint: 'VIDEO PART', fx: 'tunnel', video: TunnelGame, col: '#b070ff' },
  { name: 'SCROLLER', hint: 'ALTERNATE RAMPS', fx: 'scroller', time: 45, need: 3, col: '#60ff60', lit: m => [m.n & 1 ? 'RR' : 'LR'], val: m => (5 + m.n * 2.5) * M1, on: (s, m) => MODES[7].lit(m)[0] === s },
  { name: 'PLASMA', hint: 'ALL SHOTS LIT', fx: 'plasma', time: 60, need: 8, multi: 2, col: '#ff50d0', start: m => { m.set = ['LL', 'CAP', 'LR', 'SL', 'MID', 'RR', 'SR', 'RL']; }, lit: m => m.set, val: m => (2 + m.n) * M1, on: (s, m) => { const i = m.set.indexOf(s); if (i < 0) return false; m.set.splice(i, 1); return true; } },
  { name: 'LAMERS', hint: 'VIDEO PART', fx: 'lamers', video: LamerGame, col: '#80ff40' },
  { name: 'WARP', hint: 'FOLLOW THE ARROW', fx: 'stars', time: 50, need: 3, col: '#80a0ff', lit: m => [['CAP', 'SR', 'MID'][m.n]], val: m => (5 + m.n * 3) * M1, on: (s, m) => MODES[10].lit(m)[0] === s },
  { name: 'DISK SWAP', hint: 'VIDEO PART', fx: 'moire', video: DiskGame, col: '#ffffff' },
];
const GROUPS = ['ANDROMEDA', 'FAIRLIGHT', 'SANITY', 'KEFRENS', 'MELON'];
