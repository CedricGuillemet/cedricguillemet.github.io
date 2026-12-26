'use strict';
// Procedural WebAudio sound: a tiny four channel "tracker" (bass, arpeggio, lead, drums) and synthesised effects.
const SONGS = (() => {
  const am = [0, 3, 7, 12], ma = [0, 4, 7, 12], A = 57, C = 60, D = 62, E = 64, F = 65, G = 67;
  return {
    attract: {
      bpm: 112, lead: 'triangle', echo: .5, drums: 'k...h...s...h...', bass: 'x.....x.x.....x.', arp: 'x.x.x.x.x.x.x.x.',
      chords: [[A, am], [F, ma], [C, ma], [G, ma], [A, am], [F, ma], [D, am], [E, ma]],
      tune: 'E5 . . . C5 . D5 E5|F5 . . E5 C5 . A4 .|G5 . . . E5 . F5 G5|D5 . . . B4 . G4 .|A5 . . G5 E5 . C5 .|A4 . C5 . F5 . E5 .|D5 . F5 . A5 . F5 D5|E5 . . . G#5 . B5 .',
    },
    main: {
      bpm: 140, lead: 'square', echo: .35, drums: 'k.h.s.h.k.k.s.h.', bass: 'x.xox.xox.xox.xo', arp: 'x.x.x.x.x.x.x.x.',
      chords: [[A, am], [F, ma], [G, ma], [E, am], [A, am], [F, ma], [G, ma], [E, am], [F, ma], [G, ma], [A, am], [A, am], [F, ma], [G, ma], [E, ma], [E, ma]],
      tune: 'A4 . C5 E5 . D5 C5 D5|C5 . A4 F4 . A4 C5 .|B4 . D5 G5 . F5 D5 B4|E5 . . B4 G4 . B4 .|A4 . C5 E5 . D5 C5 D5|F5 . E5 C5 . A4 C5 .|D5 . B4 G4 . B4 D5 G5|E5 . . . - - B4 G4|' +
        'A5 . G5 F5 . E5 C5 .|B4 . D5 . G5 . A5 B5|C6 . B5 A5 . E5 . C5|A4 . . . - E5 G5 A5|F5 . . A5 . . C6 .|B5 . . G5 . . D5 .|G#5 . B5 . E5 . G#5 .|B5 . . . E5 D5 C5 B4',
    },
    mode: {
      bpm: 150, lead: 'sawtooth', echo: .3, drums: 'k.hhs.h.k.hks.hh', bass: 'xxoxxxoxxxoxxxox', arp: 'x..x..x.x..x..x.',
      chords: [[D, am], [D, am], [A + 1, ma], [C, ma], [D, am], [D, am], [G, am], [A, ma]],
      tune: 'D5 . . F5 . . E5 .|D5 . A4 . D5 . F5 .|D5 . . A#5 . . A5 .|G5 . E5 . C5 . E5 .|A5 . . F5 . . E5 .|D5 . F5 . A5 . D6 .|A#5 . . G5 . . D5 .|C#5 . E5 . A5 . . .',
    },
    multi: {
      bpm: 165, lead: 'square', echo: .25, drums: 'k.h.k.h.k.h.k.hs', bass: '..x...x...x...x.', arp: 'xxxxxxxxxxxxxxxx',
      chords: [[E, am], [C, ma], [G, ma], [D, ma], [E, am], [C, ma], [A, am], [B4(), ma]],
      tune: 'B5 . B5 A5 G5 . E5 .|G5 . G5 E5 C5 . E5 .|D5 . G5 . B5 . A5 G5|A5 . F#5 . D5 . F#5 .|E5 . G5 . B5 . E6 .|C6 . B5 . G5 . E5 .|A5 . . C6 . . B5 A5|B5 . F#5 . D#5 . B4 .',
    },
    mega: {
      bpm: 176, lead: 'sawtooth', echo: .3, drums: 'k.hsk.hsk.hskshs', bass: 'xoxoxoxoxoxoxoxo', arp: 'xxxxxxxxxxxxxxxx',
      chords: [[A, am], [C, ma], [D, ma], [F, ma], [A, am], [C, ma], [G, ma], [E, ma]],
      tune: 'A5 . E5 . A5 B5 C6 .|G5 . E5 . C5 . G5 .|F#5 . A5 . D6 . A5 .|C6 . A5 . F5 . A5 .|E6 . C6 . A5 . C6 .|G5 . C6 . E6 . D6 C6|B5 . D6 . G5 . B5 .|G#5 . B5 . E6 . . .',
    },
  };
  function B4() { return 59; }
})();

