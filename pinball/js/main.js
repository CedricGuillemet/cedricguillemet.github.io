'use strict';
// Boot, input and main loop.
(async () => {
  const canvas = document.getElementById('game'), help = document.getElementById('help'), note = document.getElementById('note');
  const fail = e => { console.error(e); note.textContent = 'Could not start: ' + (e.message || e); note.hidden = false; };
  let store; try { store = window.localStorage; store.getItem('x'); } catch { const m = {}; store = { getItem: k => m[k] ?? null, setItem: (k, v) => { m[k] = v; } }; }
  const sound = new Sound(), game = new Game(sound, store); let view;
  try { await Art.load(); Art.build(); view = new Renderer(canvas); } catch (e) { return fail(e); }
  let paused = false; const setPaused = p => { paused = p; sound.setPaused(p); note.textContent = 'PAUSED'; note.hidden = !p; };

  const KEYS = { ShiftLeft: 'L', ArrowLeft: 'L', KeyZ: 'L', KeyW: 'L', ShiftRight: 'R', ArrowRight: 'R', KeyM: 'R', Slash: 'R', Space: 'A', ArrowDown: 'A' };
  const held = {}, sides = { L: 0, R: 0, A: 0 }, press = (k, d) => { sides[k] = Math.max(0, sides[k] + (d ? 1 : -1)); if (d ? sides[k] === 1 : sides[k] === 0) game.key(k, d); };
  const fullscreen = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
  addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return; const c = e.code; sound.unlock();
    if (KEYS[c] || ['ArrowUp', 'Enter', 'Tab'].includes(c)) e.preventDefault(); if (e.repeat) return;
    if (c === 'KeyP' || c === 'Escape') return setPaused(!paused);
    if (c === 'KeyF') return fullscreen(); if (c === 'KeyC') return void (view.crt = !view.crt); if (c === 'KeyV') { view.scroll = !view.scroll; return fitHelp(); } if (c === 'KeyH') return void (help.hidden = !help.hidden);
    if (c === 'KeyK') return void sound.toggleMute(); if (paused) return;
    if (c === 'Enter' || c === 'Digit1') return game.start();
    if (c === 'ArrowUp' || c === 'KeyT') return game.nudge(rnd() < .5 ? -45 : 45); if (c === 'KeyX') return game.nudge(60); if (c === 'KeyN') return game.nudge(-60);
    if (KEYS[c] && !held[c]) { held[c] = 1; press(KEYS[c], true); }
  });
  addEventListener('keyup', e => { const c = e.code; if (held[c]) { delete held[c]; press(KEYS[c], false); } });
  const releaseAll = () => { for (const c in held) { delete held[c]; press(KEYS[c], false); } for (const [id, k] of touches) press(k, false); touches.clear(); };
  // touch and mouse: left / right half = flippers, bottom strip (dot matrix) = start / plunger / action
  const touches = new Map();
  canvas.addEventListener('pointerdown', e => {
    e.preventDefault(); sound.unlock(); if (paused) return setPaused(false); const r = canvas.getBoundingClientRect(), sh = view.viewH + H - TH, sc = Math.min(r.width / W, r.height / sh), y = (e.clientY - r.top - (r.height - sh * sc) / 2) / sc;
    if (game.state === 'attract') return game.start(); const k = y > view.viewH - 20 ? 'A' : e.clientX < r.left + r.width / 2 ? 'L' : 'R'; touches.set(e.pointerId, k); press(k, true);
  });
  for (const n of ['pointerup', 'pointercancel']) addEventListener(n, e => { const k = touches.get(e.pointerId); if (k) { touches.delete(e.pointerId); press(k, false); } });
  addEventListener('blur', () => { releaseAll(); if (!paused && game.state === 'play' && !window.NO_AUTOPAUSE) setPaused(true); });
  canvas.addEventListener('contextmenu', e => e.preventDefault());

  // the key list only shows when the margin beside the table can hold it
  const fitHelp = () => { help.style.display = (innerWidth - W * Math.min(innerWidth / W, innerHeight / (view.viewH + H - TH))) / 2 > 264 ? '' : 'none'; };
  addEventListener('resize', fitHelp); fitHelp();

  let last = performance.now();
  const frame = now => { const dt = Math.min(.04, (now - last) / 1000); last = now; if (!paused && !window.STEP) { game.update(dt); game.updateLamps(); view.draw(game, dt); } else if (!window.STEP) view.draw(game, 0); requestAnimationFrame(frame); };
  requestAnimationFrame(frame);
  window.MEGADEMO = { game, view, sound };
})();
