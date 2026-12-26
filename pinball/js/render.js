'use strict';
// WebGL2 renderer: light buffer -> 320x520 scene -> palette dither -> scrolling native resolution output with a fixed dot matrix.
class Renderer {
  constructor(canvas) {
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true }); if (!gl) throw new Error('This game needs WebGL2.');
    this.canvas = canvas; this.crt = false; this.scroll = true; this.cam = TH - VIEW; this.camBall = null; this.camT = 0; this.parts = []; this.prev = { bump: [0, 0, 0], sling: [0, 0] }; this.fx = 0; this.fxMix = 0; this.t = 0;
    gl.bindVertexArray(gl.createVertexArray()); this.pr = {};
    for (const k in FS) this.pr[k] = this.program(VS, FS[k], k);
    const A = Art, tex = p => this.texture(p.w, p.h, p.d);
    this.tBase = tex(A.base); this.tLit = tex(A.lit); this.tOver = tex(A.over); this.tAtlas = tex(A.atlas);
    const w = FONT.width('b', GREETS) + 20, line = new Pix(w, 14); line.text('b', GREETS, 0, 0, [255, 255, 255]); this.tText = tex(line);
    this.tDmd = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.tDmd); this.params(gl.NEAREST);
    this.light = this.target(160, 260, gl.LINEAR); this.scene = this.target(W, TH, gl.NEAREST); this.final = this.target(W, TH, gl.LINEAR);
  }
  params(f) { const gl = this.gl; for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, f], [gl.TEXTURE_MAG_FILTER, f], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); }
  texture(w, h, d, f = this.gl.NEAREST) { const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, d); this.params(f); return t; }
  target(w, h, f) { const gl = this.gl, tex = this.texture(w, h, null, f), fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); return { tex, fb, w, h }; }
  program(vs, fs, name) {
    const gl = this.gl, p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(name + ': ' + gl.getShaderInfoLog(h)); gl.attachShader(p, h); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(name + ': ' + gl.getProgramInfoLog(p));
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = [gl.getUniformLocation(p, a.name), a.type]; } return { p, u };
  }
  use(name, tex = {}, u = {}) {
    const gl = this.gl, P = this.cur = this.pr[name]; gl.useProgram(P.p); let i = 0; for (const k in tex) { if (!P.u[k]) continue; gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, tex[k]); gl.uniform1i(P.u[k][0], i++); }
    this.set({ uRes: [W, this.resH], uT: this.t, ...u });
  }
  set(o) { const gl = this.gl; for (const k in o) { const e = this.cur.u[k]; if (!e) continue; const [l, t] = e, v = o[k]; if (t === gl.INT) gl.uniform1i(l, v); else if (t === gl.FLOAT_MAT3) gl.uniformMatrix3fv(l, false, v); else if (typeof v === 'number') gl.uniform1f(l, v); else gl['uniform' + v.length + 'fv'](l, v); } }
  quad(x, y, w, h) { this.set({ uRect: [x, y, w, h] }); this.gl.drawArrays(this.gl.TRIANGLE_STRIP, 0, 4); }
  into(t) { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb); gl.viewport(0, 0, t.w, t.h); this.resH = TH; }
  blend(m) { const gl = this.gl; if (!m) return gl.disable(gl.BLEND); gl.enable(gl.BLEND); m === 'add' ? gl.blendFunc(gl.ONE, gl.ONE) : gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); }
  resize() { const c = this.canvas, d = window.devicePixelRatio || 1, w = Math.round(c.clientWidth * d), h = Math.round(c.clientHeight * d); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } }

  get viewH() { return this.scroll ? VIEW : TH; }
  // Follow the lowest ball in play. A ball waiting in the shooter lane only counts when it is alone.
  follow(g, dt) {
    const all = g.phys.balls, live = all.filter(b => b.x < 299), max = TH - VIEW; let ball = null, to = max;
    for (const b of live.length ? live : all) if (!ball || b.y > ball.y) ball = b;
    if (g.state !== 'play') { ball = null; to = max * (.5 + .5 * Math.cos(this.t * .35)); }
    if (ball !== this.camBall) { this.camBall = ball; this.camT = .5; } this.camT -= dt;
    if (ball) to = ball.y - VIEW * .46 + (ball.layer === 0 ? clamp(ball.vy * .1, -45, 60) : 0);
    this.cam += (clamp(to, 0, max) - this.cam) * (1 - Math.exp(-dt * (ball ? 9 : 3)));
    if (ball && this.camT <= 0) this.cam = clamp(this.cam, ball.y - VIEW + 30, ball.y - 30);
    this.cam = clamp(this.cam, 0, max);
  }

  sparks(x, y, n, col, v = 90) { for (let i = 0; i < n; i++) { const a = rnd(TAU), s = rnd(.3, 1) * v; this.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, t: rnd(.2, .5), c: col }); } }

  draw(g, dt) {
    const gl = this.gl, P = g.phys, A = P.anim, t = this.t += dt, M = MIR; this.resize(); this.follow(g, dt);
    const bcol = [[1, .25, .3], [.3, .6, 1], [.3, 1, .45]], lampCol = l => rgb(g.arrowCol[l.id] && l.shape === 'arrow' ? g.arrowCol[l.id] : l.shape === 'arrow' ? '#ffffff' : l.color).map(v => v / 255);
    A.bump.forEach((v, i) => { if (v > this.prev.bump[i] + .3) this.sparks(T.bumpers[i].x, T.bumpers[i].y, 10, bcol[i].map(v => v * .5 + .5)); this.prev.bump[i] = v; });
    A.sling.forEach((v, i) => { if (v > this.prev.sling[i] + .3) this.sparks(i ? M - 66 : 66, 402, 6, [1, .8, .9]); this.prev.sling[i] = v; });
    if (g.flash > .97 && !this.wasFlash) for (let i = 0; i < 5; i++) this.sparks(rnd(60, 250), rnd(90, 400), 12, g.flashCol, 140); this.wasFlash = g.flash > .97;
    this.parts = this.parts.filter(p => { p.t -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 160 * dt; return p.t > 0; }).slice(-160);
    const want = FXID[g.liveFx()] || 0; if (want !== this.fx) { this.fxMix -= dt * 3; if (this.fxMix <= 0) { this.fx = want; this.fxMix = 0; } } else this.fxMix = Math.min(1, this.fxMix + dt * 1.6);
    const dark = g.tilted ? .22 : g.state === 'attract' ? .72 : .95, fl = g.flash * (.5 + .5 * Math.sin(t * 50)), lamps = LAMPS.filter(l => g.lampV[l.id] > .02);

    // --- light buffer
    this.into(this.light); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); this.blend('add'); this.use('glow');
    const glow = (x, y, r, c, k) => { this.set({ uCol: c.map(v => v * k) }); this.quad(x - r, y - r, r * 2, r * 2); };
    for (const l of lamps) glow(l.x, l.y, 9 + Math.max(l.w, l.h) * .8, lampCol(l), .5 * g.lampV[l.id]);
    T.bumpers.forEach((b, i) => glow(b.x, b.y, 44 + A.bump[i] * 26, bcol[i], .28 + A.bump[i] * .9));
    A.sling.forEach((v, i) => v > .02 && glow(i ? M - 60 : 60, 404, 50, [1, .5, .7], v * .9));
    glow(152, 412, 60, [.5, .35, .9], .3 + .08 * Math.sin(t * 2));
    if (fl > .02) { glow(160, 120, 260, g.flashCol, fl * .55); glow(152, 380, 240, g.flashCol, fl * .5); }
    for (const b of P.balls) if (b.layer !== 3) glow(b.x, b.y, 20, [.5, .6, 1], .16);

    // --- scene
    this.into(this.scene); this.blend(); this.use('table', { uTex: this.tBase, uLight: this.light.tex, uText: this.tText }, { uFx: this.fx, uMix: this.fxMix, uAmb: dark, uFlash: g.flashCol.map(v => v * fl * .35) }); this.quad(0, 0, W, TH);
    this.blend('alpha');
    this.use('tex', { uTex: this.tLit }, { uLit: 0 });
    for (const l of lamps) { const m = l.shape === 'rect' ? Math.ceil(Math.abs(l.ang) * l.w / 2) + 1 : 1, x = Math.floor(l.x - l.w / 2), y = Math.floor(l.y - l.h / 2) - m, h = Math.ceil(l.h) + m * 2; this.set({ uSrc: [x, y, l.w, h], uTint: [...(l.shape === 'arrow' ? lampCol(l) : [1, 1, 1]), g.lampV[l.id]] }); this.quad(x, y, l.w, h); }
    const S = (n, x, y, tint = [1, 1, 1, 1], lit = .9, w, h) => { const s = Art.spr[n]; this.set({ uSrc: s, uTint: tint, uLit: lit }); this.quad(Math.round(x), Math.round(y), w ?? s[2], h ?? s[3]); }, box = (x, y, w, h, c, a = 1) => S('white', x, y, [...c, a], 0, w, h);
    const sprites = () => this.use('tex', { uTex: this.tAtlas, uLight: this.light.tex }); sprites();
    for (let i = 0; i < 6; i++) { const L = i < 3, k = A.tgt[i] * 3; S('tgt' + i, L ? T.targetX - 7 - k : T.eneX - 2 + k, T.dem[i % 3] - 7, A.tgt[i] > .1 ? [1.6, 1.6, 1.6, 1] : undefined); }
    P.drops.forEach((d, i) => { const x = (T.osc[i][0] + T.osc[i][1]) / 2 - 8; d.on ? S('osc' + i, x, T.oscY - 6) : box(x + 1, T.oscY - 1, 14, 2, [.02, .02, .06]); });
    { const c = Math.cos(P.spin.a), h = Math.max(1, Math.abs(c) * 9), s = T.spinner; box(s.x0 + 1, s.y - h / 2 - .5, s.x1 - s.x0 - 3, h + 1, [.05, .05, .1]); box(s.x0 + 2, s.y - h / 2, s.x1 - s.x0 - 5, h, c > 0 ? [1, .25, .3] : [.95, .95, 1]); if (h > 6) box(s.x0 + 9, s.y - 1, 8, 3, c > 0 ? [1, 1, 1] : [1, .25, .3]); }
    if (P.post.on) box(100, 8, 3, 21, [1, .8, .3]);
    { const n = 7, u = A.gate; for (let i = 0; i <= n; i++) box(lerp(299, 316 - u * 5, i / n), lerp(100, 80 - u * 12, i / n), 2, 2, i & 1 ? [.9, .95, 1] : [.5, .55, .8]); }
    { const y = 471 + g.charge * 18; S('spring', 303, y + 4, undefined, .9, 9, Math.max(8, 516 - y - 4)); S('tip', 302, y); }

    const low = P.balls.filter(b => b.layer === 0), high = P.balls.filter(b => b.layer === 1 || b.layer === 2);
    // ball and bumper shadows
    const shadow = (x, y, r) => { this.set({ uSeg: [x, y, x + .01, y], uR: [r, r], uShadow: 1 }); this.quad(x - r - 2, y - r - 2, r * 2 + 4, r * 2 + 4); };
    this.use('flip'); for (const b of low) shadow(b.x + 2, b.y + 4, 5.5); T.bumpers.forEach(b => shadow(b.x + 4, b.y + 7, 15)); shadow(T.captive.x + 2, P.cap.y + 4, 5.5);
    for (const [k, dx, dy] of [[1, 3, 6], [0, 0, 0]]) for (const f of P.flips) { const L = T.flip.len, x = f.x + dx, y = f.y + dy; this.set({ uSeg: [x, y, x + Math.cos(f.a) * L, y + Math.sin(f.a) * L], uR: [T.flip.r0 + .5, T.flip.r1 + .3], uShadow: k }); this.quad(x - L - 8, y - L - 8, L * 2 + 16, L * 2 + 16); }
    sprites(); T.bumpers.forEach((b, i) => S('skirt', b.x - 15, b.y - 15, A.bump[i] > .3 ? [1.5, 1.5, 1.5, 1] : undefined));
    const balls = () => this.use('sphere', { uLight: this.light.tex }), sph = (x, y, r, o) => { x = Math.floor(x) + .5; y = Math.floor(y) + .5; this.set({ uS: [x, y, r], ...o }); this.quad(x - r - 1, y - r - 1, r * 2 + 2, r * 2 + 2); };
    const boing = !!g.mb, ball = b => sph(b.x, b.y, BR + .1, { uKind: boing && b.id % 3 ? 1 : 0, uRot: b.rot });
    balls(); T.bumpers.forEach((b, i) => sph(b.x, b.y, 9.2 + A.bump[i] * 1.6, { uKind: 2, uCol: bcol[i], uGlow: A.bump[i] }));
    sph(T.captive.x, P.cap.y, BR + .1, { uKind: 0 }); low.forEach(ball);

    this.use('tex', { uTex: this.tOver, uLight: this.light.tex }, { uSrc: [0, 0, W, TH], uTint: [1, 1, 1, 1], uLit: Math.min(1, dark + .1) }); this.quad(0, 0, W, TH);
    if (g.path) { this.use('sphere', { uLight: this.light.tex }); T.mini.lights.forEach(([x, y], i) => sph(x, y, 3.6, { uKind: 2, uCol: g.path.lit[i] ? [.3, 1, .7] : [1, .9, .3], uGlow: g.path.lit[i] ? .6 : Math.sin(t * 9 + i) * .5 })); }
    if (high.length) { this.use('flip'); high.forEach(b => shadow(b.x + 3, b.y + 5, 5)); balls(); high.forEach(ball); }
    sprites(); for (const p of this.parts) box(p.x, p.y, p.t > .25 ? 2 : 1, p.t > .25 ? 2 : 1, p.c);
    if (g.mode && Math.sin(t * 24) > 0) box(288, 501, 5, 3, [.3, 1, .3]);

    // --- palette reduction, then output
    this.into(this.final); this.blend(); this.use('post', { uTex: this.scene.tex, uLight: this.light.tex }); this.quad(0, 0, W, TH);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tDmd); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, DW, DH, 0, gl.RED, gl.UNSIGNED_BYTE, g.drawDmd());
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); const cw = this.canvas.width, ch = this.canvas.height, VH = this.viewH, SH = VH + H - TH, sc = Math.min(cw / W, ch / SH), vw = Math.round(W * sc), vh = Math.round(SH * sc);
    gl.viewport(0, 0, cw, ch); gl.clearColor(.02, .02, .05, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.viewport((cw - vw) >> 1, (ch - vh) >> 1, vw, vh); this.resH = SH;
    this.use('out', { uTex: this.final.tex, uDmd: this.tDmd }, { uScale: sc, uCrt: this.crt ? 1 : 0, uShake: g.shake, uView: VH, uCam: this.scroll ? Math.round(this.cam * sc) / sc : 0 }); this.quad(0, 0, W, SH);
  }
}
