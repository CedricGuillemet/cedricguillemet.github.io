import { EPS, axes, add, diff, dot, length, unit, basis, midpoint, bounds, split, boolean, union } from './solid.mjs';
import { initialCube, cubeAtRay, templateOffset, translate, transformTemplate, surfaces, outline, raycast, target, extrude, opening, punch, paintSurface, bevelTarget, bevel } from './geometry.mjs';
import { renderer } from './renderer.mjs';
import { pack, templatePanel } from './templates.mjs';
import { createBaker } from './lightmap.mjs';

const $ = selector => document.querySelector(selector);
const canvas = $('#handles'), ctx = canvas.getContext('2d');
const compass = $('#compass'), dial = compass.getContext('2d');
const output = $('output'), help = $('dialog');
const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
const pointAt = e => [e.clientX, e.clientY];
const camera = { yaw: 0.62, pitch: 0.52, orbit: false };
let solid, faces, center, size, view, animation;
let hover, selected, gesture, pointer, arrow, markers, pending, gizmo, dirty = true;
let clickStart, firstClick;
let mode = 'edit', eraseLight = false;
let renderMode = 'schematic', revision = 0, baked, baker, baking = false, bakeTimer, deviceFailure;
const past = [], future = [], keys = new Set();
const modifiers = new Set();

function model(next) {
  solid = next;
  faces = surfaces(solid);
  $('#save-template button').disabled = !solid.length;
  invalidateBake();
  updateView();
  scheduleBake();
}

function validBake() {
  return renderMode === 'lit' && !pending && gesture?.action !== 'place' && baked?.solid === solid;
}

function bakeStatus(text, error = false) {
  const status = $('#bake-status');
  status.hidden = renderMode !== 'lit';
  status.textContent = text;
  status.dataset.error = error;
}

function invalidateBake() {
  revision++;
  baked = null;
  clearTimeout(bakeTimer);
  if (renderMode === 'lit') bakeStatus('Lightmap out of date. Showing Schematic.');
}

function scheduleBake() {
  clearTimeout(bakeTimer);
  if (renderMode !== 'lit' || validBake() || document.hidden) return;
  if (deviceFailure) { bakeStatus(deviceFailure, true); return; }
  const density = $('#density').valueAsNumber;
  if (!Number.isInteger(density) || density < 1 || density > 128) {
    bakeStatus('Density must be a whole number from 1 to 128 texels/m.', true);
    return;
  }
  if (pending || gesture) { bakeStatus('Finish the current operation to bake. Showing Schematic.'); return; }
  if (!solid.length) { bakeStatus('No geometry to bake.'); return; }
  if (baking) { bakeStatus('Waiting for the previous bake. Showing Schematic.'); return; }
  bakeStatus('Preparing WebGPU lightmap. Showing Schematic.');
  bakeTimer = setTimeout(runBake, 150);
}

async function runBake() {
  const token = revision, snapshot = solid, density = $('#density').valueAsNumber;
  const current = () => token === revision && !pending && renderMode === 'lit' && !document.hidden && !deviceFailure;
  const pause = () => new Promise(resolve => setTimeout(resolve, 100));
  let sampler;
  baking = true;
  try {
    if (!baker) {
      const created = await createBaker(message => {
        deviceFailure = message;
        baker = null;
        invalidateBake();
        bakeStatus(`${message} Showing Schematic.`, true);
        refreshView();
        paint();
      });
      if (deviceFailure) return;
      baker = created;
    }
    if (!current()) return;
    bakeStatus('Unwrapping and starting WebGPU raymarching. Showing Schematic.');
    sampler = await baker.start(snapshot, density, view.textureLimit);
    while (current()) {
      if (gesture) { await pause(); continue; }
      const result = await sampler.next(current);
      if (!current() || !result) break;
      view.uploadLightmap(result);
      const first = !validBake();
      baked = { atlas: result.atlas, solid: snapshot };
      if (first) updateView();
      else dirty = true;
      bakeStatus(`Lit · ${result.atlas.size} × ${result.atlas.size} · ${density} texels/m · ${result.samples} sample${result.samples === 1 ? '' : 's'}${result.atlas.lights ? '' : ' · no emissive surfaces'}${result.unresolved ? ` · ${result.unresolved} rays hit the step limit (dark)` : ''}`);
      paint();
      if (!result.atlas.lights) break;
      await pause();
    }
  } catch (error) {
    if (token === revision && renderMode === 'lit') {
      bakeStatus(`${error.message} ${validBake() ? 'Last lightmap remains visible.' : 'Showing Schematic.'}`, true);
    }
  } finally {
    sampler?.dispose();
    baking = false;
    if (token !== revision && renderMode === 'lit') scheduleBake();
  }
}

function updateView(preview = [], merged) {
  const scene = merged ?? solid.concat(preview);
  const tiles = scene.length ? scene : initialCube();
  const { lo, hi } = bounds(tiles.flatMap(t => t.points));
  center = midpoint(lo, hi);
  size = Math.max(...diff(hi, lo));
  if (merged) {
    const patches = new Set(preview.map(t => t.patch));
    view.update(scene.filter(t => !patches.has(t.patch)), center, size, lo[1],
      scene.filter(t => patches.has(t.patch)));
  } else view.update(solid, center, size, lo[1], preview, validBake() && !preview.length ? baked.atlas : undefined);
  dirty = true;
}

function refreshView() {
  if (pending) updateView(pending.preview, pending.result || undefined);
  else if (gesture?.action === 'place') updateView(gesture.preview || []);
  else updateView();
}

function orient(yaw, pitch) {
  camera.yaw = yaw;
  camera.pitch = clamp(pitch, -1.56, 1.56);
  const s = Math.sin(yaw), c = Math.cos(yaw);
  const u = Math.sin(camera.pitch), v = Math.cos(camera.pitch);
  camera.forward = [-s * v, -u, -c * v];
  camera.right = [c, 0, -s];
  camera.up = [-s * u, v, -c * u];
  dirty = true;
}

function move(eye) {
  eye[1] = Math.max(0.25, eye[1]);
  camera.eye = eye;
  dirty = true;
}

