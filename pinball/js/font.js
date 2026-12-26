'use strict';
// Bitmap fonts: s = 3x5, m = 5x7, t = bold 14-high, b = 10x14 (scale2x of m)
const FONT = { s: {}, m: {}, t: {}, b: {} };
(() => {
  const m = '0000000000 00005F0000 0007000700 147F147F14 242A7F2A12 2313086462 3649552250 0005030000 001C224100 0041221C00 14083E0814 08083E0808 0050300000 0808080808 0060600000 2010080402 ' +
    '3E5149453E 00427F4000 4261514946 2141454B31 1814127F10 2745454539 3C4A494930 0171090503 3649494936 064949291E 0036360000 0056360000 0814224100 1414141414 0041221408 0201510906 ' +
    '324979413E 7E1111117E 7F49494936 3E41414122 7F4141221C 7F49494941 7F09090901 3E4149497A 7F0808087F 00417F4100 2040413F01 7F08142241 7F40404040 7F020C027F 7F0408107F 3E4141413E ' +
    '7F09090906 3E4151215E 7F09192946 4649494931 01017F0101 3F4040403F 1F2040201F 3F4038403F 6314081463 0708700807 6151494543 007F414100 0204081020 0041417F00 0402010204 4040404040';
  m.split(' ').forEach((hex, i) => {
    let cols = [0, 1, 2, 3, 4].map(c => parseInt(hex.substr(c * 2, 2), 16));
    const digit = i >= 16 && i <= 25;
    if (i === 0) cols = [0, 0, 0];
    else if (!digit) { while (!cols[0]) cols.shift(); while (!cols[cols.length - 1]) cols.pop(); }
    const rows = [...Array(7)].map((_, y) => cols.map(c => c >> y & 1));
    FONT.m[String.fromCharCode(32 + i)] = rows;
  });
  const s3 = { A: 25755, B: 65656, C: 34443, D: 65556, E: 74647, F: 74644, G: 34553, H: 55755, I: 72227, J: 11152, K: 55655, L: 44447, M: 57755, N: 65555, O: 25552, P: 65644, Q: 25563, R: 65655, S: 34216, T: 72222, U: 55557, V: 55552, W: 55775, X: 55255, Y: 55222, Z: 71247,
    0: 75557, 1: 26227, 2: 71747, 3: 71717, 4: 55711, 5: 74717, 6: 74757, 7: 71122, 8: 75757, 9: 75717, '.': '00002', ',': '00024', '-': '00700', ':': '02020', '!': 22202, '+': '02720', '/': 11244, "'": 22000, '?': 61202, '%': 51245, '*': '05250', '(': 12221, ')': 42224, '=': '07070', ' ': '00000', '<': 12421, '>': 42124, '&': 25253 };
  for (const k in s3) FONT.s[k] = String(s3[k]).split('').map(d => [d >> 2 & 1, d >> 1 & 1, d & 1]);
  const scale2 = r => {
    const h = r.length, w = r[0].length, g = (x, y) => x < 0 || y < 0 || x >= w || y >= h ? 0 : r[y][x];
    const o = [...Array(h * 2)].map(() => Array(w * 2).fill(0));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = g(x, y), a = g(x, y - 1), b = g(x + 1, y), c = g(x - 1, y), d = g(x, y + 1);
      o[y * 2][x * 2] = c === a && c !== d && a !== b ? a : p;
      o[y * 2][x * 2 + 1] = a === b && a !== c && b !== d ? b : p;
      o[y * 2 + 1][x * 2] = d === c && d !== b && c !== a ? c : p;
      o[y * 2 + 1][x * 2 + 1] = b === d && b !== a && d !== c ? d : p;
    }
    return o;
  };
  FONT.scale2 = scale2;
  for (const k in FONT.m) {
    const r = FONT.m[k];
    FONT.b[k] = scale2(r);
    const bold = r.map(row => [...row, 0].map((v, x) => v | (x ? row[x - 1] : 0)));
    FONT.t[k] = bold.flatMap(row => [row, row]);
  }
  FONT.gap = { s: 1, m: 1, t: 1, b: 1 };
  FONT.width = (f, s) => { let w = 0; for (const c of s) { const g = FONT[f][c] || FONT[f][' ']; w += g[0].length + FONT.gap[f]; } return w - FONT.gap[f]; };
})();
