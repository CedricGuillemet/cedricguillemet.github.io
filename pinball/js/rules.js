'use strict';
// Game rules. DOM free: sound goes through this.audio, high scores through this.store.
const SAVE_KEY = 'megademo-pinball-hiscores';
const DEFAULT_HI = [['TRS', 500 * M1], ['AND', 350 * M1], ['FLT', 250 * M1], ['SNT', 175 * M1], ['KEF', 100 * M1]];

class Game {
  constructor(audio, store) {
    this.audio = audio || { sfx() { }, music() { } }; this.store = store;
    this.dmd = new Dmd(); this.phys = new Physics((id, b, v) => this.on(id, b, v));
    this.input = { L: false, R: false }; this.state = 'attract'; this.t = 0; this.players = []; this.cur = 0;
    this.timers = []; this.scenes = []; this.flash = 0; this.flashCol = [1, 1, 1]; this.shake = [0, 0]; this.lampV = {}; this.arrowCol = {};
    this.charge = 0; this.charging = false; this.credits = 0; this.fxKind = 'galaxy'; this.pulse = {}; this.attractT = 0; this.lastMusic = '';
    this.resetBall();
    try { this.hi = JSON.parse(store.getItem(SAVE_KEY)) } catch { } if (!Array.isArray(this.hi) || this.hi.length !== 5) this.hi = DEFAULT_HI.map(h => [...h]);
    this.music('attract');
  }
  get p() { return this.players[this.cur]; }
  sfx(n, v) { this.audio.sfx(n, v); }
  music(n) { if (n !== this.lastMusic) { this.lastMusic = n; this.audio.music(n); } }
  after(s, fn, tag = 'ball') { this.timers.push({ s, fn, tag }); }
  cancel(tag) { this.timers = this.timers.filter(t => t.tag !== tag); }
  add(n) { if (!this.p || this.tilted) return; const p = this.p; p.score += n; if (!p.replay && p.score >= 300 * M1) { p.replay = true; this.awardXB('REPLAY'); } }
  lightShow(col = [1, 1, 1], v = 1) { this.flash = Math.max(this.flash, v); this.flashCol = col; }
  resetBall() {
    this.mode = null; this.mb = null; this.queue = 0; this.serveT = 0; this.saveT = 0; this.saveUsed = false; this.tilted = false; this.warn = 0; this.bob = 0; this.skill = null;
    this.hurry = null; this.jets = 0; this.combo = 0; this.comboT = 0; this.rampsBall = 0; this.loopsBall = 0; this.video = null; this.path = null; this.jackLit = false; this.autoT = 0; this.nudgeT = 0; this.pathT = 0;
  }
  newPlayer() { return { score: 0, ball: 1, demo: Array(9).fill(false), trsi: Array(4).fill(false), bx: 1, played: Array(12).fill(false), sel: irnd(12), groups: 0, groupLit: false, greet: false, locks: 0, lockLit: 0, locked: 0, boings: 0, caps: 0, ramps: 0, xb: 0, xbLit: 0, modes: 0, pathLit: false, paths: 0, guru: false, inl: [false, false], hurryLit: false, replay: false, best: 0 }; }