function frame(yaw = 0.62, pitch = 0.52) {
  cancelAnimationFrame(animation);
  camera.pivot = center;
  orient(yaw, pitch);
  move(add(center, camera.forward, -size * 3.6 * Math.max(1, innerHeight / innerWidth)));
}

function focus(item) {
  if (gesture || (!solid.length && !pending)) return;
  cancelAnimationFrame(animation);
  const points = item?.vertex ? [item.vertex] : item?.edge ? [item.edge.a, item.edge.b]
    : (item?.tiles ?? pending?.preview ?? solid).flatMap(t => t.points);
  const { lo, hi } = bounds(points);
  const pivot = midpoint(lo, hi);
  const { forward, right, up, focal, eye } = camera;
  let distance = 6;
  for (const p of points) {
    const v = diff(p, pivot);
    const radius = Math.max(Math.abs(dot(right, v)) / innerWidth, Math.abs(dot(up, v)) / innerHeight);
    distance = Math.max(distance, radius * focal * 3.2 - dot(v, forward));
  }
  camera.pivot = pivot;
  const destination = add(pivot, forward, -distance);
  const start = performance.now();
  keys.clear();
  selected = hover = null;
  function tick(now) {
    const t = clamp((now - start) / 280, 0, 1);
    move(add(eye, diff(destination, eye), t * t * (3 - 2 * t)));
    if (t < 1) animation = requestAnimationFrame(tick);
    else {
      animation = null;
      hover = !pending && pointer && pick(pointer);
    }
    paint();
  }
  animation = requestAnimationFrame(tick);
}

function project(p) {
  const v = diff(p, camera.eye), z = dot(v, camera.forward);
  if (z < 0.1) return null;
  const k = camera.focal / z;
  return [innerWidth / 2 + dot(v, camera.right) * k, innerHeight / 2 - dot(v, camera.up) * k];
}

function ray([x, y]) {
  const horizontal = add(camera.forward, camera.right, (x - innerWidth / 2) / camera.focal);
  return add(horizontal, camera.up, (innerHeight / 2 - y) / camera.focal);
}

function visible(p) {
  const hit = raycast(faces, camera.eye, diff(p, camera.eye));
  return !hit || hit.distance >= 0.99999;
}

function closestEdge(face, point) {
  let best;
  for (const edge of face.edges) {
    const a = project(edge.a), b = project(edge.b);
    if (!a || !b) continue;
    const ab = diff(b, a), len = length(ab);
    if (len < 0.01) continue;
    const t = clamp(dot(diff(point, a), ab) / (len * len), 0, 1);
    const distance = length(diff(point, add(a, ab, t)));
    if (best && distance >= best.distance) continue;
    const za = dot(diff(edge.a, camera.eye), camera.forward);
    const zb = dot(diff(edge.b, camera.eye), camera.forward);
    const anchor = add(edge.a, diff(edge.b, edge.a), t * za / ((1 - t) * zb + t * za));
    const vertex = t < 0.5 ? edge.a : edge.b;
    const cornerDistance = length(diff(point, t < 0.5 ? a : b));
    best = { edge, anchor, distance, vertex, cornerDistance, len, perpendicular: [-ab[1] / len, ab[0] / len] };
  }
  return best;
}

function pick(point) {
  if (mode === 'light') {
    const hit = raycast(faces, camera.eye, ray(point));
    return hit && { kind: 'Paint', face: hit.face, tiles: hit.face.tiles, anchor: hit.point };
  }
  const removing = modifiers.has('control'), beveling = modifiers.has('b');
  if (!removing && !beveling && arrow && length(diff(arrow.tip, point)) < 12) return arrow.item;
  const hit = raycast(faces, camera.eye, ray(point));
  if (removing) return hit && opening(hit.face, hit.point);
  let face = hit?.face, near;
  if (face) near = closestEdge(face, point);
  else {
    // Keep silhouette handles pickable just outside the model.
    for (const f of faces) {
      if (dot(camera.eye, f.normal) <= f.offset) continue;
      const e = closestEdge(f, point);
      if (e && e.distance < (near?.distance ?? 7) && visible(e.anchor)) {
        near = e;
        face = f;
      }
    }
  }
  if (!face) return;
  if (beveling) {
    if (near && near.distance <= 40 && visible(near.anchor))
      return bevelTarget(faces, face, near.edge, near.anchor, Number($('#angle').value));
    return;
  }
  if (near) {
    const { edge, anchor, vertex, distance, cornerDistance, len } = near;
    if (cornerDistance < Math.min(13, len * 0.32) && visible(vertex))
      return { ...target(faces, face, null, vertex), anchor: vertex };
    const inset = add(anchor, edge.inside);
    const screen = project(inset);
    const radius = screen ? clamp(Math.abs(dot(diff(screen, project(anchor)), near.perpendicular)), 6, 40) : 6;
    if (distance <= radius && visible(anchor))
      return { ...target(faces, face, edge, null, anchor), anchor };
  }
  if (hit) return { ...target(faces, face), anchor: hit.point };
}

function dragVector(item) {
  const n = item.face.normal, offset = diff(item.anchor, camera.eye);
  const depth = dot(offset, camera.forward);
  const tangent = add(n, offset, -dot(n, camera.forward) / depth);
  const k = camera.focal / depth;
  const dir = [k * dot(tangent, camera.right), -k * dot(tangent, camera.up)];
  if (length(dir) < k * 0.22) return { dir: [0, -k], perspective: 0 };
  return { dir, perspective: dot(n, camera.forward) / depth };
}

function line(context, a, b) {
  context.moveTo(...a);
  context.lineTo(...b);
}

function stroke(width, color = 'white') {
  ctx.lineWidth = width + 2;
  ctx.strokeStyle = '#19233066';
  ctx.stroke();
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke();
}

function handle(p, size) {
  ctx.fillStyle = 'white';
  ctx.strokeStyle = '#283344';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.rect(p[0] - size / 2, p[1] - size / 2, size, size);
  ctx.fill();
  ctx.stroke();
}

function traceTile(tile, screen) {
  const points = tile.points.map(screen);
  if (points.includes(null)) return;
  ctx.moveTo(...points[0]);
  for (const p of points.slice(1)) ctx.lineTo(...p);
  ctx.closePath();
}