class Sound {
  constructor() { this.ctx = null; this.muted = false; this.song = null; this.want = 'none'; this.last = {}; }
  // Browsers only allow sound after a user gesture: call from the first key press or tap.
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = this.ctx = new AC(), comp = c.createDynamicsCompressor(); comp.connect(c.destination);
    this.out = c.createGain(); this.out.gain.value = this.muted ? 0 : .8; this.out.connect(comp);
    this.mus = c.createGain(); this.mus.gain.value = .34; this.mus.connect(this.out);
    this.fx = c.createGain(); this.fx.gain.value = .55; this.fx.connect(this.out);
    this.echo = c.createDelay(1); this.echoFb = c.createGain(); this.echoFb.gain.value = .38; this.echo.connect(this.echoFb); this.echoFb.connect(this.echo); this.echo.connect(this.mus);
    const n = this.noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    setInterval(() => this.sequence(), 25);
    this.music(this.want);
  }
  toggleMute() { this.muted = !this.muted; if (this.ctx) this.out.gain.setTargetAtTime(this.muted ? 0 : .8, this.ctx.currentTime, .02); return this.muted; }
  setPaused(p) { if (this.ctx) p ? this.ctx.suspend() : this.ctx.resume(); }

  // ---- music ----
  music(name) {
    this.want = name; if (!this.ctx) return; const s = SONGS[name], t = this.ctx.currentTime;
    if (this.bus) { this.bus.gain.setTargetAtTime(0, t, .03); const b = this.bus; setTimeout(() => b.disconnect(), 400); this.bus = null; }
    this.song = s || null; if (!s) return;
    if (!s.notes) s.notes = s.tune.split('|').flatMap(b => b.trim().split(/\s+/));
    const mk = (dest, pan, g) => { const n = this.ctx.createGain(), p = this.ctx.createStereoPanner(); n.gain.value = g; p.pan.value = pan; n.connect(p); p.connect(dest); return n; };
    this.bus = this.ctx.createGain(); this.bus.connect(this.mus);
    this.ch = { bass: mk(this.bus, -.25, .9), arp: mk(this.bus, .55, .32), lead: mk(this.bus, -.3, .42), drum: mk(this.bus, .1, 1) };
    const e = this.ctx.createGain(); e.gain.value = s.echo; this.ch.lead.connect(e); e.connect(this.echo);
    this.stepDur = 60 / s.bpm / 4; this.echo.delayTime.setValueAtTime(this.stepDur * 3, t); this.stepN = 0; this.next = t + .06;
  }
  sequence() {
    const s = this.song; if (!s || this.ctx.state !== 'running') return; const now = this.ctx.currentTime;
    if (this.next < now - .3) this.next = now + .05;
    while (this.next < now + .13) { this.playStep(s, this.stepN++, this.next); this.next += this.stepDur; }
  }
  playStep(s, n, t) {
    const k = n & 15, bar = n >> 4, [root, kind] = s.chords[bar % s.chords.length], d = this.stepDur, loop = Math.floor(bar / s.chords.length), hz = m => 440 * 2 ** ((m - 69) / 12);
    const b = s.bass[k]; if (b !== '.') this.osc('sawtooth', hz(root - 24 + (b === 'o' ? 12 : 0)), t, d * .9, .55, this.ch.bass, { lp: 900, lpEnd: 180 });
    if (s.arp[k] === 'x') { // three notes cycled at 50Hz on one channel, the Amiga way
      const o = this.osc('square', hz(root), t, d * 1.6, .3, this.ch.arp, { hold: 1 }), up = loop & 1 && k > 7 ? 12 : 0;
      for (let i = 0; i * .02 < d * 1.6; i++) o.frequency.setValueAtTime(hz(root + kind[i % kind.length] + up), t + i * .02);
    }
    if (!(k & 1)) {
      const i = (n >> 1) % s.notes.length, tk = s.notes[i];
      if (tk !== '.' && tk !== '-') {
        let l = 1; while (s.notes[i + l] === '.' && l < 8) l++;
        const m = tk.match(/^([A-G])(#?)(\d)$/), note = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]] + (m[2] ? 1 : 0) + 12 * (+m[3] + 1), dur = l * d * 2 * .95;
        const o = this.osc(s.lead, hz(note), t, dur, .4, this.ch.lead, { lp: 3200, hold: 1 });
        if (dur > .25) { const v = this.ctx.createOscillator(), g = this.ctx.createGain(); v.frequency.value = 6; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(hz(note) * .012, t + .3); v.connect(g); g.connect(o.frequency); v.start(t); v.stop(t + dur + .1); }
      }
    }
    const q = bar % 8 === 7 && k > 11 ? 's' : s.drums[k];
    if (q === 'k') this.osc('sine', 150, t, .16, .95, this.ch.drum, { to: 42 });
    if (q === 's') { this.noise(t, .14, 1800, .5, this.ch.drum, 'highpass'); this.osc('triangle', 210, t, .08, .5, this.ch.drum, { to: 120 }); }
    if (q === 'h') this.noise(t, .035, 7500, .22, this.ch.drum, 'highpass');
  }

  // ---- synth voices ----
  osc(type, f, t, dur, vol, dest, o = {}) {
    const c = this.ctx, v = c.createOscillator(), g = c.createGain(); v.type = type; v.frequency.setValueAtTime(Math.max(20, f), t);
    if (o.to) v.frequency.exponentialRampToValueAtTime(Math.max(20, o.to), t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .003);
    if (o.hold) g.gain.setValueAtTime(vol * .8, t + dur * .7);
    g.gain.exponentialRampToValueAtTime(.001, t + dur);
    if (o.lp) { const l = c.createBiquadFilter(); l.type = 'lowpass'; l.Q.value = 5; l.frequency.setValueAtTime(o.lp, t); if (o.lpEnd) l.frequency.exponentialRampToValueAtTime(o.lpEnd, t + dur); v.connect(l); l.connect(g); } else v.connect(g);
    g.connect(dest); v.start(t); v.stop(t + dur + .02); return v;
  }
  noise(t, dur, f, vol, dest, type = 'bandpass', to) {
    const c = this.ctx, s = c.createBufferSource(), g = c.createGain(), l = c.createBiquadFilter(); s.buffer = this.noiseBuf; s.loop = true;
    l.type = type; l.frequency.setValueAtTime(f, t); if (to) l.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur);
    s.connect(l); l.connect(g); g.connect(dest); s.start(t, Math.random() * .5); s.stop(t + dur + .02);
  }
  sfx(name, v = 0) {
    if (!this.ctx || this.ctx.state !== 'running') return; const t = this.ctx.currentTime, f = SFX[name]; if (!f || t - (this.last[name] ?? -1) < .025) return; this.last[name] = t;
    f((type, a, b, dur, vol, dl = 0) => this.osc(type, a, t + dl, dur, vol, this.fx, { to: b }), (dur, a, vol, dl = 0, type, to) => this.noise(t + dl, dur, a, vol, this.fx, type, to), +v || 0);
  }
}