  // ---- game flow ----
  start() {
    if (this.state === 'attract') { this.players = [this.newPlayer()]; this.cur = 0; this.state = 'play'; this.timers = []; this.scenes = []; this.phys.balls = []; this.sfx('start'); this.lightShow([.6, .8, 1]); this.startBall(); }
    else if (this.state === 'play' && this.players.length < 4 && this.p.ball === 1 && this.cur === 0 && this.phys.inShooter()) { this.players.push(this.newPlayer()); this.sfx('start'); this.show(6, 1.6, d => { d.clear(); FX.copper(d, 0, 0, DW, DH, this.t); d.fit('PLAYER ' + this.players.length, 8, 124, 64, ['b', 't'], 1, true); }); }
    else if (this.state === 'entry') this.entryKey('A');
  }
  startBall() {
    this.resetBall(); this.cancel('ball'); this.phys.live = this.phys.flippersOn = true; this.phys.balls = [];
    this.phys.drops.forEach(d => d.on = true); this.serve(1); this.skill = { lane: irnd(4), t: 0 }; this.music('main');
    this.show(5, 2.2, (d, t) => { d.clear(); FX.stars(d, 0, 0, DW, DH, this.t, .7); d.dim(.6); d.text('t', this.players.length > 1 ? `PLAYER ${this.cur + 1}` : `BALL ${this.p.ball}`, 64, 3, 0, 1, true); d.text('m', this.players.length > 1 ? 'BALL ' + this.p.ball : 'SKILL SHOT LIT', 64, 21, 0, 1, true); });
  }
  serve(n, auto = false) { this.queue += n; this.autoServe = auto; }
  inPlay() { return this.phys.balls.length + this.queue; }
  drained() {
    this.sfx('drain');
    if (this.tilted) { if (!this.inPlay()) this.endBall(); return; }
    if (this.mb && this.mb.save > 0) { this.serve(1, true); return; }
    if (!this.mb && this.saveT > 0 && !this.saveUsed) { this.saveUsed = true; this.saveT = 0; this.serve(1, true); this.sfx('save'); this.show(7, 2.2, (d, t) => { d.clear(); d.art('lamer', t < .3 ? Math.round(-32 + t * 107) : 0, 0); d.fit('BALL SAVED', 3, 94, 80, ['t'], 1, true); d.text('m', "DON'T BE LAME", 80, 21, 0, 1, true); }); return; }
    if (this.mb && this.inPlay() <= 1) this.endMultiball();
    if (!this.inPlay()) this.endBall();
  }
  endBall() {
    if (this.state !== 'play') return;
    this.state = 'bonus'; this.cancel('ball'); this.scenes = []; this.phys.flippersOn = false; if (this.mode) this.endMode(false, true); this.hurry = null; this.music('none');
    const p = this.p;
    const next = () => {
      if (p.xb > 0) { p.xb--; this.show(8, 2, d => { d.clear(); FX.rasters(d, this.t, .4); d.text('t', 'SHOOT AGAIN', 64, 9, 0, 1, true); }); this.sfx('award'); this.after(2, () => { this.state = 'play'; this.startBall(); }, 'flow'); return; }
      p.ball++; this.cur = (this.cur + 1) % this.players.length;
      if (this.p.ball > 3) { this.cur = 0; this.gameOver(); } else { this.state = 'play'; this.startBall(); }
    };
    if (this.tilted) { this.after(1.2, next, 'flow'); return; }
    const rows = [['RAMPS', this.rampsBall, 250000], ['LOOPS', this.loopsBall, 250000], ['GROUPS', p.groups, 500000], ['ADVENTURES', p.modes, M1]];
    const sum = rows.reduce((a, r) => a + r[1] * r[2], 0) + 100000, total = sum * p.bx; let k = 0;
    rows.forEach((r, i) => this.after(.15 + i * .62, () => { this.sfx('bonus', i); this.show(8, 9, d => { d.clear(); d.text('m', 'BONUS', 64, 1, 0, .6); d.text('m', r[1] + ' ' + r[0], 64, 11); d.text('m', fmt(r[1] * r[2]), 64, 22); }); }, 'flow'));
    this.after(2.7, () => { this.sfx('award'); this.add(total); this.show(8, 9, d => { d.clear(); FX.copper(d, 0, 0, DW, DH, this.t); d.dim(.5); d.text('m', `TOTAL BONUS ${p.bx}X`, 64, 2, 0, 1, true); d.fit(fmt(total), 14, 124, 64, ['b', 't'], 1, true); }); }, 'flow');
    p.bxNext = 1; this.after(4.5, () => { this.scenes = []; p.bx = 1; p.trsi.fill(false); next(); }, 'flow');
  }
  gameOver() {
    this.state = 'over'; this.phys.balls = []; const list = this.players.map((p, i) => [p.score, i]).filter(([s]) => s > this.hi[4][1]).sort((a, b) => b[0] - a[0]);
    const go = () => { if (!list.length) return this.finish(); const [score, i] = list.shift(); this.state = 'entry'; this.music('attract'); this.entry = { score, i, s: ['A', 'A', 'A'], pos: 0, done: go }; };
    this.sfx('over'); this.after(.3, go, 'flow');
  }
  entryKey(k) {
    const e = this.entry, A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.- '; if (!e || e.end) return;
    if (k === 'A') { this.sfx('ping', e.pos); if (++e.pos > 2) { e.end = true; const row = [e.s.join(''), e.score]; this.hi.push(row); this.hi.sort((a, b) => b[1] - a[1]); this.hi.length = 5; e.rank = this.hi.indexOf(row) + 1; try { this.store.setItem(SAVE_KEY, JSON.stringify(this.hi)); } catch { } this.sfx('award'); this.after(2.5, e.done, 'flow'); } else e.s[e.pos] = e.s[e.pos - 1]; }
    else { e.s[e.pos] = A[(A.indexOf(e.s[e.pos]) + (k === 'R' ? 1 : A.length - 1)) % A.length]; this.sfx('blip'); }
  }
  finish() {
    this.state = 'over'; this.entry = null; this.music('none');
    this.show(9, 5.5, (d, t) => { d.clear(); if (t < 2.6) { d.art('sadrobot', 0, 0, t < 1.2 ? 1 : .5); if (t > 1.2) d.fit('GAME OVER', 8, 126, 64, ['b', 't'], 1, true); } else { FX.disk(d, 6, 5, 1); d.text('m', 'PLEASE INSERT', 80, 4); d.text('m', 'DISK 2 IN DF0:', 80, 14); if (Math.floor(t * 4) & 1) d.text('s', 'JUST KIDDING', 80, 26); } });
    this.after(5.5, () => { this.state = 'attract'; this.attractT = 0; this.music('attract'); }, 'flow');
  }

