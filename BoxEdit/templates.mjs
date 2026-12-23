import { bounds, diff, dot, polygon } from './solid.mjs';

const storageKey = 'boxedit.templates.v1';

// Symbols identify editable patches, including all the fragments around a hole.
// Store their equivalence, not the symbols themselves, and renew them per drop.
export function pack(solid) {
  const ids = new Map();
  return solid.map(({ patch, points, emission }) => {
    if (!ids.has(patch)) ids.set(patch, ids.size);
    return { patch: ids.get(patch), points, ...(emission !== undefined && { emission }) };
  });
}

export function unpack(tiles) {
  const patches = new Map();
  if (!Array.isArray(tiles) || !tiles.length) throw Error('Missing template geometry.');
  return tiles.map(({ patch, points, emission }) => {
    if (!Number.isSafeInteger(patch) || !Array.isArray(points) || points.length < 3 ||
        !points.every(p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)) ||
        (emission !== undefined && (typeof emission !== 'string' || !/^#[0-9a-f]{6}$/i.test(emission))))
      throw Error('Invalid template polygon.');
    if (!patches.has(patch)) patches.set(patch, Symbol());
    const tile = polygon(points, patches.get(patch));
    if (emission !== undefined) tile.emission = emission;
    if (!Number.isFinite(tile.offset)) throw Error('Invalid template plane.');
    return tile;
  });
}

function thumbnail(canvas, solid) {
  canvas.width = 112;
  canvas.height = 100;
  const ctx = canvas.getContext('2d');
  const eye = [0.7, 0.8, 1];
  const visible = solid.filter(t => dot(t.normal, eye) > 0).map(({ points, normal, emission }) => ({
    points: points.map(([x,y,z]) => [x - 0.7*z, 0.38*x - 1.22*y + 0.54*z, dot([x,y,z], eye)]),
    color: emission ?? (normal[1] > 0.99 ? '#a1adbc' : normal[0] > 0.5 ? '#c47414' : '#ffa219')
  }));
  const { lo, hi } = bounds(visible.flatMap(t => t.points));
  const scale = Math.min(98 / (hi[0] - lo[0]), 88 / (hi[1] - lo[1]));
  ctx.translate(56, 50);
  ctx.scale(scale, scale);
  ctx.translate(-(hi[0] + lo[0]) / 2, -(hi[1] + lo[1]) / 2);
  for (const tile of visible) tile.depth = tile.points.reduce((sum, p) => sum + p[2], 0) / tile.points.length;
  for (const { points, color } of visible.sort((a, b) => a.depth - b.depth)) {
    ctx.beginPath();
    for (const [x,y] of points) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fillStyle = ctx.strokeStyle = color;
    ctx.lineWidth = 1 / scale;
    ctx.fill();
    ctx.stroke();
  }
}

export function templatePanel(getSolid, startDrag) {
  const button = document.querySelector('#templates'), panel = document.querySelector('#library');
  const input = panel.querySelector('input'), list = panel.querySelector('#template-list');
  const error = panel.querySelector('#template-error'), hint = panel.querySelector('#library-hint');
  function card({ name, tiles }) {
    if (typeof name !== 'string' || !name.trim()) throw Error('Missing template name.');
    const solid = unpack(tiles);
    const { lo, hi } = bounds(solid.flatMap(t => t.points));
    const row = document.createElement('div');
    row.className = 'template';
    row.title = `Drag ${name} into the scene`;
    row.innerHTML = `<canvas aria-hidden="true"></canvas><strong></strong>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 4h.01M13 4h.01M7 10h.01M13 10h.01M7 16h.01M13 16h.01"/></svg>`;
    const label = row.querySelector('strong'), dimensions = document.createElement('small');
    label.textContent = name;
    dimensions.textContent = diff(hi, lo).map(x => Number((x / 10).toFixed(2))).join(' × ') + ' m';
    label.append(dimensions);
    thumbnail(row.querySelector('canvas'), solid);
    row.onpointerdown = e => {
      if (e.button === 0 && e.isPrimary) startDrag(e, unpack(tiles));
    };
    return row;
  }

  function refresh(name) {
    error.hidden = true;
    try {
      const entries = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
      if (!Array.isArray(entries)) throw Error('Invalid template list.');
      if (name) {
        if (entries.some(entry => entry.name === name)) throw Error('That name is taken. Choose another name.');
        entries.unshift({ name, tiles: pack(getSolid()) });
      }
      const rows = entries.map(card);
      if (name) {
        localStorage.setItem(storageKey, JSON.stringify(entries));
        input.value = '';
        input.blur();
      }
      list.replaceChildren(...rows);
      list.scrollTop = 0;
      hint.textContent = rows.length ? 'Drag onto the grid or a face, then transform and apply.' : 'Templates are saved in this browser.';
    } catch (cause) {
      error.textContent = `Could not ${name ? 'save' : 'load'} templates: ${cause.message}`;
      error.hidden = false;
    }
  }
  button.onclick = () => {
    panel.hidden = !panel.hidden;
    button.setAttribute('aria-expanded', !panel.hidden);
    if (!panel.hidden) refresh();
  };
  panel.querySelector('form').onsubmit = e => {
    e.preventDefault();
    const name = input.value.trim();
    if (getSolid().length && name) refresh(name);
    else if (!name) {
      input.value = '';
      input.reportValidity();
    }
  };
}