function bevelGuide(item, delta) {
  const { edge, fill, span, normal, patch } = item;
  const color = fill ? '#28eba1' : '#ff5266';
  const preview = gesture ? solid : bevel(solid, item, Math.min(1, span / 2));
  const tiles = preview.filter(t => t.patch === patch && dot(t.normal, normal) > 1 - EPS);
  ctx.beginPath();
  for (const tile of tiles) traceTile(tile, project);
  ctx.fillStyle = `${color}55`;
  ctx.fill();
  ctx.beginPath();
  for (const e of outline(item, tiles)) {
    const a = project(e.a), b = project(e.b);
    if (a && b) line(ctx, a, b);
  }
  stroke(2, color);
  // The overlay has no depth buffer. Mask only the portions of other surfaces
  // in front of the cut, so disconnected objects don't look selected.
  if (tiles.length) {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = 'black';
    ctx.beginPath();
    for (const tile of preview) {
      if (dot(camera.eye, tile.normal) <= tile.offset) continue;
      const [front] = split(tile, tiles[0]);
      if (front) traceTile(front, project);
    }
    ctx.fill();
    ctx.restore();
  }
  if (!delta && project(edge.a) && project(edge.b)) {
    ctx.beginPath();
    line(ctx, project(edge.a), project(edge.b));
    stroke(3);
  }
}

function highlight(item, delta) {
  const { face, tiles, anchor, edge, vertex } = item;
  if (item.kind === 'Bevel') return bevelGuide(item, delta);
  const removing = item.kind === 'Remove';
  const painting = item.kind === 'Paint';
  const n = face.normal;
  const shifted = p => add(p, n, delta);
  const screen = p => project(shifted(p));
  const start = screen(anchor);
  if (!start || (!gesture && !visible(anchor))) return;
  const boundary = tiles === face.tiles ? face.edges : outline(face, tiles);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.fillStyle = removing ? '#ff354b70' : painting ? (eraseLight || modifiers.has('control') ? '#ff354b50' : `${$('#light-color').value}55`) : '#ffffff25';
  ctx.beginPath();
  for (const tile of tiles) traceTile(tile, screen);
  ctx.fill();
  ctx.beginPath();
  for (const e of boundary) {
    const a = screen(e.a), b = screen(e.b);
    if (a && b) line(ctx, a, b);
  }
  stroke(2, removing || (painting && (eraseLight || modifiers.has('control'))) ? '#ff4356' : 'white');
  if (removing || painting) return;
  if (edge && screen(edge.a) && screen(edge.b)) {
    ctx.beginPath();
    line(ctx, screen(edge.a), screen(edge.b));
    stroke(4);
    handle(screen(edge.a), 8);
    handle(screen(edge.b), 8);
  } else if (vertex) handle(start, 11);
  else {
    const corners = new Map();
    for (const e of boundary) for (const p of [e.a, e.b]) corners.set(p.join(), p);
    for (const p of corners.values()) if (screen(p) && visible(shifted(p))) handle(screen(p), 8);
  }
  const dir = unit(dragVector(item).dir), perp = [-dir[1], dir[0]];
  const tip = add(start, dir, 48), base = add(tip, dir, -12);
  ctx.beginPath();
  line(ctx, add(start, dir, 4), base);
  stroke(3);
  ctx.beginPath();
  ctx.moveTo(...tip);
  ctx.lineTo(...add(base, perp, 6));
  ctx.lineTo(...add(base, perp, -6));
  ctx.closePath();
  ctx.strokeStyle = '#19233088';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = 'white';
  ctx.fill();
  if (!vertex) handle(start, 8);
  arrow = { tip, item };
}

function drawCompass() {
  const w = compass.clientWidth, r = w / 2;
  dial.clearRect(0, 0, w, w);
  markers = [];
  for (const axis of axes) for (const sign of [-1, 1]) {
    markers.push({
      axis, sign, depth: -camera.forward[axis] * sign,
      point: [r + camera.right[axis] * sign * r * 0.74, r - camera.up[axis] * sign * r * 0.74]
    });
  }
  markers.sort((a, b) => a.depth - b.depth);
  for (const { point, axis, sign } of markers) {
    const color = ['#e25751', '#30a275', '#4281e1'][axis];
    dial.beginPath();
    line(dial, [r, r], point);
    dial.lineWidth = 2;
    dial.strokeStyle = sign > 0 ? color : '#bfc6cf';
    dial.stroke();
  }
  for (const { point, axis, sign } of markers) {
    dial.beginPath();
    dial.arc(...point, sign > 0 ? 10 : 4, 0, Math.PI * 2);
    dial.fillStyle = sign > 0 ? ['#e25751', '#30a275', '#4281e1'][axis] : '#bfc6cf';
    dial.fill();
    if (sign > 0) {
      dial.fillStyle = 'white';
      dial.textAlign = 'center';
      dial.font = 'bold 11px sans-serif';
      dial.fillText('XYZ'[axis], point[0], point[1] + 4);
    }
  }
}

// Size the handles in screen pixels so they remain usable at any zoom.
function drawGizmo() {
  gizmo = null;
  if (!pending) return;
  const pivot = add(pending.pivot, pending.delta);
  const p = project(pivot), depth = dot(diff(pivot, camera.eye), camera.forward);
  if (!p || depth <= 0.1) return;
  const scale = 95 * depth / camera.focal, ring = [], handles = [];
  for (let i = 0; i <= 64; i++) {
    const angle = i * Math.PI / 32;
    ring.push(project(add(pivot, [Math.cos(angle) * scale * 0.62, 0, Math.sin(angle) * scale * 0.62])));
  }
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 1; i < ring.length; i++) if (ring[i - 1] && ring[i]) line(ctx, ring[i - 1], ring[i]);
  stroke(3, '#d89a19');
  for (const axis of axes) {
    const endpoint = project(add(pivot, basis(axis), scale));
    if (!endpoint) continue;
    let d = diff(endpoint, p), len = length(d);
    let vector = dragVector({ face: { normal: basis(axis) }, anchor: pivot });
    if (len < 12) {
      d = axis === 1 ? [0, -72] : [72, 0];
      len = length(d);
      vector = { dir: unit(d).map(x => x * camera.focal / depth), perspective: 0 };
    }
    const color = ['#e25751', '#30a275', '#4281e1'][axis], dir = unit(d);
    const end = add(p, dir, len), side = [-dir[1], dir[0]], base = add(end, dir, -11);
    ctx.beginPath();
    line(ctx, add(p, dir, 7), base);
    stroke(3, color);
    ctx.beginPath();
    ctx.moveTo(...end);
    ctx.lineTo(...add(base, side, 5));
    ctx.lineTo(...add(base, side, -5));
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.fillStyle = '#253040';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText('XYZ'[axis], ...add(end, dir, 7));
    handles.push({ axis, start: p, end, vector });
  }
  ctx.beginPath();
  ctx.arc(...p, 5, 0, 2 * Math.PI);
  ctx.fillStyle = 'white';
  ctx.fill();
  ctx.strokeStyle = '#253040';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  gizmo = { handles, ring };
}