  // ---- input ----
  key(k, down) { // L R = flippers, A = plunger / action
    if (k === 'L' || k === 'R') {
      const was = this.input[k]; this.input[k] = down; const f = this.phys.flips[k === 'L' ? 0 : 1];
      if (this.state === 'entry') { if (down) this.entryKey(k); return; }
      if (this.state !== 'play') { f.on = false; return; }
      if (this.video) { f.on = false; if (down) this.video.key(k); return; }
      f.on = down; if (down && !was && this.phys.flippersOn) {
        this.sfx('flip'); const a = this.p.trsi, s = this.skill;
        if (k === 'L') a.push(a.shift()); else a.unshift(a.pop()); if (s && !s.live) s.lane = (s.lane + (k === 'L' ? 3 : 1)) % 4;
      }
    } else if (k === 'A') {
      if (this.state === 'entry') { if (down) this.entryKey('A'); return; }
      if (this.video) { if (down) this.video.key('A'); return; }
      if (down) { if (this.phys.inShooter() && !this.auto) this.charging = true; else if (this.state === 'attract') this.start(); }
      else if (this.charging) { this.charging = false; this.plunge(Math.max(.3, this.charge)); this.charge = 0; }
    }
  }
  plunge(p) { if (!this.phys.launch(p)) return; this.sfx('plunge'); this.phys.post.on = true; this.cancel('post'); this.after(3.2, () => { this.phys.post.on = false; if (this.skill) this.skill = null; }, 'post'); if (this.skill) this.skill.live = true; if (!this.saveUsed && !this.mb) this.saveT = 15; }
  nudge(dx) {
    if (this.state !== 'play' || this.tilted || this.video || this.nudgeT > 0) return;
    this.nudgeT = .2; this.phys.nudge(dx); this.shake = [dx * .05, -3]; this.sfx('nudge'); this.bob += 1;
    if (this.bob > 2.4) { this.warn++; this.bob = 1; if (this.warn > 2) this.tilt(); else { this.sfx('warn'); this.show(9, 1.2, d => { d.clear(Math.floor(this.t * 8) & 1 ? .3 : 0); d.fit('DANGER', 8, 124, 64, ['b'], 1, true); }); } }
  }
  tilt() { this.tilted = true; this.phys.flippersOn = this.phys.live = false; this.mb = null; this.queue = 0; this.hurry = null; if (this.mode) this.endMode(false, true); this.music('none'); this.sfx('tilt'); this.show(10, 30, (d, t) => { d.clear(); if (t < .8) for (let i = 0; i < 900; i++) d.px(rnd(DW), rnd(DH), rnd()); else { d.frame(0, 0, DW, DH, Math.floor(t * 2) & 1 ? 1 : 0); d.text('b', 'TILT', 64, 4); d.text('s', 'SOFTWARE FAILURE 8000TILT', 64, 23); } }); for (const b of this.phys.balls) if (b.layer === 3) this.kick(b); }

  // ---- holes ----
  kick(b) {
    if (b.layer !== 3 || !this.phys.balls.includes(b)) return; const k = b.held, o = T.scoops[k]; this.sfx('kick'); this.pulse[k] = 1;
    if (k === 'SL') this.phys.release(b, o.x, o.y + 9, 25 + rnd(-6, 6), 200); else if (k === 'SR') this.phys.release(b, o.x, o.y + 9, -113 + rnd(-6, 6), 200); else this.phys.release(b, o.x, o.y + 2, Math.random() < .5 ? -45 : 66, 235);
  }
  // Runs steps one after the other (each returns its duration, 'video' waits for the video mode), then kicks the ball out.
  hold(b, steps) {
    const run = () => { if (!this.phys.balls.includes(b) || this.tilted) return; const s = steps.shift(); if (!s) return this.kick(b); const d = s(); if (d === 'video') this.resume = run; else this.after(d || .01, run); };
    this.after(.25, run);
  }

  // ---- physics events ----
  on(id, b, v) {
    if (this.state !== 'play') { if (id === 'drain') return; if (T.scoops[id]) this.after(.3, () => this.kick(b), 'flow'); return; }
    if (id === 'drain') { this.drainOut(b); return; }
    if (this.tilted) { if (T.scoops[id]) this.after(.4, () => this.kick(b)); return; }
    const p = this.p, n = +id.slice(-1);
    if (id.startsWith('jet')) return this.jet(n);
    if (id.startsWith('sling')) { this.add(5000); this.sfx('sling'); this.nextSel(); return; }
    if (id.startsWith('trsi')) return this.lane(n);
    if (id.startsWith('tgt')) return this.standup(n);
    if (id.startsWith('osc')) return this.drop(n);
    switch (id) {
      case 'spin': this.add(this.mode ? 20000 : 10000); this.sfx('spin'); break;
      case 'loopL': this.shot('LL'); break; case 'loopR': this.shot('RL'); break; case 'mid': this.shot('MID'); break;
      case 'rampRL': this.shot('LR'); break;
      case 'rampRR': { const go = p.pathLit && !this.mb && !this.path; this.shot('RR'); if (go) { p.pathLit = false; this.pathStart(); return 'BRIDGE'; } break; }
      case 'rampFail': this.sfx('rampfail'); break;
      case 'wireOut': this.sfx('wire'); break;
      case 'captive': this.captive(); break; case 'capHit': this.add(25000); this.sfx('clack'); break;
      case 'SL': this.scoopL(b); break; case 'SR': this.scoopR(b); break; case 'LOCK': this.lockHole(b); break;
      case 'inL': case 'inR': { this.add(50000); this.sfx('lane'); p.inl[id === 'inL' ? 0 : 1] = true; if (p.inl[0] && p.inl[1] && !p.guru) { p.guru = true; this.info('GURU IS LIT', 'SHOOT RIGHT HOLE'); } break; }
      case 'outL': case 'outR': this.add(250000); this.sfx('outlane'); break;
      case 'miniIn': this.sfx('ping', 3); break; case 'mini': this.pathLight(v); break;
      case 'miniHole': this.pathEnd(false); break; case 'miniOut': this.pathEnd(true); break;
    }
  }
  drainOut() { if (this.mb && this.mb.save > 0 || !this.inPlay()) this.pulse.drain = 1; this.drained(); }
  info(a, b = '', dur = 1.6, prio = 3) { this.show(prio, dur, (d, t) => { d.clear(); d.fit(a, b ? 2 : 8, 126, 64, ['t', 'm'], 1); if (b) { if (b.length > 24) d.text('s', b, 64, 23); else d.text('m', b, 64, 21); } if (t < .15) d.invert(); }); }
  nextSel() { const p = this.p; if (this.mode || p.played.every(x => x)) return; do p.sel = (p.sel + 5) % 12; while (p.played[p.sel]); }

