'use strict';
// Table geometry, shared by physics, artwork and lamps. Units are virtual pixels, y down.
const BR = 5.5;                         // ball radius
const MIR = 305;                        // mirror axis * 2 for the lower playfield
const G_ACC = 450;                      // table gravity px/s^2
const arc = (cx, cy, rx, ry, a0, a1, n = 18) => [...Array(n + 1)].map((_, i) => { const a = lerp(a0, a1, i / n) * Math.PI / 180; return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });
const mir = pts => pts.map(([x, y]) => [MIR - x, y]);

const T = {
  outer: [[60, 512], [6, 440], [6, 364], [16, 346], [16, 282], [6, 258], ...arc(90, 90, 84, 84, 180, 270), ...arc(232, 90, 84, 84, 270, 360), [316, 470]],
  shooterWall: [[299, 470], [299, 100]],
  rightWall: [[245, 512], [299, 440], [299, 364], [289, 346], [289, 282], [299, 258]],
  solids: {
    left: [[34, 244], [27, 200], ...arc(90, 90, 63, 60, 180, 270, 12), [99, 30], [99, 60], [95, 75], [95, 222], [66, 222], [64, 250], [57, 250], [57, 205], [40, 205], [40, 250]],
    right: [[181, 30], ...arc(232, 90, 47, 60, 270, 360, 12), [279, 200], [271, 244], [265, 250], [265, 226], [243, 226], [243, 250], [238, 250], [236, 222], [206, 222], [206, 85], [181, 60]],
    mid: [[95, 172], [171, 188], [171, 224], [169, 224], [169, 212], [153, 193], [134, 193], [119, 212], [119, 238], [117, 238], [117, 214], [95, 214]],
  },
  thin: [[[94.5, 222], [94.5, 250]], [[206, 222], [206, 250]], [[119.5, 34], [119.5, 56]], [[140, 34], [140, 56]], [[160.5, 34], [160.5, 56]],
    [[24, 386], [24, 418], [92, 454]], mir([[24, 386], [24, 418], [92, 454]])],
  sling: [[46, 376], [46, 409], [82, 430]],
  bumpers: [{ x: 124, y: 98, r: 13 }, { x: 177, y: 98, r: 13 }, { x: 151, y: 138, r: 13 }],
  gate: [[299, 100], [316, 80]],
  post: [[101, 7], [101, 29]],
  flip: { x: 98, y: 463, len: 46, r0: 5.5, r1: 3, rest: 28, up: -30 },
  dem: [292, 314, 336], targetX: 16, eneX: 289,
  osc: [[119.5, 135], [136, 152], [153, 168.5]], oscY: 221,
  scoops: { SL: { x: 106, y: 225, r: 7 }, SR: { x: 254, y: 237, r: 7 }, LOCK: { x: 143.5, y: 202, r: 8 } },
  captive: { x: 48.5, y: 252, top: 213 },
  spinner: { x0: 272, x1: 299, y: 222 },
  aims: [[18, 246], [48.5, 240], [79, 232], [106, 230], [188, 214], [221, 232], [254, 238], [286, 246]],
  shooter: { x: 307.5, y: 464 },
  mini: {
    walls: [[37 - 9, 236], [28, 230], [9, 214], [9, 72], [22, 62], [52, 62], [65, 72], [65, 214], [46, 230], [46, 236]],
    holes: [[37, 106], [25, 148], [49, 186]], hr: 6,
    lights: [[17, 98], [57, 98], [57, 144], [17, 170], [17, 200], [57, 204]],
  },
  rails: {
    RL: { climb: 5, pts: [[79, 232], [79, 180], [78, 120], [80, 84], [92, 69], [106, 84], [109, 120], [106, 170], [88, 225], [52, 285], [35, 330], [34, 384]] },
    RR: { climb: 5, pts: [[221, 232], [224, 180], [232, 120], [240, 74], [254, 59], [266, 74], [267, 120], [268, 200], [268, 300], [271, 384]] },
    BRIDGE: { climb: 0, pts: [[240, 74], [236, 48], [218, 26], [190, 18], [150, 17], [110, 18], [64, 32], [42, 54], [37, 74]] },
    EXIT: { climb: 0, pts: [[37, 232], [36, 262], [34, 320], [34, 384]] },
  },
  sensors: [
    { id: 'loopL', x0: 6, x1: 27, y0: 100, y1: 118, up: 1 }, { id: 'loopR', x0: 279, x1: 299, y0: 104, y1: 122, up: 1 },
    { id: 'trsi0', x0: 100, x1: 119, y0: 40, y1: 50 }, { id: 'trsi1', x0: 120, x1: 140, y0: 40, y1: 50 },
    { id: 'trsi2', x0: 140, x1: 160, y0: 40, y1: 50 }, { id: 'trsi3', x0: 161, x1: 181, y0: 40, y1: 50 },
    { id: 'inL', x0: 25, x1: 46, y0: 396, y1: 408 }, { id: 'inR', x0: 259, x1: 280, y0: 396, y1: 408 },
    { id: 'outL', x0: 6, x1: 23, y0: 396, y1: 408 }, { id: 'outR', x0: 282, x1: 299, y0: 396, y1: 408 },
    { id: 'mid', x0: 171, x1: 206, y0: 196, y1: 206, up: 1 },
  ],
};