function segmentHit(point, a, b) {
  const v = diff(b, a), len = length(v);
  if (len < 1) return;
  const t = clamp(dot(diff(point, a), v) / (len * len), 0, 1);
  return { distance: length(diff(point, add(a, v, t))), t, dir: unit(v) };
}

function hitGizmo(point) {
  if (!gizmo) return;
  let best;
  for (const handle of gizmo.handles) {
    const hit = segmentHit(point, handle.start, handle.end);
    if (hit && hit.t > 0.15 && hit.distance < 10 && hit.distance < (best?.distance ?? Infinity))
      best = { ...handle, ...hit, kind: 'move' };
  }
  if (best) return best;
  for (let i = 1; i < gizmo.ring.length; i++) {
    const a = gizmo.ring[i - 1], b = gizmo.ring[i];
    if (!a || !b) continue;
    const hit = segmentHit(point, a, b);
    if (hit && hit.distance < 9 && hit.distance < (best?.distance ?? Infinity))
      best = { ...hit, kind: 'rotate' };
  }
  return best;
}

function updatePending() {
  pending.preview = transformTemplate(pending.tiles, pending.pivot, pending.delta, pending.angle);
  try {
    pending.result = union(solid, pending.preview);
    $('#placement-error').hidden = true;
    updateView(pending.preview, pending.result);
  } catch (error) {
    pending.result = null;
    $('#placement-error').textContent = `Cannot combine template: ${error.message}`;
    $('#placement-error').hidden = false;
    updateView(pending.preview);
  }
  $('#placement-angle').textContent = `${pending.angle}°`;
  paint();
}

function cancelPending() {
  if (!pending) return;
  pending = null;
  $('#placement-error').hidden = true;
  updateView();
  scheduleBake();
  paint();
}

function paint() {
  if (dirty) {
    view.draw(camera, !!validBake());
    drawCompass();
    dirty = false;
  }
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  arrow = null;
  const item = gesture ? gesture.item : hover ?? selected;
  if (item) highlight(item, gesture?.delta ?? 0);
  drawGizmo();
  const tip = $('#tip');
  canvas.style.cursor = gesture?.dragging ? 'none'
    : hover?.kind === 'Remove' || hover?.kind === 'Paint' ? 'crosshair' : hover ? 'grab' : 'default';
  if (gesture?.action === 'place') {
    canvas.style.cursor = gesture.preview ? 'grabbing' : 'no-drop';
    tip.hidden = false;
    tip.textContent = gesture.preview ? 'Release to position  ·  Esc to cancel' : 'Drag onto the grid or a face';
  } else if (pending) {
    canvas.style.cursor = gesture?.dragging ? 'none' : pointer && hitGizmo(pointer) ? 'grab' : 'default';
    tip.hidden = true;
  } else if (!gesture) {
    tip.textContent = hover?.kind === 'Paint' ? (eraseLight || modifiers.has('control') ? 'Click to remove emission' : 'Click to paint this tile')
      : hover?.kind === 'Remove' ? 'Ctrl + click to cut this cell'
      : hover?.kind === 'Bevel' ? `Drag to bevel ${hover.angle}°  ·  ${hover.fill ? 'Fill' : 'Cut'} within one 1 m cell`
      : modifiers.has('b') ? 'Hover a corner edge to bevel'
      : hover?.kind === 'Edge' && bevelTarget(faces, hover.face, hover.edge, hover.anchor, Number($('#angle').value))
        ? 'B + drag to bevel' : '';
    tip.hidden = !tip.textContent;
  } else tip.hidden = true;
  $('#placement').hidden = !pending;
  $('#edit-mode').disabled = $('#light-mode').disabled = !!pending || !!gesture;
  $('#light-color').disabled = $('#erase-light').disabled = !!pending || !!gesture;
  $('#apply-placement').disabled = !!gesture || !pending?.result;
  $('#cancel-placement').disabled = !!gesture;
  $('#new').disabled = !!pending || !!gesture;
  $('#download').disabled = !!pending || !!gesture;
  $('#undo').disabled = !!pending || !past.length;
  $('#redo').disabled = !!pending || !future.length;
  $('#save-template button').disabled = !!pending || !solid.length;
  for (const row of document.querySelectorAll('.template')) row.setAttribute('aria-disabled', !!pending);
}

function resize() {
  const ratio = Math.min(devicePixelRatio, 2);
  for (const c of [canvas, $('#scene'), compass]) {
    c.width = Math.round(c.clientWidth * ratio);
    c.height = Math.round(c.clientHeight * ratio);
  }
  for (const c of [ctx, dial]) c.scale(ratio, ratio);
  Object.assign(camera, { width: innerWidth, height: innerHeight, focal: innerHeight * 1.25 });
  if (gesture && !output.hidden) measure(gesture.pos, output.textContent);
  dirty = true;
  paint();
}

function measure(pos, text) {
  output.textContent = text;
  output.hidden = false;
  output.style.left = `${clamp(pos[0] + 20, 8, innerWidth - output.offsetWidth - 8)}px`;
  output.style.top = `${clamp(pos[1] - 42, 8, innerHeight - output.offsetHeight - 8)}px`;
}