  jet() {
    this.jets++; const sup = this.jets > 25; this.add(sup ? 500000 : 75000); this.sfx('jet'); this.nextSel(); this.shot('JET');
    if (this.jets === 25) { this.info('SUPER JETS', '500,000 PER HIT'); this.sfx('award'); }
    else if (!this.mode && !this.mb) this.show(1, .9, (d) => { d.clear(); const s = 6 + (this.phys.anim.bump[0] + this.phys.anim.bump[1] + this.phys.anim.bump[2]) * 6; FX.boingBall(d, 18, 16, Math.min(15, Math.round(s + 4)), this.t * 5); d.text('t', sup ? '500,000' : '75,000', 80, 4); d.text('s', sup ? 'SUPER JETS' : `${25 - this.jets} FOR SUPER JETS`, 80, 23); });
  }
  lane(n) {
    const p = this.p, s = this.skill;
    if (s && s.live) { this.skill = null; if (s.lane === n) { const v = 5 * M1 * p.ball; this.add(v); this.sfx('award'); this.lightShow([.3, .8, 1]); this.show(6, 2, d => { d.clear(); FX.roto(d, 0, 0, DW, DH, this.t); d.dim(.35); d.text('t', 'SKILL SHOT', 64, 2, 0, 1, true); d.text('m', fmt(v), 64, 21, 0, 1, true); }); } }
    this.add(50000); if (p.trsi[n]) return this.sfx('lane'); p.trsi[n] = true; this.sfx('lane2');
    if (p.trsi.every(x => x)) {
      p.trsi.fill(false); p.bx = Math.min(8, p.bx === 1 ? 2 : p.bx + 2); p.groupLit = p.groups < 5; this.add(M1); this.sfx('award'); this.lightShow([.3, .7, 1], .7);
      this.show(4, 2, d => { d.clear(); FX.roto(d, 0, 0, 34, 32, this.t); d.text('t', `BONUS ${p.bx}X`, 81, 2); d.text('s', p.groupLit ? 'LOOPS GREET A GROUP' : 'TRSI COMPLETED', 81, 21); });
    }
  }
  letter(i) {
    const p = this.p; this.add(100000);
    if (p.demo[i]) { this.sfx('tgt'); return; } p.demo[i] = true; this.sfx('letter', i); this.add(250000);
    if (p.demo.every(x => x)) { p.demo.fill(false); p.pathLit = true; this.sfx('award'); this.lightShow([1, .9, .4]); this.show(5, 2.6, (d, t) => { d.clear(); FX.galaxy(d, 0, 0, DW, DH, this.t); d.dim(.5); d.text('t', 'DEMOSCENE', 64, 2, 0, 1, true); d.text('s', 'THE COMPO IS OPEN - RIGHT RAMP', 64, 22, 0, 1, true); }); }
    else if (!this.mode && !this.mb) this.show(2, 1.2, (d, t) => { d.clear(); 'DEMOSCENE'.split('').forEach((c, k) => { const on = p.demo[k] && (k !== i || Math.floor(t * 10) & 1); d.text('t', c, 11 + k * 13.3, 6, 0, on ? 1 : .28); }); d.text('s', 'SPELL DEMOSCENE', 64, 25, 0, .7); });
  }
  standup(i) { this.letter(i < 3 ? i : i + 3); this.phys.anim.tgt[i] = 1; this.shot('TGT'); }
  drop(i) {
    const p = this.p; this.phys.drops[i].on = false; this.sfx('drop'); this.letter(3 + i); this.shot('DROP');
    if (this.phys.drops.every(d => !d.on)) {
      this.after(1, () => { this.phys.drops.forEach(d => d.on = true); this.sfx('reset'); }); this.add(M1);
      if (!this.mb && p.locked + p.lockLit < 3) { p.lockLit = p.boings === 0 ? 3 - p.locked : p.lockLit + 1; this.sfx('award'); this.info('LOCK IS LIT', p.lockLit > 1 ? 'SHOOT THE CENTRE HOLE' : 'ONE BALL', 1.8, 4); }
    }
  }
  comboHit() { this.combo = this.comboT > 0 ? this.combo + 1 : 1; this.comboT = 5; if (this.combo > 1) { const v = this.combo * M1; this.add(v); this.p.best = Math.max(this.p.best, this.combo); this.show(2, 1.3, d => { d.clear(); d.art('fist'); d.text('t', `${this.combo}X COMBO`, 80, 2, 0, 1, true); d.text('m', fmt(v), 80, 21, 0, 1, true); }); } }