// Catmull-Rom sampling of the ramp rails into 1px steps
for (const k in T.rails) {
  const r = T.rails[k], p = r.pts, x = [], y = [];
  for (let i = 0; i < p.length - 1; i++) {
    if (i === r.climb) r.climbS = x.length;
    const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(p.length - 1, i + 2)];
    const n = Math.max(2, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1])));
    for (let j = 0; j < n; j++) {
      const t = j / n, f = q => .5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t * t * t);
      x.push(f(0)); y.push(f(1));
    }
  }
  x.push(p[p.length - 1][0]); y.push(p[p.length - 1][1]);
  r.x = x; r.y = y; r.len = x.length - 1; r.name = k;
}

// Lamps. arrow colours are chosen at runtime (tinted), the others use their own colour.
const LAMPS = [];
(() => {
  const add = (id, shape, x, y, w, h, label, color, ang = 0) => LAMPS.push({ id, shape, x, y, w, h, label, color, ang });
  const modes = ['BOING', 'ROTOZOOM', 'FIRE', 'VECTORS', 'GLENZ', 'COPPER', 'TUNNEL', 'SCROLLER', 'PLASMA', 'LAMERS', 'WARP', 'SWAP'];
  const mc = ['#ff4040', '#ffb020', '#ff7020', '#40c0ff', '#60ffe0', '#ffd040', '#b070ff', '#60ff60', '#ff50d0', '#80ff40', '#80a0ff', '#ffffff'];
  modes.forEach((m, i) => { const c = i % 4, r = i / 4 | 0; add('mode' + i, 'rect', [60, 99, 208, 246][c], [309, 304, 304, 309][c] + r * 17, 37, 12, m, mc[i]); });
  add('aLL', 'arrow', 24, 266, 11, 14, '', '#fff', .1); add('aCAP', 'arrow', 50, 270, 10, 13, '', '#fff', .1);
  add('aLR', 'arrow', 81, 262, 12, 15, '', '#fff', .08); add('aSL', 'arrow', 106, 248, 9, 12, '', '#fff');
  add('aLOCK', 'arrow', 144, 246, 10, 12, '', '#fff'); add('aMID', 'arrow', 188, 236, 10, 13, '', '#fff');
  add('aRR', 'arrow', 222, 262, 12, 15, '', '#fff', -.08); add('aSR', 'arrow', 254, 262, 9, 12, '', '#fff');
  add('aRL', 'arrow', 283, 264, 11, 14, '', '#fff', -.1);
  add('lite', 'rect', 78, 282, 34, 9, 'LITE JP', '#ff9030'); add('jackpot', 'rect', 222, 278, 34, 9, 'JACKPOT', '#ff3030');
  add('path', 'rect', 224, 289, 26, 8, 'COMPO', '#40ffb0');
  add('demo', 'rect', 107, 260, 22, 8, 'DEMO', '#ffe040'); add('xball', 'rect', 107, 270, 24, 8, 'XBALL', '#ff8020');
  add('lock', 'rect', 144, 258, 22, 8, 'LOCK', '#40ff40'); add('super', 'rect', 144, 268, 26, 8, 'SUPER', '#ff40ff');
  add('guru', 'rect', 251, 276, 22, 8, 'GURU', '#ff2020'); add('hurry', 'rect', 251, 286, 24, 8, 'HURRY', '#40e0ff');
  'DEM'.split('').forEach((c, i) => add('demo' + i, 'circ', 25, T.dem[i], 12, 12, c, '#ffe060'));
  'OSC'.split('').forEach((c, i) => add('demo' + (3 + i), 'circ', [127, 144, 161][i], 232, 11, 11, c, '#ffe060'));
  'ENE'.split('').forEach((c, i) => add('demo' + (6 + i), 'circ', 281, T.dem[i], 12, 12, c, '#ffe060'));
  'TRSI'.split('').forEach((c, i) => add('trsi' + i, 'circ', [109.5, 130, 150.5, 171][i], 46, 12, 12, c, '#50d0ff'));
  add('grp0', 'rect', 106, 378, 40, 9, 'ANDROMEDA', '#60a0ff'); add('grp1', 'rect', 152, 373, 40, 9, 'FAIRLIGHT', '#ff6060');
  add('grp2', 'rect', 199, 378, 32, 9, 'SANITY', '#60ff80'); add('grp3', 'rect', 113, 392, 34, 9, 'KEFRENS', '#ffb040'); add('grp4', 'rect', 192, 392, 26, 9, 'MELON', '#ff70e0');
  [[112, 410, '2X'], [122, 427, '4X'], [183, 427, '6X'], [193, 410, '8X']].forEach((b, i) => add('bx' + i, 'circ', b[0], b[1], 13, 13, b[2], '#fff080'));
  add('again', 'rect', 152.5, 456, 46, 9, 'SHOOT AGAIN', '#ff8040');
  add('inL', 'circ', 35, 372, 9, 9, '', '#ff3030'); add('inR', 'circ', 270, 372, 9, 9, '', '#ff3030');
})();
const LAMP = Object.fromEntries(LAMPS.map(l => [l.id, l]));