// o(type, from Hz, to Hz, duration, volume, delay)   n(duration, Hz, volume, delay, filter, to Hz)
const SFX = (() => {
  const run = (o, notes, d, len, vol = .3, type = 'square') => notes.forEach((m, i) => { const f = 440 * 2 ** ((m - 69) / 12); o(type, f, f, len, vol, i * d); });
  return {
    flip: (o, n) => { o('triangle', 150, 60, .06, .7); n(.03, 2400, .35); },
    plunge: (o, n) => { n(.25, 500, .6, 0, 'bandpass', 2600); o('sine', 90, 260, .2, .6); },
    nudge: (o, n) => { o('sine', 90, 40, .15, .9); n(.08, 300, .5); },
    warn: o => { for (let i = 0; i < 3; i++) o('sawtooth', 220, 160, .12, .4, i * .16); },
    tilt: (o, n) => { o('sawtooth', 400, 30, 1.4, .6); n(1, 900, .3, 0, 'lowpass', 60); },
    drain: (o, n) => { o('square', 500, 50, .7, .3); n(.3, 200, .5, .5); },
    save: o => run(o, [69, 73, 76, 81, 76, 81], .07, .1),
    start: (o, n) => { n(.05, 1500, .5); n(.05, 1500, .5, .14); run(o, [57, 64, 69, 73, 76, 81], .06, .14); },
    feed: (o, n) => { n(.05, 700, .6); o('sine', 160, 80, .09, .6); },
    kick: (o, n) => { o('sine', 200, 50, .12, .9); n(.08, 1200, .5); },
    scoop: (o, n) => { o('triangle', 500, 90, .22, .6); n(.1, 400, .4); },
    spin: o => o('square', 1300, 900, .03, .18),
    loop: o => run(o, [64, 67, 71, 76], .045, .08),
    ramp: o => run(o, [57, 61, 64, 69, 73, 76, 81], .04, .1),
    rampfail: o => o('square', 420, 110, .35, .25),
    wire: (o, n) => { n(.12, 3800, .3, 0, 'bandpass', 1500); o('triangle', 900, 500, .06, .3); },
    clack: (o, n) => { o('triangle', 1900, 1500, .04, .8); n(.02, 4000, .4); },
    sling: (o, n) => { o('sawtooth', 260, 90, .09, .5); n(.05, 1700, .5); },
    jet: (o, n) => { o('square', 180 + Math.random() * 240, 60, .14, .45); n(.05, 900, .5); },
    lane: o => o('square', 880, 880, .07, .25), lane2: o => run(o, [81, 88], .05, .07, .25),
    outlane: o => o('sawtooth', 330, 70, .8, .4),
    tgt: (o, n) => { o('square', 660, 990, .08, .3); n(.03, 3000, .3); },
    letter: o => run(o, [72, 76, 79, 84], .05, .09),
    drop: (o, n) => { o('triangle', 320, 90, .1, .8); n(.06, 1400, .5); },
    reset: (o, n) => { for (let i = 0; i < 3; i++) n(.04, 1000, .5, i * .05); },
    lock: (o, n) => { n(.08, 600, .7); run(o, [52, 59, 64, 71], .09, .2, .3, 'sawtooth'); },
    ping: (o, n, v) => o('square', 700 + v * 60, 700 + v * 60, .06, .25), blip: o => o('square', 440, 440, .035, .2), pop: (o, n) => { n(.15, 900, .6, 0, 'lowpass', 100); o('square', 300, 50, .12, .3); },
    laser: o => o('sawtooth', 1500, 150, .14, .2), crash: (o, n) => { n(.6, 1400, .8, 0, 'lowpass', 60); o('sawtooth', 160, 30, .5, .5); },
    award: o => { run(o, [69, 73, 76, 81, 85, 88, 93], .06, .18); run(o, [45, 57], .2, .3, .4, 'sawtooth'); },
    jackpot: (o, n) => { for (let r = 0; r < 3; r++) [57, 64, 69, 73].forEach((m, i) => { const f = 440 * 2 ** ((m + r * 5 - 69) / 12); o('sawtooth', f, f * 1.01, .32, .22, r * .2 + i * .008); }); n(.9, 6000, .25, 0, 'highpass'); o('sine', 110, 40, .5, .9); },
    modestart: (o, n) => { o('sawtooth', 110, 880, .45, .35); n(.45, 300, .4, 0, 'bandpass', 5000); run(o, [69, 76, 81], .07, .2, .3); o('sine', 120, 40, .4, .9, .45); },
    modehit: o => run(o, [64, 69, 73, 76, 81], .05, .14, .3, 'sawtooth'),
    modeend: o => run(o, [69, 65, 62, 57], .1, .2, .25),
    multiball: (o, n) => { for (let i = 0; i < 6; i++) o('sawtooth', 330, 990, .22, .35, i * .2); n(1.2, 200, .5, 0, 'bandpass', 6000); },
    bonus: (o, n, v) => run(o, [60 + v * 3, 67 + v * 3], .06, .12), tick: o => o('square', 1100, 1100, .03, .22),
    greet: o => run(o, [64, 71, 76, 80, 83, 88], .07, .22, .28), guru: o => { for (let i = 0; i < 4; i++) o('square', i & 1 ? 200 : 300, i & 1 ? 200 : 300, .13, .4, i * .15); },
    knock: (o, n) => { o('sine', 240, 60, .09, 1); n(.04, 1800, .9); }, over: o => run(o, [69, 68, 67, 66, 65, 64, 57], .16, .3, .3, 'sawtooth'),
    drive: (o, n) => { n(.05, 260, .8); o('square', 80, 60, .05, .4); },
  };
})();