  // Every major shot arrives here.
  shot(s) {
    const p = this.p; let shown = false; this.pulse[s] = 1;
    if (s === 'LL' || s === 'RL') {
      this.loopsBall++; this.add(500000); this.sfx('loop'); this.comboHit();
      if (p.groupLit) { p.groupLit = false; const g = GROUPS[p.groups++]; this.greetGroup(g); if (p.groups === 5) p.greet = true; }
      if (this.mb?.type === 'disk') { this.mb.val += M1; this.info('DISK VALUE', fmt(this.mb.val), 1.2, 4); }
    }
    if (s === 'LR' || s === 'RR') {
      this.rampsBall++; p.ramps++; this.add(M1); this.sfx('ramp'); this.comboHit();
      if (!this.mb && !this.hurry && p.ramps % 6 === 0) this.hurryStart();
      else if (!this.mode && !this.mb && !p.pathLit) this.show(1, 1.4, (d, t) => { d.clear(); FX.stars(d, 0, 0, DW, DH, this.t, 2); d.text('t', '1,000,000', 64, 3, 0, 1, true); d.text('s', `${6 - p.ramps % 6} RAMPS TO RACE THE RASTER`, 64, 24, 0, 1, true); });
      if (s === 'RR' && p.greet && !this.mb) { p.greet = false; p.xbLit++; this.add(25 * M1); this.jackpotScene('GREETINGS JACKPOT', 25 * M1); }
    }
    const m = this.mode;
    if (m && !m.def.video && !m.done && m.def.on(s, m)) {
      const v = Math.round(m.def.val(m) / 50000) * 50000; m.n++; m.total += v; this.add(v); m.hitT = 0; m.last = v; if (m.reset) { m.reset = 0; m.v = 10 * M1; } if (s !== 'JET') { this.sfx('modehit', m.n); this.lightShow([1, .6, .3], .6); }
      if (m.n >= m.def.need) this.endMode(true);
    }
    const x = this.mb; if (!x) return;
    if (x.type === 'boing') {
      if (s === 'LR' && !x.lit && !x.sup) { x.lit = true; this.info('JACKPOT LIT', 'RIGHT RAMP', 1.2, 4); }
      else if (s === 'RR' && x.lit) { x.lit = false; x.n++; const v = (8 + x.n * 2) * M1 + p.boings * 2 * M1; x.total += v; this.add(v); this.jackpotScene('JACKPOT', v); if (x.n % 3 === 0) { x.sup = true; this.after(2.2, () => this.info('SUPER JACKPOT', 'CENTRE HOLE', 2, 6)); } }
      else if (s === 'LOCK' && x.sup) { x.sup = false; x.lit = true; const v = 50 * M1; x.total += v; this.add(v); this.jackpotScene('SUPER JACKPOT', v); }
    } else if (x.type === 'disk' && s === 'CAP') { x.n++; x.total += x.val; this.add(x.val); this.jackpotScene('DISK RECOVERED', x.val); x.val += 2 * M1; }
    else if (x.type === 'mega' && ARROWS.includes(s)) { const v = 5 * M1; x.total += v; this.add(v); x.set.delete(s); if (!x.set.size) { x.set = new Set(ARROWS); this.add(100 * M1); x.total += 100 * M1; this.jackpotScene('MEGA JACKPOT', 100 * M1); } else this.jackpotScene('JACKPOT', v, 1); }
  }
  greetGroup(g) {
    const v = (3 + this.p.groups * 2) * M1; this.add(v); this.sfx('greet'); this.lightShow([.5, .6, 1]);
    this.show(6, 3, (d, t) => { d.clear(); if (g === 'ANDROMEDA') FX.galaxy(d, 0, 0, DW, DH, this.t); else if (g === 'FAIRLIGHT') FX.glenz(d, 0, 0, DW, DH, this.t * 1.5); else if (g === 'SANITY') FX.plasma(d, 0, 0, DW, DH, this.t); else if (g === 'KEFRENS') FX.copper(d, 0, 0, DW, DH, this.t); else FX.vectors(d, 0, 0, DW, DH, this.t); d.dim(.45); if (t < .9) { d.clear(); d.art('crowd'); d.text('t', 'GREETINGS', 64, 8, 0, 1, true); return; } d.text('s', 'GREETINGS FLY OUT TO', 64, 1, 0, 1, true); d.fit(g, 9, 126, 64, ['b', 't'], Math.min(1, t * 3), true); d.text('s', fmt(v), 64, 26, 0, 1, true); });
    if (this.p.groups === 5) this.after(3, () => this.info('ALL GROUPS GREETED', 'RIGHT RAMP = 25 MILLION', 2.4, 6));
  }
  jackpotScene(txt, v, dur = 2.4) {
    this.sfx(dur > 2 ? 'jackpot' : 'modehit', 4); this.lightShow([1, .5, .2]);
    this.show(7, dur, (d, t) => { d.clear(); if (t < .5 && dur > 2) { const r = t * 170; for (let y = 0; y < DH; y++) for (let x = 0; x < DW; x++) { const q = Math.hypot(x - 64, (y - 16) * 1.4); if (q < r) d.px(x, y, Math.sin(q * .5 - t * 40) * .5 + .5); } return; } FX.fire(d, 0, 0, DW, DH, this.t, 1); d.dim(.55); const k = Math.floor(t * 9) & 1; if (dur > 2 && t < 1.15) { d.clear(); d.art(txt.startsWith('SUPER') || txt.startsWith('MEGA') ? 'punch' : txt.startsWith('GREET') ? 'crowd' : txt.startsWith('COMPO') ? 'party' : txt.startsWith('RASTER') ? 'cyborg' : 'dragonfire'); if (t > .5 && k) d.invert(); return; } d.fit(txt, 2, 126, 64, ['b', 't', 'm'], k ? 1 : .8, true); d.text('m', fmt(v), 64, 22, 0, 1, true); });
  }
  captive() {
    const p = this.p; this.add(500000); this.shot('CAP'); if (this.mb) return; p.caps++; this.sfx('ping', p.caps % 3);
    if (p.caps % 3 === 0) this.startMultiball('disk'); else if (!this.mode) this.show(2, 1.6, (d, t) => { d.clear(); d.art('disk', 0, 0, Math.floor(t * 8) & 1 ? 1 : .67); d.text('t', 'LOST DISK', 80, 2); d.text('m', `${3 - p.caps % 3} MORE HIT${p.caps % 3 === 2 ? '' : 'S'}`, 80, 21); });
  }

