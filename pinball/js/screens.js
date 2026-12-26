'use strict';
// Dot matrix background screens (score, modes, attract) and lamp logic.
const GREETS = 'MEGADEMO IS A PINBALL FOR EVERYONE WHO STILL WAITS FOR THE VERTICAL BLANK ... GREETINGS TO TRSI * ANDROMEDA * FAIRLIGHT * SANITY * KEFRENS * MELON DEZIGN * RED SECTOR * PHENOMENA * SPACEBALLS * THE SILENTS * RAZOR 1911 * FUTURE CREW * COMPLEX * PARADOX ... LAMERS: PLEASE INSERT A BLANK DISK ... WRAP ...     ';

Object.assign(Game.prototype, {
  drawDmd() {
    const d = this.dmd; d.full();
    if (this.video) this.video.draw(d);
    else if (this.scenes.length) { const s = this.scenes[0]; s.draw(d, s.t); }
    else if (this.state === 'attract') this.drawAttract(d);
    else if (this.state === 'entry') this.drawEntry(d);
    else if (this.state === 'play') this.drawPlay(d);
    else d.clear();
    return d.resolve();
  },
  drawPlay(d) {
    d.clear(); const p = this.p, t = this.t, m = this.mode;
    if (this.path) { d.art('party', 0, 0, .33); d.text('m', 'THE COMPO', 64, 1, 0, 1, true); d.text('t', fmt(this.path.total), 64, 9, 0, 1, true); for (let i = 0; i < 6; i++) { const x = 34 + i * 12; d.disc(x, 28, 3.3, this.path.lit[i] ? 1 : .33); if (!this.path.lit[i]) d.disc(x, 28, 2.2, 0); } return; }
    if (this.mb && this.mb.type !== 'plasma') {
      const x = this.mb; d.art(x.type === 'boing' ? 'balls' : x.type === 'disk' ? 'disk' : 'crowd', 0, 0, .33);
      if (x.type === 'boing') { for (let i = 0; i < 3; i++) FX.boingBall(d, 12 + i * 52, Math.round(24 - Math.abs(Math.sin(t * 3 + i * .9)) * 14), 7, t * 5, .3, .55); }
      d.fit(fmt(p.score), 1, 126, 64, ['t', 'm'], 1, true);
      const s = x.type === 'boing' ? x.sup ? 'SUPER AT CENTRE HOLE' : x.lit ? 'RIGHT RAMP = JACKPOT' : 'LEFT RAMP LIGHTS JACKPOT' : x.type === 'disk' ? 'DISK IS WORTH ' + fmt(x.val) : `${x.set.size} SHOTS TO MEGA JACKPOT`;
      if (x.save > 0 && Math.floor(t * 2) % 3 === 0) d.text('m', 'BALL SAVE', 64, 22, 0, 1, true); else d.text('s', s, 64, 24, 0, Math.floor(t * 4) & 1 ? 1 : .67, true);
      return;
    }
    if (m && !m.def.video) {
      FX[m.def.fx](d, 0, 0, 34, 32, t); if (m.hitT < .5) d.invert(0, 0, 34, 32);
      d.rect(34, 0, 1, 32, .67); const left = Math.max(0, Math.ceil(m.t));
      if (m.hitT < 1.3 && m.last) { d.fit(fmt(m.last), 4, 90, 82, ['t', 'm'], Math.floor(t * 10) & 1 ? 1 : .67); d.text('s', `${m.def.need - m.n} TO GO`, 82, 23); return; }
      d.text('s', m.def.name, 37, 1, -1, 1); d.text('t', left, 127, 0, 1, left < 6 && Math.floor(t * 6) & 1 ? .33 : 1);
      d.text('m', fmt(m.def.val(m)), 37, 9, -1); d.text('s', m.def.hint, 37, 19, -1, .67); d.text('s', fmt(p.score), 37, 26, -1); d.text('s', `${m.n}/${m.def.need}`, 127, 26, 1);
      return;
    }
    if (this.hurry) { FX.raster(d, t, this.hurry.t / 20); d.fit(fmt(Math.round(this.hurry.v / 10000) * 10000), 2, 124, 64, ['b', 't'], 1, true); d.text('s', `RIGHT HOLE - ${Math.ceil(this.hurry.t)}`, 64, 24, 0, 1, true); return; }
    if (this.players.length > 1) {
      this.players.forEach((q, i) => { const on = i === this.cur, x = i & 1 ? 126 : 2, al = i & 1 ? 1 : -1, y = i < 2 ? 0 : 12; if (on) d.fit(fmt(q.score), y, 82, x + (i & 1 ? -1 : 1) * FONT.width(FONT.width('t', fmt(q.score)) <= 82 ? 't' : 'm', fmt(q.score)) / 2, ['t', 'm'], 1); else d.text('s', fmt(q.score), x, y + 2, al, .67); });
    } else { d.fit(fmt(p.score), 3, 126, 64, ['b', 't', 'm'], 1); }
    const hints = [`BALL ${p.ball}`]; if (this.phys.inShooter()) hints.push('HOLD SPACE TO LAUNCH');
    if (p.xbLit) hints.push('EXTRA BALL: LEFT HOLE'); if (p.pathLit) hints.push('COMPO OPEN: RIGHT RAMP'); if (p.lockLit) hints.push(`LOCK BALL ${p.locked + 1}: CENTRE HOLE`); if (p.guru) hints.push('GURU: RIGHT HOLE'); if (p.groupLit) hints.push(`GREET ${GROUPS[p.groups]}: LOOPS`);
    if (!p.played.every(x => x)) hints.push(`NEXT PART: ${MODES[p.sel].name}`); else hints.push('MEGADEMO: LEFT HOLE');
    d.text('s', hints[Math.floor(t / 1.8) % hints.length], 64, 26, 0, .67);
    if (this.charging) { d.rect(0, 26, DW, 6, 0); d.frame(14, 26, 100, 6, .67); d.rect(16, 28, Math.round(this.charge * 96), 2, 1); }
  },
  drawEntry(d) {
    const e = this.entry; d.clear(); if (!e) return; d.art('trophy');
    if (e.end) { d.text('t', `RANK ${e.rank}`, 80, 2); d.text('m', fmt(e.score), 80, 20); return; }
    d.text('s', this.players.length > 1 ? `PLAYER ${e.i + 1} - ENTER HANDLE` : 'ENTER YOUR HANDLE', 80, 1, 0, .8);
    e.s.forEach((c, i) => { const x = 60 + i * 20; if (i < e.pos || i === e.pos) d.text('b', c, x, 10); if (i !== e.pos || Math.floor(this.t * 4) & 1) d.rect(x - 6, 27, 12, 2, i === e.pos ? 1 : .33); });
  },
  drawAttract(d) {
    const t = this.attractT % 50, T2 = this.t; d.clear();
    if (t < 4) { d.art('city'); if (t > 1.2) { d.fit('A NEW KIND OF PINBALL', 9, 120, 64, ['m'], 1, true); } }
    else if (t < 10) { const u = t - 4; FX.copper(d, 0, 0, DW, DH, T2); d.dim(.5); const s = 'MEGADEMO'; let x = 64 - FONT.width('b', s) / 2; for (let i = 0; i < 8; i++) { const w = FONT.width('b', s[i]); d.text('b', s[i], x, 9 + Math.sin(T2 * 5 + i * .6) * 6 + Math.max(0, (.8 - u + i * .06)) * -50, -1, 1, true); x += w + 1; } }
    else if (t < 14) { d.art('cyborg'); if (t > 12) { d.text('t', 'PRESS', 92, 1, 0, 1, true); d.text('t', 'START', 92, 17, 0, 1, true); } }
    else if (t < 20) { FX.boing(d, 0, 0, DW, DH, T2); if (Math.floor(T2 * 2) & 1) d.text('t', 'PRESS START', 64, 8, 0, 1, true); }
    else if (t < 28) { const u = t - 20, i = Math.min(4, Math.floor(u / 1.6)); d.art('trophy', 0, 0); d.text('s', i ? `HIGH SCORE ${i + 1}` : 'BEST CODER', 80, 1, 0, .67); d.text('t', this.hi[i][0], 80, 8); d.text('m', fmt(this.hi[i][1]), 80, 24); }
    else if (t < 40) { FX.stars(d, 0, 0, DW, DH, T2, .6); d.dim(.5); FX.scroller(d, 0, 0, DW, DH, t - 28 + Math.floor(this.attractT / 50) * 12, GREETS, 't', .8); }
    else if (t < 43) { FX.roto(d, 0, 0, DW, DH, T2); }
    else if (t < 46) { FX.vectors(d, 0, 0, 42, 32, T2); FX.glenz(d, 43, 0, 42, 32, T2); FX.tunnel(d, 86, 0, 42, 32, T2); }
    else if (this.players.length) { d.text('s', 'LAST SCORES', 64, 1, 0, .67); this.players.forEach((p, i) => d.text('m', fmt(p.score), i & 1 || this.players.length === 1 ? (this.players.length === 1 ? 64 : 126) : 2, 10 + (i >> 1) * 11, this.players.length === 1 ? 0 : i & 1 ? 1 : -1)); }
    else { d.art('dragonfire'); }
  },

  // ---- lamps: this.lampV[id] = brightness 0..1, this.arrowCol[id] = css colour ----
  updateLamps() {
    const L = this.lampV = {}, C = this.arrowCol, t = this.t, on = (id, v = 1) => { L[id] = Math.max(L[id] || 0, +v); }, bl = (s = 4, o = 0) => (Math.floor(t * s * 2 + o) & 1) ? 1 : .08;
    if (this.state !== 'play' || !this.p) {
      if (this.state === 'over' || this.state === 'bonus') { LAMPS.forEach(l => on(l.id, Math.max(0, Math.sin(t * 9 - l.y * .05)))); return; }
      const ph = Math.floor(t / 5) % 4; ARROWS.forEach((a, i) => C['a' + a] = ['#ff4060', '#ffb030', '#40ff80', '#40c0ff', '#d060ff'][(i + Math.floor(t * 2)) % 5]);
      LAMPS.forEach((l, i) => { const k = ph === 0 ? l.y * .035 : ph === 1 ? Math.atan2(l.y - 330, l.x - 152) * 2 : ph === 2 ? Math.hypot(l.x - 152, l.y - 330) * .05 : l.x * .05; on(l.id, smooth(.1, .9, Math.sin(k - t * 5))); }); return;
    }
    if (this.tilted) return; const p = this.p, m = this.mode, x = this.mb, free = !m && !x;
    for (let i = 0; i < 12; i++) on('mode' + i, m?.i === i ? bl(5) : p.played[i] ? 1 : free && i === p.sel ? bl(2) : 0);
    p.demo.forEach((v, i) => on('demo' + i, v ? 1 : 0)); if (p.pathLit) for (let i = 0; i < 9; i++) on('demo' + i, Math.sin(t * 10 - i) > .3 ? 1 : .1);
    p.trsi.forEach((v, i) => on('trsi' + i, v ? 1 : 0)); if (this.skill) for (let i = 0; i < 4; i++) L['trsi' + i] = i === this.skill.lane ? bl(5) : .05;
    GROUPS.forEach((g, i) => on('grp' + i, i < p.groups ? 1 : i === p.groups && p.groupLit ? bl(3) : 0));
    [2, 4, 6, 8].forEach((b, i) => on('bx' + i, p.bx >= b ? 1 : 0));
    on('again', this.saveT > 0 && !this.saveUsed || x?.save > 0 ? bl(4) : p.xb > 0 ? 1 : 0); on('inL', p.inl[0]); on('inR', p.inl[1]);
    const arrow = (s, c, v) => { const k = 'a' + s; if (!LAMP[k]) return; if (v > (L[k] || 0)) C[k] = c; on(k, v); };
    if (m && !m.def.video) m.def.lit(m).forEach(s => arrow(s, m.def.col, bl(4)));
    if (x?.type === 'boing') { on('lite', !x.lit && !x.sup ? bl(5) : 0); on('jackpot', x.lit ? bl(6) : 0); on('super', x.sup ? bl(8) : 0); arrow(x.sup ? 'LOCK' : x.lit ? 'RR' : 'LR', '#ff3030', bl(6)); }
    if (x?.type === 'disk') { arrow('CAP', '#ff3030', bl(6)); arrow('LL', '#ffb030', bl(3)); arrow('RL', '#ffb030', bl(3)); }
    if (x?.type === 'mega') x.set.forEach(s => arrow(s, ['#ff3030', '#ffb030', '#40ff80', '#40c0ff', '#d060ff'][Math.floor(t * 6 + s.charCodeAt(0)) % 5], bl(5)));
    if (free) { arrow('SL', '#ffe040', bl(2)); on('demo', bl(2)); }
    if (p.xbLit) { on('xball', bl(3)); arrow('SL', '#ff8020', bl(3)); }
    if (p.lockLit > 0 && !x) { on('lock', bl(3)); arrow('LOCK', '#40ff40', bl(3)); }
    if (p.groupLit) { arrow('LL', '#60a0ff', bl(3)); arrow('RL', '#60a0ff', bl(3)); }
    if (p.pathLit && !x) { on('path', bl(4)); arrow('RR', '#40ffb0', bl(4)); } if (p.greet && !x) { on('jackpot', bl(4)); arrow('RR', '#ff3030', bl(4)); }
    if (p.guru && !x) { on('guru', bl(3)); arrow('SR', '#ff2020', bl(3)); } if (this.hurry) { on('hurry', bl(8)); arrow('SR', '#40e0ff', bl(8)); }
    if (p.caps % 3 && !x) arrow('CAP', '#ffffff', p.caps % 3 === 2 ? bl(3) : .6);
    ARROWS.forEach(a => { if (this.pulse[a] > .3) { if (!L['a' + a]) C['a' + a] = '#ffffff'; on('a' + a, this.pulse[a]); } });
    if (this.flash > .4) LAMPS.forEach((l, i) => on(l.id, hash2(i, Math.floor(t * 24)) > .5 ? 1 : 0));
  },
  // demo effect shown on the playfield centre
  liveFx() { if (this.mode) return this.mode.def.fx; if (this.path) return 'party'; if (this.mb) return this.mb.type === 'boing' ? 'boing' : this.mb.type === 'disk' ? 'moire' : ['plasma', 'fire', 'tunnel', 'roto', 'copper'][Math.floor(this.t / 3) % 5]; return 'none'; },
});