function drag(pos) {
  const { item, base, start, vector } = gesture;
  if (item.kind === 'Bevel') {
    const step = item.span <= 2 ? 0.1 : 1;
    const cells = length(diff(pos, start)) * dot(diff(item.anchor, camera.eye), camera.forward) / camera.focal;
    const snapped = Math.round(cells / step) * step;
    const width = item.fill ? Math.min(snapped, item.span) : snapped;
    if (width !== gesture.requested) {
      gesture.requested = width;
      gesture.delta = width;
      model(bevel(base, item, width));
    }
    const through = width && !item.fill && !solid.some(t => t.patch === item.patch);
    const depth = through ? 'Cell cut through' : `${item.fill ? '+' : '-'}${(width / 10).toFixed(2)} m`;
    measure(pos, `Bevel ${item.angle}° · ${depth}`);
    return;
  }
  const step = Number($('#snap').value);
  const linear = dot(diff(pos, start), vector.dir) / dot(vector.dir, vector.dir);
  // Beyond one viewport diagonal, continue at the projection's last rate
  // instead of asymptotically stopping at the camera plane.
  const visible = Math.min(linear, Math.hypot(innerWidth, innerHeight) / length(vector.dir));
  const scale = 1 / Math.max(0.1, 1 - visible * vector.perspective);
  const distance = visible * scale + (linear - visible) * scale * scale;
  let delta = Math.round(distance / step) * step;
  const direction = item.face.normal;
  const bottom = Math.min(...item.tiles.flatMap(tile => tile.points.map(p => p[1])));
  if (direction[1] && bottom + direction[1] * delta < 0) delta = -bottom / direction[1];
  if (delta !== gesture.requested) {
    gesture.requested = delta;
    let next = extrude(base, item, delta);
    if (!next.length) {
      // Keep the last cell of the model editable.
      const far = Math.min(...base.flatMap(tile => tile.points.map(p => dot(p, direction))));
      delta = Math.min(0, 1 - (item.face.offset - far));
      next = extrude(base, item, delta);
    }
    gesture.delta = delta;
    if (delta || solid !== base) model(next);
  }
  const d = gesture.delta;
  measure(pos, `${item.extend ? 'Extend' : item.kind}  ${d > 0 ? '+' : ''}${(d / 10).toFixed(1)} m`);
}

function startPlacement(e, tiles) {
  if (gesture || pending) return;
  e.preventDefault();
  document.activeElement.blur();
  cancelAnimationFrame(animation);
  keys.clear();
  clickStart = firstClick = pointer = hover = selected = null;
  canvas.setPointerCapture(e.pointerId);
  e.currentTarget.classList.add('active');
  gesture = { id: e.pointerId, action: 'place', tiles, row: e.currentTarget, pos: pointAt(e) };
  invalidateBake();
  updateView();
  scheduleBake();
  paint();
}

function place(pos) {
  gesture.pos = pos;
  // Raycast only the committed scene, never the moving preview itself.
  const offset = document.elementFromPoint(...pos) === canvas
    ? templateOffset(gesture.tiles, faces, camera.eye, ray(pos), Number($('#snap').value)) : undefined;
  if (offset ? gesture.offset && length(diff(offset, gesture.offset)) < EPS : !gesture.offset) return;
  gesture.offset = offset;
  gesture.preview = offset && translate(gesture.tiles, offset);
  updateView(gesture.preview);
  paint();
}

function down(e) {
  if (gesture || e.button > 2) return;
  e.preventDefault();
  document.activeElement.blur();
  cancelAnimationFrame(animation);
  const start = pointAt(e);
  pointer = start;
  const controlClick = e.button === 2 && modifiers.has('control');
  syncModifiers(e);
  if (pending && e.button === 0 && !e.altKey && !e.ctrlKey && !e.metaKey) {
    const handle = hitGizmo(start);
    if (handle) {
      canvas.setPointerCapture(e.pointerId);
      keys.clear();
      gesture = { id: e.pointerId, mouse: e.pointerType === 'mouse', button: e.button,
        start, pos: start, action: 'transform', handle,
        initialDelta: [...pending.delta], initialAngle: pending.angle };
      paint();
    }
    return;
  }
  if (pending && (e.ctrlKey || e.metaKey)) return;
  if (!pending && mode === 'light' && !e.altKey && !e.metaKey &&
      (e.button === 0 || (e.button === 2 && e.ctrlKey))) {
    const item = pick(start);
    clickStart = firstClick = null;
    if (item) {
      canvas.setPointerCapture(e.pointerId);
      gesture = { id: e.pointerId, mouse: e.pointerType === 'mouse', button: e.button,
        start, pos: start, action: 'paint', item, color: eraseLight || e.ctrlKey ? undefined : $('#light-color').value };
      hover = null;
      paint();
    }
    return;
  }
  clickStart = e.button === 0 && !e.altKey && !e.metaKey && !modifiers.size ? start : null;
  // macOS can report a Control-click as the secondary button.
  if (controlClick) setModifier('control', true);
  if (modifiers.has('control') && e.button !== 1) {
    const cut = pick(start);
    if (cut) {
      const next = punch(solid, cut);
      if (next.length) {
        remember(solid);
        replace(next);
      }
    }
    return;
  }
  let action = e.button === 2 ? (camera.orbit ? 'orbit' : 'look') :
    e.button === 1 ? 'pan' : e.altKey ? 'orbit' : 'edit';
  const item = action === 'edit' ? pick(start) : null;
  if (!item && action === 'edit' && camera.orbit) action = 'orbit';
  if (!item && action === 'edit') {
    selected = hover = null;
    paint();
    return;
  }
  canvas.setPointerCapture(e.pointerId);
  const { yaw, pitch, eye, pivot } = camera;
  gesture = { id: e.pointerId, mouse: e.pointerType === 'mouse', button: e.button, start, pos: start,
    item, action, yaw, pitch, eye, pivot, base: solid,
    vector: item && dragVector(item), delta: 0, requested: 0 };
  hover = null;
  if (action !== 'look') keys.clear();
  paint();
}