  // ---- scoops ----
  scoopL(b) {
    const p = this.p, st = []; this.sfx('scoop'); this.shot('SL');
    if (p.xbLit > 0) st.push(() => { p.xbLit--; this.awardXB('EXTRA BALL'); return 2.6; });
    if (!this.mode && !this.mb && !this.path) {
      if (p.played.every(x => x)) st.push(() => { this.startMultiball('mega'); return 3.2; });
      else st.push(() => this.startMode(p.sel));
    } else if (!st.length) { this.add(250000); st.push(() => .5); }
    this.hold(b, st);
  }
  scoopR(b) {
    const p = this.p, st = []; this.sfx('scoop'); this.shot('SR');
    if (this.hurry) { const v = Math.round(this.hurry.v / 10000) * 10000; this.hurry = null; this.updateMusic(); st.push(() => { this.add(v); this.jackpotScene('RASTER BEATEN', v); return 2.2; }); }
    if (p.guru && !this.mb) { p.guru = false; p.inl = [false, false]; st.push(() => this.guru()); }
    if (!st.length) { this.add(250000); st.push(() => .5); }
    this.hold(b, st);
  }
  lockHole(b) {
    const p = this.p; this.sfx('scoop'); const sup = this.mb?.type === 'boing' && this.mb.sup; this.shot('LOCK');
    if (this.mb || p.lockLit <= 0) { this.add(250000); return this.hold(b, [() => sup ? 2 : .4]); }
    p.lockLit--; p.locked++; this.add(M1); const n = p.locked; this.sfx('lock', n);
    if (n === 3) return this.hold(b, [() => { p.locked = 0; p.lockLit = 0; p.boings++; this.startMultiball('boing'); return 3.6; }]);
    this.hold(b, [() => { this.show(6, 2, (d, t) => { d.clear(); for (let i = 0; i < 3; i++) { const on = i < n, y = i === n - 1 ? 16 - Math.abs(Math.cos(Math.min(t, 1.6) * 5)) * 20 * Math.max(0, 1 - t) : 16; if (on) FX.boingBall(d, 14 + i * 24, Math.round(y), 10, this.t * 4); else { d.disc(14 + i * 24, 16, 10, .3); d.disc(14 + i * 24, 16, 9, 0); } } d.text('t', 'BALL ' + n, 102, 3); d.text('m', 'LOCKED', 102, 21); }); return 1.8; }]);
  }
  guru() {
    const p = this.p, A = [['5,000,000', () => this.add(5 * M1)], ['10,000,000', () => this.add(10 * M1)], ['BONUS X UP', () => { p.bx = Math.min(8, p.bx === 1 ? 2 : p.bx + 2); }], ['MEGA LAMER: 1 POINT', () => this.add(1)]];
    if (!p.xbLit && p.xb < 1) A.push(['LIGHT EXTRA BALL', () => { p.xbLit++; }]); if (p.locked + p.lockLit < 3) A.push(['LIGHT LOCK', () => { p.lockLit++; }]); if (!p.pathLit) A.push(['OPEN THE COMPO', () => { p.pathLit = true; }]); if (!this.mode) A.push(['QUICK DISK MULTIBALL', () => this.startMultiball('disk')]);
    const a = A[irnd(A.length)], roll = A.map(x => x[0]); this.sfx('guru'); let given = false;
    this.after(1.9, () => { given = true; a[1](); this.sfx('award'); }); 
    this.show(8, 3.6, (d, t) => { d.clear(); const on = Math.floor(t * 2.5) & 1 ? .1 : 1; if (t < .8) { d.art('wizard'); d.frame(34, 4, 92, 24, on); d.text('s', 'SOFTWARE FAILURE', 80, 9); d.text('s', 'THE GURU DECIDES', 80, 18); return; } d.frame(0, 0, DW, DH, on); d.frame(1, 1, DW - 2, DH - 2, on); d.text('s', 'GURU MEDITATION 00000004.0000AA', 64, 4, 0, .8); const s = given ? a[0] : roll[Math.floor(t * 12) % roll.length]; d.fit(s, 11, 118, 64, ['t', 'm'], given && Math.floor(t * 8) & 1 ? .6 : 1); if (given) d.text('s', 'PRESS LEFT MOUSE BUTTON', 64, 26, 0, .5); }); return 3.6;
  }
  awardXB(why) { this.p.xb++; this.sfx('knock'); this.lightShow([1, .7, .3]); this.show(8, 2.5, (d, t) => { d.clear(); d.art('skull', 0, Math.floor(t * 6) & 1); d.fit(why, 1, 94, 80, ['t', 'm'], 1, true); d.text('m', why === 'REPLAY' ? 'EXTRA BALL' : 'KEEP CODING', 80, 21, 0, 1, true); }); }

