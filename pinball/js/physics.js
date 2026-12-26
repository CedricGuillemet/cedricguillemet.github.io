'use strict';
// Fixed-step ball physics. Ball layers: 0 = table, 1 = on a ramp rail, 2 = mini playfield, 3 = held in a scoop.
const STEP = 1 / 1000, VMAX = 1050;

class Physics {
  constructor(emit) {
    this.emit = emit;            // emit(id, ball, speed)
    this.balls = []; this.time = 0; this.nextId = 1;
    this.segs = []; this.miniSegs = [];
    this.plunge = 0; this.flippersOn = true; this.live = true;
    this.anim = { bump: [0, 0, 0], sling: [0, 0], tgt: Array(6).fill(0), gate: 0 };
    this.spin = { a: 0, v: 0, acc: 0 };
    this.cap = { y: T.captive.y, v: 0 };
    this.tilt = 0;               // mini playfield tilt, -1..1
    this.debounce = {};
    const f = T.flip, rad = Math.PI / 180;
    this.flips = [
      { x: f.x, y: f.y, rest: f.rest * rad, up: f.up * rad, a: f.rest * rad, w: 0, on: false },
      { x: MIR - f.x, y: f.y, rest: Math.PI - f.rest * rad, up: Math.PI - f.up * rad, a: Math.PI - f.rest * rad, w: 0, on: false }];
    const line = (list, pts, o = {}, close) => {
      const n = pts.length - (close ? 0 : 1);
      for (let i = 0; i < n; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length], s = Object.assign({ x1: a[0], y1: a[1], x2: b[0], y2: b[1], e: .42, hw: .5, on: true }, o);
        s.dx = s.x2 - s.x1; s.dy = s.y2 - s.y1; s.l2 = s.dx * s.dx + s.dy * s.dy;
        const m = BR + s.hw + 1;
        s.bx0 = Math.min(s.x1, s.x2) - m; s.bx1 = Math.max(s.x1, s.x2) + m; s.by0 = Math.min(s.y1, s.y2) - m; s.by1 = Math.max(s.y1, s.y2) + m;
        list.push(s);
      }
      return list[list.length - 1];
    };
    const L = (p, o, c) => line(this.segs, p, o, c);
    L(T.outer); L(T.shooterWall); L(T.rightWall); L([[299, 470], [316, 470]], { e: .1 });
    for (const k in T.solids) L(T.solids[k], {}, true);
    T.thin.forEach(p => L(p, { hw: 1 }));
    [T.sling, mir(T.sling)].forEach((s, i) => { L([s[0], s[1], s[2]], { e: .5 }); L([s[0], s[2]], { e: .5, id: 'sling' + i, kick: 300 }); });
    this.gate = L(T.gate, { e: .2, oneway: true });
    this.post = L(T.post, { e: .15 }); this.post.on = false;
    T.dem.forEach((y, i) => { L([[T.targetX + 1, y - 7], [T.targetX + 1, y + 7]], { e: .55, id: 'tgt' + i, hw: 1 }); L([[T.eneX - 1, y - 7], [T.eneX - 1, y + 7]], { e: .55, id: 'tgt' + (i + 3), hw: 1 }); });
    this.drops = T.osc.map(([a, b], i) => L([[a, T.oscY], [b, T.oscY]], { e: .4, id: 'osc' + i, hw: 1.5 }));
    line(this.miniSegs, T.mini.walls, { e: .4 });
  }
  add(x, y, vx = 0, vy = 0, o = {}) {
    const b = Object.assign({ id: this.nextId++, x, y, vx, vy, layer: 0, s: 0, sv: 0, rail: null, inside: new Set(), still: 0, sx: x, sy: y, rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], cool: 0 }, o);
    this.balls.push(b); return b;
  }
  remove(b) { const i = this.balls.indexOf(b); if (i >= 0) this.balls.splice(i, 1); }
  toRail(b, name, v) { b.layer = 1; b.rail = T.rails[name]; b.s = 0; b.sv = v; b.made = false; }
  release(b, x, y, vx, vy) { b.layer = 0; b.x = x; b.y = y; b.vx = vx; b.vy = vy; b.held = null; b.cool = .5; }
  inShooter() { return this.balls.find(b => b.layer === 0 && b.x > 300 && b.y > 440); }
  launch(p) { const b = this.inShooter(); if (b && b.y > 455) { b.vy = -(500 + 400 * p); return true; } return false; }
  nudge(dx) { for (const b of this.balls) if (b.layer === 0 && b.x < 299) { b.vx += dx; b.vy -= 55; } }

  hit(id, b, v) {
    if (v < 18) return;
    const k = id + b.id;
    if (this.time - (this.debounce[k] ?? -9) < .12) return;
    this.debounce[k] = this.time; this.emit(id, b, v);
  }

  advance(dt) { const n = Math.min(40, Math.round(dt / STEP)); for (let i = 0; i < n; i++) this.step(STEP); this.after(n * STEP); }

  after(dt) {
    const A = this.anim, k = Math.exp(-dt * 9);
    ['bump', 'sling', 'tgt'].forEach(n => A[n] = A[n].map(v => v * k)); A.gate *= k;
    for (const b of this.balls) { // rolling rotation (Rodrigues), used to texture the Boing balls
      const v = Math.hypot(b.vx, b.vy); if (v < 1 || b.layer === 3) continue;
      const a = -v * dt / BR * .55, x = -b.vy / v, y = b.vx / v, c = Math.cos(a), s = Math.sin(a), t = 1 - c, r = b.rot;
      const m = [t * x * x + c, t * x * y, s * y, t * x * y, t * y * y + c, -s * x, -s * y, s * x, c], o = [];
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o.push(m[i * 3] * r[j] + m[i * 3 + 1] * r[3 + j] + m[i * 3 + 2] * r[6 + j]);
      b.rot = o;
    }
  }

  step(dt) {
    this.time += dt;
    this.flips.forEach((f, i) => {
      const t = f.on && this.flippersOn ? f.up : f.rest, d = t - f.a, sp = f.on && this.flippersOn ? 19 : 11;
      if (Math.abs(d) <= sp * dt) { f.a = t; f.w = 0; } else { f.w = Math.sign(d) * sp; f.a += f.w * dt; }
    });
    const sp = this.spin; sp.v *= 1 - dt * .9; sp.a += sp.v * dt; sp.acc += Math.abs(sp.v) * dt;
    if (sp.acc > Math.PI) { sp.acc -= Math.PI; if (Math.abs(sp.v) > 3) this.emit('spin'); }
    const c = this.cap;
    c.v += G_ACC * dt; c.y += c.v * dt;
    if (c.y > T.captive.y) { c.y = T.captive.y; c.v = c.v > 30 ? -c.v * .25 : 0; }
    if (c.y < T.captive.top) { c.y = T.captive.top; c.v *= -.4; this.emit('captive'); }
    for (const b of [...this.balls]) {
      if (b.cool > 0) b.cool -= dt;
      if (b.layer === 0) this.stepTable(b, dt); else if (b.layer === 1) this.stepRail(b, dt); else if (b.layer === 2) this.stepMini(b, dt);
    }
    const B = this.balls;
    for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) {
      const a = B[i], b = B[j]; if (a.layer !== b.layer || (a.layer !== 0 && a.layer !== 2)) continue;
      const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy; if (d2 >= 4 * BR * BR || d2 < 1e-6) continue;
      const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, p = (2 * BR - d) / 2;
      a.x -= nx * p; a.y -= ny * p; b.x += nx * p; b.y += ny * p;
      const v = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny; if (v < 0) { const q = v * .93; a.vx += q * nx; a.vy += q * ny; b.vx -= q * nx; b.vy -= q * ny; }
    }
  }

  // Collides a ball with a point/normal. (sx,sy) is the surface velocity.
  bounce(b, nx, ny, pen, e, sx = 0, sy = 0) {
    b.x += nx * pen; b.y += ny * pen;
    const vn = (b.vx - sx) * nx + (b.vy - sy) * ny;
    if (vn >= 0) return 0;
    const k = -vn < 28 ? 0 : e, tx = -ny, ty = nx, vt = (b.vx - sx) * tx + (b.vy - sy) * ty;
    const fr = clamp(vt * .02, .02 * vn, -.02 * vn);
    b.vx -= (1 + k) * vn * nx + fr * tx; b.vy -= (1 + k) * vn * ny + fr * ty;
    return -vn;
  }

  collideSegs(b, list) {
    for (const s of list) {
      if (!s.on || b.x < s.bx0 || b.x > s.bx1 || b.y < s.by0 || b.y > s.by1) continue;
      const t = clamp(((b.x - s.x1) * s.dx + (b.y - s.y1) * s.dy) / s.l2, 0, 1), px = s.x1 + s.dx * t, py = s.y1 + s.dy * t;
      let nx = b.x - px, ny = b.y - py; const d = Math.hypot(nx, ny), R = BR + s.hw;
      if (d >= R || d < 1e-6) continue;
      if (s.oneway) { // open for balls coming from below/right (the shooter lane)
        const gx = s.dy, gy = -s.dx, l = Math.hypot(gx, gy);
        if (b.vx * gx / l + b.vy * gy / l > -1 || (nx * gx + ny * gy) < 0) { this.anim.gate = 1; continue; }
      }
      nx /= d; ny /= d;
      const v = this.bounce(b, nx, ny, R - d, s.e);
      if (s.id && v) {
        if (s.kick && v > 45 && t > .08 && t < .92 && this.live) { b.vx += nx * s.kick; b.vy += ny * s.kick; this.anim.sling[+s.id[5]] = 1; }
        this.hit(s.id, b, v);
      }
    }
  }

  stepTable(b, dt) {
    b.vy += G_ACC * dt;
    const dr = 1 - .06 * dt; b.vx *= dr; b.vy *= dr;
    const sp = Math.hypot(b.vx, b.vy); if (sp > VMAX) { b.vx *= VMAX / sp; b.vy *= VMAX / sp; }
    const py = b.y; b.x += b.vx * dt; b.y += b.vy * dt;
    this.collideSegs(b, this.segs);
    for (let i = 0; i < 3; i++) {
      const o = T.bumpers[i], dx = b.x - o.x, dy = b.y - o.y, d = Math.hypot(dx, dy);
      if (d < o.r + BR && d > 0) {
        const v = this.bounce(b, dx / d, dy / d, o.r + BR - d, .5);
        if (v && this.live) { const k = Math.max(0, 300 + rnd(60) - (b.vx * dx + b.vy * dy) / d); b.vx += k * dx / d; b.vy += k * dy / d; this.anim.bump[i] = 1; this.hit('jet' + i, b, 99); }
      }
    }
    for (const f of this.flips) {
      const dx = Math.cos(f.a), dy = Math.sin(f.a), t = clamp((b.x - f.x) * dx + (b.y - f.y) * dy, 0, T.flip.len);
      const cx = f.x + dx * t, cy = f.y + dy * t, nx = b.x - cx, ny = b.y - cy, d = Math.hypot(nx, ny), R = BR + lerp(T.flip.r0, T.flip.r1, t / T.flip.len);
      if (d < R && d > 0) { const sx = -(cy - f.y) * f.w, sy = (cx - f.x) * f.w; this.bounce(b, nx / d, ny / d, R - d, f.w ? .28 : .38, sx, sy); if (f.w && f.on) b.aim = .03; }
    }
    if (b.aim > 0 && (b.aim -= dt) <= 0) this.assist(b);
    { // captive ball
      const c = this.cap, dx = b.x - T.captive.x, dy = b.y - c.y, d = Math.hypot(dx, dy);
      if (d < 2 * BR && d > 0) {
        const nx = dx / d, ny = dy / d; b.x += nx * (2 * BR - d); b.y += ny * (2 * BR - d);
        const v = b.vx * nx + (b.vy - c.v) * ny;
        if (v < 0) { const j = -1.9 * v / (1 + ny * ny); b.vx += j * nx; b.vy += j * ny; c.v -= j * ny; this.hit('capHit', b, -v); }
      }
    }
    const S = T.spinner; if (b.x > S.x0 && b.x < S.x1 && (py - S.y) * (b.y - S.y) < 0) this.spin.v = -b.vy * .09;
    // ramps
    if (b.vy < -60 && b.y < 236 && b.y > 224 && b.cool <= 0) {
      if (b.x > 65 && b.x < 94) return this.toRail(b, 'RL', Math.hypot(b.vx * .5, b.vy));
      if (b.x > 206 && b.x < 238) return this.toRail(b, 'RR', Math.hypot(b.vx * .5, b.vy));
    }
    if (b.cool <= 0) for (const k in T.scoops) {
      const o = T.scoops[k]; if (Math.hypot(b.x - o.x, b.y - o.y) < o.r) { b.layer = 3; b.held = k; b.x = o.x; b.y = o.y; b.vx = b.vy = 0; this.emit(k, b); return; }
    }
    for (const s of T.sensors) {
      const inn = b.x > s.x0 && b.x < s.x1 && b.y > s.y0 && b.y < s.y1;
      if (inn && !b.inside.has(s.id)) { b.inside.add(s.id); if (!s.up || b.vy < 0) this.emit(s.id, b, sp); } else if (!inn) b.inside.delete(s.id);
    }
    if (b.y > 516) { this.remove(b); this.emit('drain', b); return; }
    // ball search: free anything that rests somewhere it should not
    b.still += dt;
    if (Math.abs(b.x - b.sx) + Math.abs(b.y - b.sy) > 5) { b.still = 0; b.sx = b.x; b.sy = b.y; }
    const cradled = (this.flips[0].on || this.flips[1].on) && b.y > 400 && !this.flips.some(f => Math.abs(b.x - f.x) < 4); // a ball balancing on a pivot is not a cradle
    if (b.still > 3 && !cradled && !(b.x > 299 && b.y > 440)) { b.vx += rnd(-160, 160); b.vy -= rnd(120, 260); b.still = 1; }
  }

  // Gentle aim assist: bends a clean flipper shot part of the way towards the closest shot entrance.
  assist(b) {
    const v = Math.hypot(b.vx, b.vy); if (b.vy > -300 || b.y > 455) return;
    let best = .065, da = 0;
    for (const [tx, ty] of T.aims) {
      const dx = tx - b.x, dy = ty - b.y, t = Math.hypot(dx, dy) / v, a = Math.atan2(dy - .5 * G_ACC * t * t, dx) - Math.atan2(b.vy, b.vx);
      if (Math.abs(a) < best) { best = Math.abs(a); da = a; }
    }
    da *= .75; const c = Math.cos(da), s = Math.sin(da), x = b.vx; b.vx = x * c - b.vy * s; b.vy = x * s + b.vy * c;
  }

  stepRail(b, dt) {
    const r = b.rail, i = clamp(Math.floor(b.s), 0, r.len - 1), tx = r.x[i + 1] - r.x[i], ty = r.y[i + 1] - r.y[i];
    b.sv += (G_ACC * ty - (b.s < r.climbS ? 130 : 0) - b.sv * .25) * dt;
    if (b.s >= r.climbS) { b.sv = clamp(b.sv, 70, 330); if (!b.made) { b.made = true; const to = this.emit('ramp' + r.name, b); if (to) return this.toRail(b, to, Math.max(150, b.sv)); } }
    b.s += b.sv * dt;
    b.x = lerp(r.x[i], r.x[i + 1], b.s - i); b.y = lerp(r.y[i], r.y[i + 1], b.s - i); b.vx = tx * b.sv; b.vy = ty * b.sv;
    if (b.s <= 0) { b.layer = 0; b.x = r.x[0]; b.y = r.y[0] + 2; b.vx = rnd(-20, 20); b.vy = Math.max(60, -b.sv); b.cool = .1; this.emit('rampFail', b); }
    else if (b.s >= r.len) {
      b.x = r.x[r.len]; b.y = r.y[r.len];
      if (r.name === 'BRIDGE') { b.layer = 2; b.vx = rnd(-30, 30); b.vy = 30; b.inside.clear(); this.emit('miniIn', b); }
      else { b.layer = 0; b.vx = 0; b.vy = 60; b.cool = .1; this.emit('wireOut', b); }
    }
  }

  stepMini(b, dt) {
    b.vy += 95 * dt; b.vx += this.tilt * 240 * dt; b.vx *= 1 - .5 * dt; b.vy *= 1 - .5 * dt;
    b.x += b.vx * dt; b.y += b.vy * dt;
    this.collideSegs(b, this.miniSegs);
    T.mini.lights.forEach(([x, y], i) => { const inn = Math.hypot(b.x - x, b.y - y) < 10, id = 'ml' + i; if (inn && !b.inside.has(id)) { b.inside.add(id); this.emit('mini', b, i); } else if (!inn) b.inside.delete(id); });
    for (const [x, y] of T.mini.holes) if (Math.hypot(b.x - x, b.y - y) < T.mini.hr) { this.toRail(b, 'EXIT', 90); this.emit('miniHole', b); return; }
    b.still += dt; if (b.still > 12) { b.vy += 80; b.still = 9; }
    if (b.y > 231) { b.still = 0; this.toRail(b, 'EXIT', 90); this.emit('miniOut', b); }
  }
}