function captureFallback(g, reason) {
  if (gesture !== g || g.lock !== 'pending') return;
  console.warn('Pointer lock unavailable; continuing with captured edge movement.', reason);
  g.lock = 'fallback';
  let last = performance.now();
  function tick(now) {
    if (gesture !== g || g.lock !== 'fallback') return;
    const speed = 0.5 * clamp(now - last, 0, 50);
    last = now;
    const edge = (x, limit) => x <= 1 ? -speed : x >= limit - 2 ? speed : 0;
    const dx = edge(pointer[0], innerWidth), dy = edge(pointer[1], innerHeight);
    if (dx || dy) advance(dx, dy);
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

function lockMouse(g) {
  g.lock = 'pending';
  if (!canvas.requestPointerLock) return captureFallback(g, 'Unsupported browser');
  try {
    // Older browsers signal failure only via pointerlockerror.
    canvas.requestPointerLock()?.catch(error => captureFallback(g, error));
  } catch (error) {
    captureFallback(g, error);
  }
}

function lockChanged() {
  if (document.pointerLockElement === canvas) {
    // A quick release can precede the asynchronous grant.
    if (gesture?.lock === 'pending') gesture.lock = 'active';
    else if (gesture?.lock !== 'active') document.exitPointerLock();
  } else if (gesture?.lock === 'active') finish(true);
}

function motion(e) {
  if (gesture && e.pointerId !== gesture.id) return;
  if (gesture?.action === 'place') return place(pointAt(e));
  if (gesture?.action === 'paint') {
    gesture.pos = pointAt(e);
    if (length(diff(gesture.pos, gesture.start)) > 4) gesture.dragging = true;
    return;
  }
  if (document.pointerLockElement === canvas) {
    if (gesture?.dragging) {
      gesture.lockedPointerEvents = true;
      advance(e.movementX, e.movementY);
    }
    return;
  }
  if (gesture?.lock === 'active') return;
  const pos = pointAt(e);
  if (clickStart && length(diff(pos, clickStart)) > 4) clickStart = null;
  if (!gesture) {
    pointer = pos;
    syncModifiers(e);
    hover = !pending && pick(pointer);
    paint();
    return;
  }
  if (!gesture.dragging) {
    if (gesture.mouse && length(diff(pos, gesture.start)) <= 4 &&
        pos[0] > 1 && pos[0] < innerWidth - 2 && pos[1] > 1 && pos[1] < innerHeight - 2) return;
    gesture.dragging = true;
    clickStart = null;
    if (gesture.mouse) lockMouse(gesture);
  }
  const delta = diff(pos, pointer);
  pointer = pos;
  advance(...delta);
}

function advance(x, y) {
  const { start, action, yaw, pitch, eye, pivot } = gesture;
  gesture.pos = add(gesture.pos, [x, y]);
  const [dx, dy] = diff(gesture.pos, start);
  if (action === 'edit') drag(gesture.pos);
  else if (action === 'transform') {
    const { handle, initialDelta, initialAngle } = gesture;
    if (handle.kind === 'rotate') {
      const degrees = Math.round(-dot([dx, dy], handle.dir) / 18) * 15;
      const angle = initialAngle + degrees;
      if (angle !== pending.angle) {
        pending.angle = angle;
        updatePending();
      }
      measure(gesture.pos, `Rotate ${pending.angle}°`);
    } else {
      const { dir } = handle.vector;
      const step = Number($('#snap').value);
      let distance = Math.round(dot([dx, dy], dir) / dot(dir, dir) / step) * step;
      if (handle.axis === 1) distance = Math.max(distance, -pending.pivot[1] - initialDelta[1]);
      const delta = add(initialDelta, basis(handle.axis), distance);
      if (length(diff(delta, pending.delta)) > EPS) {
        pending.delta = delta;
        updatePending();
      }
      measure(gesture.pos, `${'XYZ'[handle.axis]}  ${distance >= 0 ? '+' : ''}${(distance / 10).toFixed(1)} m`);
    }
  }
  else if (action === 'pan') {
    const k = length(diff(eye, pivot)) / camera.focal;
    move(add(add(eye, camera.right, -dx * k), camera.up, dy * k));
    camera.pivot = add(pivot, diff(camera.eye, eye));
  } else if (action === 'orbit') {
    const distance = length(diff(eye, pivot));
    const minPitch = Math.asin(clamp((0.25 - pivot[1]) / distance, -1, 1));
    orient(yaw - dx * 0.006, Math.max(pitch + dy * 0.006, minPitch));
    move(add(pivot, camera.forward, -distance));
  } else orient(yaw - dx * 0.004, pitch + dy * 0.004);
  paint();
}

function remember(base) {
  past.push(base);
  future.length = 0;
}

function finish(cancel = false) {
  if (!gesture) return;
  const { id, item, base, delta, row, preview, action, initialDelta, initialAngle, color, dragging, pos, start, compassAxis, fromCompass } = gesture;
  if (cancel || delta) clickStart = null;
  gesture = null;
  if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
  if (compass.hasPointerCapture(id)) compass.releasePointerCapture(id);
  if (document.pointerLockElement === canvas) document.exitPointerLock();
  output.hidden = true;
  if (row) {
    row.classList.remove('active');
    if (preview && !cancel) {
      const { lo, hi } = bounds(preview.flatMap(t => t.points));
      pending = { tiles: preview, pivot: [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2],
        delta: [0, 0, 0], angle: 0 };
      if (!$('#library').hidden) $('#templates').click();
      updatePending();
      return;
    }
    if (preview) updateView();
  }
  if (action === 'transform' && cancel && pending) {
    pending.delta = initialDelta;
    pending.angle = initialAngle;
    updatePending();
  }
  if (action === 'paint') {
    if (!cancel && !dragging && length(diff(pos, start)) <= 4 && document.elementFromPoint(...pos) === canvas) {
      const next = paintSurface(solid, item.face, color);
      if (next !== solid) {
        remember(solid);
        replace(next);
      }
    }
    hover = pointer && pick(pointer);
    paint();
    scheduleBake();
    return;
  }
  if (item) {
    if (cancel && delta) model(base);
    if (!cancel && delta) remember(base);
    selected = cancel || delta || item.kind === 'Bevel' ? null : item;
  }
  hover = arrow = null;
  if (fromCompass && !dragging && !cancel && compassAxis) {
    const { axis, sign } = compassAxis;
    frame(axis === 0 ? sign * Math.PI / 2 : axis === 2 && sign < 0 ? Math.PI : 0,
      axis === 1 ? sign * Math.PI / 2 : 0);
  }
  paint();
  scheduleBake();
}

function replace(next) {
  hover = selected = null;
  model(next);
  paint();
}

function history(from, to) {
  if (pending) return;
  finish(true);
  if (from.length) {
    to.push(solid);
    replace(from.pop());
  }
}

function setModifier(name, active) {
  if (modifiers.has(name) === active) return;
  if (active) modifiers.add(name);
  else modifiers.delete(name);
  if (gesture || name === 'shift') return;
  selected = arrow = null;
  hover = !pending && pointer && pick(pointer);
  paint();
}

function syncModifiers(e) {
  setModifier('shift', e.shiftKey);
  setModifier('control', e.ctrlKey);
}

let last;
function fly(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const key = k => Number(keys.has(k));
  const forward = Number(keys.has('KeyW') || keys.has('ArrowUp')) - Number(keys.has('KeyS') || keys.has('ArrowDown'));
  const sideways = Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft'));
  const v = add(camera.forward.map(x => x * forward), camera.right, sideways);
  v[1] += key('KeyE') - key('KeyQ');
  if (length(v)) {
    move(add(camera.eye, unit(v), dt * (modifiers.has('shift') ? 65 : 18)));
    hover = arrow = null;
    paint();
  }
  if (keys.size) requestAnimationFrame(fly);
  else last = undefined;
}

function keydown(e) {
  if (gesture?.action === 'place') {
    if (e.key === 'Escape') finish(true);
    return;
  }
  if (pending && e.key === 'Escape' && !help.open) {
    e.preventDefault();
    finish(true);
    cancelPending();
    return;
  }
  if (e.key === 'Escape' && !gesture && !help.open && !$('#library').hidden) {
    $('#templates').click();
    $('#templates').focus();
    return;
  }
  if (e.target.closest('input, select, textarea, [contenteditable]:not([contenteditable="false"])')) return;
  if (e.key === '?' && !gesture && !e.repeat) {
    e.preventDefault();
    if (help.open) help.close();
    else $('#help').click();
    return;
  }
  if (help.open) return;
  const k = e.key.toLowerCase();
  if (k === 'control' || k === 'shift') setModifier(k, true);
  if (e.ctrlKey || e.metaKey) {
    if (k === 'z' || k === 'y') {
      e.preventDefault();
      if (pending) return;
      if (e.shiftKey || k === 'y') history(future, past);
      else history(past, future);
    }
    return;
  }
  if (k === 'escape') {
    cancelAnimationFrame(animation);
    finish(true);
    selected = hover = null;
    paint();
  }
  if (gesture && gesture.action !== 'look') return;
  if (k === 'b' && !pending && mode === 'edit') setModifier('b', true);
  else if (!camera.orbit && !e.altKey &&
      ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyE', 'KeyQ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
    e.preventDefault();
    cancelAnimationFrame(animation);
    keys.add(e.code);
    if (last === undefined) {
      last = performance.now();
      requestAnimationFrame(fly);
    }
  } else if (k === 'f' && !e.repeat) focus(pending ? null : hover ?? (pointer && pick(pointer)));
}

function marker(e) {
  const p = [e.offsetX, e.offsetY];
  return markers.findLast(m => !(m.axis === 1 && m.sign < 0) && length(diff(m.point, p)) < 12);
}

function events() {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      invalidateBake();
    } else {
      refreshView();
      scheduleBake();
      paint();
    }
  });
  templatePanel(() => solid, startPlacement);
  $('#templates').addEventListener('click', paint);
  canvas.oncontextmenu = e => e.preventDefault();
  canvas.onclick = e => {
    if (e.detail === 1) firstClick = clickStart;
  };
  canvas.ondblclick = e => {
    if (pending || mode !== 'edit' || !firstClick || !clickStart || gesture || e.button !== 0 ||
        e.altKey || e.ctrlKey || e.shiftKey || e.metaKey || modifiers.size) return;
    const cube = cubeAtRay(faces, camera.eye, ray(pointAt(e)), Number($('#snap').value));
    if (!cube) return;
    const next = boolean(solid, cube, true);
    remember(solid);
    replace(next);
  };
  canvas.onpointerdown = down;
  canvas.onpointermove = motion;
  document.onpointerlockchange = lockChanged;
  document.onpointerlockerror = e => {
    if (gesture) captureFallback(gesture, e);
  };
  // Some browsers deliver only mouse events while locked, others deliver both.
  canvas.onmousemove = e => {
    if (document.pointerLockElement === canvas && gesture?.dragging && !gesture.lockedPointerEvents)
      advance(e.movementX, e.movementY);
  };
  window.onpointerup = window.onmouseup = e => {
    if (!gesture) return;
    if (e.type === 'pointerup' ? gesture.id !== e.pointerId : !gesture.mouse || gesture.button !== e.button) return;
    if (gesture.action === 'place') place(pointAt(e));
    if (gesture.action === 'paint') gesture.pos = pointAt(e);
    syncModifiers(e);
    finish();
  };
  canvas.onpointercancel = e => { if (gesture?.id === e.pointerId) finish(true); };
  canvas.onlostpointercapture = e => {
    // Acquiring pointer lock implicitly releases pointer capture.
    if (gesture?.id === e.pointerId && gesture.lock !== 'pending' && gesture.lock !== 'active') finish(true);
  };
  canvas.onpointerleave = () => {
    if (!gesture) { pointer = hover = null; paint(); }
  };
  canvas.onwheel = e => {
    e.preventDefault();
    if (gesture) return;
    cancelAnimationFrame(animation);
    const amount = clamp(e.deltaY * 0.0015, -0.3, 0.3);
    if (camera.orbit) {
      const distance = Math.max(0.5, length(diff(camera.pivot, camera.eye)) * (1 + amount));
      move(add(camera.pivot, camera.forward, -distance));
    } else {
      const dir = ray(pointAt(e));
      const distance = raycast(faces, camera.eye, dir)?.distance ?? length(diff(center, camera.eye));
      move(add(camera.eye, dir, -Math.max(1, distance) * amount));
    }
    arrow = null;
    hover = !pending && pick(pointAt(e));
    paint();
  };
  window.onresize = () => {
    resize();
    if (gesture?.action === 'place') place(gesture.pos);
  };
  window.onkeydown = keydown;
  document.addEventListener('focusin', e => {
    if (e.target.closest('input, select, textarea, [contenteditable]:not([contenteditable="false"])')) keys.clear();
  });
  window.onkeyup = e => {
    keys.delete(e.code);
    setModifier(e.key.toLowerCase(), false);
  };
  window.onblur = () => {
    keys.clear();
    finish(true);
    for (const k of modifiers) setModifier(k, false);
  };
  compass.onpointerdown = e => {
    if (gesture || e.button !== 0) return;
    e.preventDefault();
    document.activeElement.blur();
    cancelAnimationFrame(animation);
    keys.clear();
    clickStart = firstClick = hover = selected = null;
    pointer = pointAt(e);
    compass.setPointerCapture(e.pointerId);
    const { yaw, pitch, eye, pivot } = camera;
    gesture = { id: e.pointerId, mouse: e.pointerType === 'mouse', button: e.button,
      start: pointer, pos: pointer, yaw, pitch, eye, pivot,
      action: camera.orbit ? 'orbit' : 'look', fromCompass: true, compassAxis: marker(e) };
    compass.style.cursor = 'grabbing';
    paint();
  };
  compass.onpointermove = e => {
    if (gesture?.fromCompass) motion(e);
    else compass.style.cursor = marker(e) ? 'pointer' : 'grab';
  };
  compass.onpointercancel = canvas.onpointercancel;
  compass.onlostpointercapture = canvas.onlostpointercapture;
  compass.onpointerup = () => { compass.style.cursor = 'grab'; };
  $('#snap').onchange = $('#angle').onchange = e => e.target.blur();
  $('#undo').onclick = () => history(past, future);
  $('#redo').onclick = () => history(future, past);
  $('#frame').onclick = () => focus();
  $('#camera').onclick = () => {
    keys.clear();
    camera.orbit = !camera.orbit;
    if (camera.orbit) {
      const distance = dot(diff(camera.pivot, camera.eye), camera.forward);
      camera.pivot = add(camera.eye, camera.forward, distance > 0.25 ? distance : size * 2);
    }
    $('#camera').setAttribute('aria-pressed', camera.orbit);
    $('#camera').title = camera.orbit ? 'Switch to first person' : 'Switch to orbit';
    $('#camera span').textContent = camera.orbit ? 'Orbit' : 'FPS';
    $('#look').textContent = camera.orbit ? 'Orbit' : 'Look';
  };
  $('#help').onclick = () => { keys.clear(); help.showModal(); };
  $('#download').onclick = () => {
    if (pending || gesture) return;
    let url;
    const link = document.createElement('a');
    try {
      const construction = { format: 'BoxEdit', version: 1, metersPerUnit: 0.1, polygons: pack(solid) };
      const blob = new Blob([JSON.stringify(construction, null, 2) + '\n'], { type: 'application/json' });
      url = URL.createObjectURL(blob);
      link.href = url;
      link.download = `boxedit-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
      document.body.append(link);
      link.click();
      $('#error').hidden = true;
    } catch (error) {
      $('#error').textContent = `Could not download construction: ${error.message}`;
      $('#error').hidden = false;
    } finally {
      link.remove();
      if (url) setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };
  function setMode(next) {
    if (gesture || pending) return;
    mode = next;
    selected = arrow = null;
    modifiers.delete('b');
    $('#edit-mode').setAttribute('aria-pressed', mode === 'edit');
    $('#light-mode').setAttribute('aria-pressed', mode === 'light');
    $('#light-controls').hidden = mode !== 'light';
    $('#edit-hint').textContent = mode === 'light' ? 'Click to paint' : 'Drag to edit';
    hover = pointer && pick(pointer);
    paint();
  }
  $('#edit-mode').onclick = () => setMode('edit');
  $('#light-mode').onclick = () => setMode('light');
  $('#erase-light').onclick = () => {
    eraseLight = !eraseLight;
    $('#erase-light').setAttribute('aria-pressed', eraseLight);
    paint();
  };
  $('#light-color').oninput = () => {
    eraseLight = false;
    $('#erase-light').setAttribute('aria-pressed', false);
    paint();
  };
  $('#lit').onclick = e => {
    renderMode = renderMode === 'lit' ? 'schematic' : 'lit';
    e.currentTarget.setAttribute('aria-pressed', renderMode === 'lit');
    e.currentTarget.blur();
    $('#bake-status').hidden = renderMode !== 'lit';
    $('#render-controls').hidden = renderMode !== 'lit';
    deviceFailure = null;
    invalidateBake();
    refreshView();
    scheduleBake();
    paint();
  };
  $('#density').oninput = () => {
    deviceFailure = null;
    invalidateBake();
    refreshView();
    scheduleBake();
    paint();
  };
  $('#cancel-placement').onclick = cancelPending;
  $('#apply-placement').onclick = () => {
    if (!pending?.result || gesture) return;
    const next = pending.result;
    pending = null;
    $('#placement-error').hidden = true;
    remember(solid);
    replace(next);
  };
  $('#new').onclick = () => {
    if (gesture || pending) return;
    cancelAnimationFrame(animation);
    keys.clear();
    if (solid.length) {
      remember(solid);
      replace([]);
    }
    frame();
    paint();
  };
}

try {
  view = await renderer($('#scene'));
  model(initialCube());
  frame();
  const top = faces.find(f => f.axis === 1 && f.sign === 1);
  selected = { ...target(faces, top), anchor: [5, 10, 5] };
  resize();
  events();
} catch (error) {
  $('#error').textContent = `BoxEdit could not start: ${error.message}`;
  $('#error').hidden = false;
  throw error;
}