  // ---- adventures ----
  startMode(i) {
    const p = this.p, def = MODES[i]; p.played[i] = true; this.lastMode = i;
    const m = this.mode = { i, def, n: 0, total: 0, t: def.time || 0, hitT: 9, wait: true }; def.start?.(m); this.sfx('modestart'); this.lightShow([.6, .5, 1]); this.music('mode');
    this.show(8, 2.7, (d, t) => { d.clear(); const f = FX[def.fx]; f(d, 0, 0, DW, DH, this.t); d.dim(t < .4 ? 1 : .45); if (t > .4) { d.text('s', `PART ${p.played.filter(x => x).length} OF 12`, 64, 1, 0, 1, true); d.fit(def.name, 7, 124, 64, ['b', 't'], 1, true); d.text('m', def.hint, 64, 24, 0, 1, true); } });
    if (def.video) { this.after(2.8, () => { this.scenes = []; this.phys.flips.forEach(f => f.on = false); this.video = new def.video(this); this.input.L = this.input.R = false; }); this.after(.01, () => { }); return this.waitVideo(); }
    if (def.multi) { this.after(2.8, () => { if (this.mode === m) { this.mb = { type: 'plasma', save: 10, n: 0, total: 0 }; this.serve(def.multi - 1, true); } }); }
    return 2.8;
  }
  waitVideo() { return 'video'; }
  endVideo() { const v = this.video, m = this.mode; this.video = null; m.total = v.total; this.endMode(!!v.won); const r = this.resume; this.resume = null; if (r) this.after(v.won ? 2.6 : 1.8, r); }
  endMode(won, silent) {
    const m = this.mode; if (!m) return; this.mode = null; const p = this.p; if (won) { p.modes++; this.add(15 * M1); m.total += 15 * M1; } this.nextSel(); if (silent) return; this.updateMusic();
    this.sfx(won ? 'jackpot' : 'modeend'); if (won) this.lightShow([.5, 1, .6]);
    if (won && p.modes % 4 === 3) p.xbLit++;
    this.show(7, 2.6, (d, t) => { d.clear(); if (won) { FX[m.def.fx](d, 0, 0, DW, DH, this.t); d.dim(.4); } d.text('m', won ? m.def.name + ' COMPLETE' : m.def.name + ' TOTAL', 64, 2, 0, 1, true); d.fit(fmt(m.total), 14, 124, 64, ['t'], 1, true); });
    if (p.played.every(x => x)) this.after(2.8, () => this.info('MEGADEMO IS LIT', 'SHOOT THE LEFT HOLE', 3, 7));
  }
  hurryStart() { this.hurry = { v: 20 * M1, t: 20 }; this.sfx('modestart'); this.updateMusic(); this.show(5, 2.2, (d, t) => { d.clear(); FX.stars(d, 0, 0, DW, DH, this.t, 2); d.art('ship', Math.round(lerp(-32, 4, Math.min(1, t * 2))), 0, 1, 1); d.text('m', 'RACE THE RASTER', 80, 5, 0, 1, true); d.text('s', 'SHOOT THE RIGHT HOLE', 82, 20, 0, 1, true); }); }

  // ---- multiball ----
  startMultiball(type) {
    const n = { boing: 3, disk: 2, mega: 6 }[type], x = this.mb = { type, save: type === 'mega' ? 25 : 14, n: 0, total: 0, lit: true, sup: false, val: 8 * M1, set: new Set(ARROWS) }; if (type === 'mega') { if (this.mode) this.endMode(false, true); }
    this.sfx('multiball'); this.lightShow([1, .3, .3]); this.updateMusic(); this.serve(n - this.phys.balls.length, true); this.serveT = type === 'disk' ? .8 : 2.6;
    this.show(9, type === 'disk' ? 2 : 3.6, (d, t) => {
      d.clear();
      if (type !== 'disk' && t < 1) { d.art(type === 'boing' ? 'balls' : 'crowd'); if (t > .7 && Math.floor(t * 20) & 1) d.invert(); return; }
      if (type === 'boing') { for (let i = 0; i < 3; i++) { const X = ((t * 50 + i * 46) % 160) - 16; FX.boingBall(d, Math.round(X), Math.round(20 - Math.abs(Math.sin(t * 4 + i)) * 12), 10, -t * 5, .3, t > 1.2 ? .55 : 1); } if (t > 1) { d.text('b', 'BOING', 64, 0, 0, 1, true); d.text('t', 'MULTIBALL', 64, 17, 0, Math.floor(t * 8) & 1 ? 1 : .6, true); } }
      else if (type === 'disk') { d.art('disk', 0, 0); d.text('t', 'LOST DISK', 80, 1, 0, 1, true); d.text('t', 'MULTIBALL', 80, 17, 0, Math.floor(t * 8) & 1 ? 1 : .6, true); }
      else { [FX.plasma, FX.tunnel, FX.fire, FX.stars][Math.floor(t * 4) % 4](d, 0, 0, DW, DH, this.t); d.dim(.5); d.text('b', 'MEGADEMO', 64, 2, 0, 1, true); d.text('m', '6-BALL MULTIBALL', 64, 22, 0, 1, true); }
    });
  }
  endMultiball() { const x = this.mb; this.mb = null; const p = this.p; if (x.type === 'plasma') { if (this.mode) this.endMode(false); return; } if (x.type === 'mega') { p.played.fill(false); this.nextSel(); } this.updateMusic(); this.sfx('modeend'); this.show(6, 2.4, d => { d.clear(); d.text('m', { boing: 'BOING MULTIBALL', disk: 'LOST DISK', mega: 'MEGADEMO' }[x.type] + ' TOTAL', 64, 2); d.fit(fmt(x.total), 14, 124, 64, ['t']); }); }
  updateMusic() { this.music(this.mb && this.mb.type !== 'plasma' ? this.mb.type === 'mega' ? 'mega' : 'multi' : this.mode || this.hurry || this.path ? 'mode' : 'main'); }

  // ---- mini playfield ("the compo") ----
  pathStart() { this.path = { lit: Array(6).fill(false), n: 0, total: 0, t: 0 }; this.sfx('modestart'); this.updateMusic(); this.show(6, 2.6, (d, t) => { d.clear(); d.art('party', 0, 0, t < 1 ? 1 : .4); if (t > 1) { d.text('t', 'THE COMPO', 64, 2, 0, 1, true); d.text('m', 'TILT WITH FLIPPERS', 64, 21, 0, 1, true); } }); }
  pathLight(i) { const q = this.path; if (!q || q.lit[i]) return; q.lit[i] = true; q.n++; const v = q.n * 2 * M1; q.total += v; this.add(v); this.sfx('ping', q.n); if (q.n === 6) { q.total += 25 * M1; this.add(25 * M1); this.p.paths++; this.p.xbLit++; this.jackpotScene('COMPO WINNER', 25 * M1); } }
  pathEnd(ok) { const q = this.path; if (!q) return; this.path = null; this.phys.tilt = 0; if (ok) { q.total += 5 * M1; this.add(5 * M1); } this.updateMusic(); this.sfx(ok ? 'award' : 'crash'); if (q.n < 6) this.show(6, 2, d => { d.clear(); d.art(ok ? 'computer' : 'bug'); d.text('m', ok ? 'DEMO RELEASED' : 'IT HAS A BUG!', 80, 5); d.text('m', fmt(q.total), 80, 18); }); }

  // ---- per frame ----
  update(dt) {
    this.t += dt; const P = this.phys, A = this.audio;
    this.flash *= Math.exp(-dt * 4); this.shake = this.shake.map(v => v * Math.exp(-dt * 14)); for (const k in this.pulse) this.pulse[k] *= Math.exp(-dt * 5);
    this.nudgeT -= dt; this.bob = Math.max(0, this.bob - dt * .7);
    for (const q of [...this.timers]) if (!((q.s -= dt) > 0) && this.timers.includes(q)) { this.timers.splice(this.timers.indexOf(q), 1); q.fn(); }
    if (this.scenes.length) { const s = this.scenes[0]; s.t += dt; if (s.t > s.dur) this.scenes.shift(); }
    if (this.state === 'attract') { this.attractT += dt; return; }
    if (this.charging) { this.charge = Math.min(1, this.charge + dt * 1.1); if (!P.inShooter()) { this.charging = false; this.charge = 0; } }
    if (this.path) { this.path.t += dt; const k = (this.input.R ? 1 : 0) - (this.input.L ? 1 : 0); P.tilt = lerp(P.tilt, k, 1 - Math.exp(-dt * 12)); }
    if (this.video) { if (this.video.update(dt)) this.endVideo(); return; } // the ball is held, freeze the table
    P.advance(dt);
    if (this.state !== 'play') return;
    if (this.queue > 0 && !this.tilted) { this.serveT -= dt; if (this.serveT <= 0 && !P.balls.some(b => b.layer === 0 && b.x > 299 && b.y > 380)) { this.queue--; P.add(T.shooter.x, 445); this.sfx('feed'); this.auto = this.autoServe; this.autoT = .45; this.serveT = .9; } }
    if (this.auto) { const b = P.inShooter(); if (b && b.y > 455 && (this.autoT -= dt) < 0) { this.plunge(.62 + rnd(.3)); if (!this.queue) this.auto = false; else this.autoT = .45; } else if (!b && !this.queue && !P.balls.some(q => q.x > 299)) this.auto = false; }
    const free = P.balls.some(b => b.layer !== 3 && b.x < 299); if (free) { this.saveT -= dt; if (this.mb) this.mb.save -= dt; this.comboT -= dt; }
    if (this.skill) this.skill.t += dt;
    const m = this.mode; if (m && !m.def.video && free) { m.hitT += dt; if (!P.balls.some(b => b.layer === 3)) { const o = Math.ceil(m.t); m.t -= dt; m.def.tick?.(m, dt); if (m.t < 6 && Math.ceil(m.t) < o) this.sfx('tick'); if (m.t <= 0) this.endMode(false); } }
    if (this.hurry && free) { const h = this.hurry; h.t -= dt; h.v = 2 * M1 + 18 * M1 * Math.max(0, h.t / 20); if (h.t <= 0) { this.hurry = null; this.updateMusic(); this.sfx('modeend'); } }
  }
  show(prio, dur, draw) { const c = this.scenes[0]; if (c && c.prio > prio) return; this.scenes = [{ prio, dur, draw, t: 0 }]; }
}
