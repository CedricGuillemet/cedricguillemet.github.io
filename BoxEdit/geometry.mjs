import { EPS, axes, add, diff, dot, length, unit, cross, basis, negate, midpoint, bounds,
  box, boolean, prism, split, halfBrush, internalFaces, partition, reverse } from './solid.mjs';

const cubeSize = 10;
export const initialCube = () => box([0, 0, 0], [cubeSize, cubeSize, cubeSize]);
const parallel = (a, b) => length(cross(a, b)) < EPS;
const axisOf = v => axes.find(i => Math.abs(v[i]) > 1 - EPS);
const onLine = (a, dir, p) => length(cross(diff(p, a), dir)) < EPS;

// Group collinear polygon sides as signed intervals so partial seams and
// T-junctions cancel, including on an inclined plane.
function intervals(tiles) {
  const lines = [];
  for (const tile of tiles) {
    tile.points.forEach((a, i, points) => {
      const b = points[(i + 1) % points.length];
      const dir = unit(diff(b, a));
      let line = lines.find(l => parallel(l.dir, dir) && onLine(l.a, l.dir, a));
      if (!line) {
        line = { a, dir: dir.find(x => Math.abs(x) > EPS) > 0 ? dir : negate(dir), spans: [] };
        lines.push(line);
      }
      const start = dot(diff(a, line.a), line.dir), end = dot(diff(b, line.a), line.dir);
      line.spans.push({ tile, lo: Math.min(start, end), hi: Math.max(start, end), sign: Math.sign(end - start) });
    });
  }
  return lines;
}

export function outline(face, tiles) {
  const edges = [];
  for (const { a, dir, spans } of intervals(tiles)) {
    const events = spans.flatMap(({ lo, hi, sign }) => [[lo, sign], [hi, -sign]]);
    events.sort(([x], [y]) => x - y);
    let sign = 0, start;
    for (let i = 0; i < events.length; i++) {
      let [t, delta] = events[i];
      while (i + 1 < events.length && events[i + 1][0] - t < EPS) delta += events[++i][1];
      if (!delta) continue;
      if (sign) {
        const inside = cross(face.normal, sign > 0 ? dir : negate(dir));
        const across = axisOf(inside);
        edges.push({ a: add(a, dir, start), b: add(a, dir, t), dir, inside, length: t - start,
          along: axisOf(dir), across, sign: -Math.sign(inside[across] ?? 0) });
      }
      sign += delta;
      start = t;
    }
  }
  return edges;
}

function connectedPatches(tiles) {
  const adjacent = new Map(tiles.map(t => [t, new Set()]));
  for (const { spans } of intervals(tiles)) {
    for (const a of spans) for (const b of spans) {
      if (a.sign !== b.sign && Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo) > EPS)
        adjacent.get(a.tile).add(b.tile);
    }
  }
  const groups = [];
  for (const tile of adjacent.keys()) {
    const group = [tile];
    for (const t of group) {
      for (const neighbor of adjacent.get(t)) {
        if (adjacent.has(neighbor) && !group.includes(neighbor)) group.push(neighbor);
      }
      adjacent.delete(t);
    }
    groups.push(group);
  }
  return groups;
}

// Use the same world-space metre grid as the textures. Reversing V keeps
// placement upright on walls without changing any of the grid lines.
function gridAxes(normal) {
  if (parallel(normal, basis(1))) return [basis(0), basis(2)];
  const u = unit(cross(basis(1), normal));
  return [u, cross(normal, u)];
}

// Split the editable boundary, not the solid used by booleans and bevels.
// Keep fragments of the same patch together only inside one grid cell.
function bands(tiles, normal) {
  const rows = new Map();
  for (let tile of tiles) {
    const start = Math.min(...tile.points.map(p => dot(p, normal)));
    let index = Math.floor((start + EPS) / cubeSize);
    while (tile) {
      const [rest, part] = split(tile, { normal, offset: (index + 1) * cubeSize });
      if (part) {
        if (!rows.has(index)) rows.set(index, []);
        rows.get(index).push(part);
      }
      tile = rest;
      index++;
    }
  }
  return rows.values();
}

export function surfaces(solid) {
  const planes = [];
  for (const tile of solid) {
    const { normal, offset, patch } = tile;
    const plane = planes.find(f => patch === f.patch &&
      length(diff(normal, f.normal)) < EPS && Math.abs(offset - f.offset) < EPS);
    if (plane) plane.tiles.push(tile);
    else planes.push({ normal, offset, patch, tiles: [tile] });
  }
  const faces = [];
  for (const { normal, offset, tiles } of planes) {
    const axis = axisOf(normal), sign = Math.sign(normal[axis] ?? 0);
    const [u, v] = gridAxes(normal);
    for (const row of bands(tiles, v)) for (const cell of bands(row, u)) {
      for (const group of connectedPatches(cell)) {
        const face = { normal, offset, tiles: group, axis, sign, level: sign * offset };
        face.edges = outline(face, group);
        faces.push(face);
      }
    }
  }
  return faces;
}

function containsPoint(tile, point) {
  return tile.points.every((a, i, points) => {
    const edge = diff(points[(i + 1) % points.length], a);
    return dot(cross(edge, diff(point, a)), tile.normal) >= -EPS;
  });
}

function contains(face, point) {
  return face.tiles.some(tile => containsPoint(tile, point));
}

export function raycast(faces, eye, dir) {
  let hit;
  for (const face of faces) {
    const slope = dot(dir, face.normal);
    if (slope >= -EPS) continue;
    const distance = (face.offset - dot(eye, face.normal)) / slope;
    if (distance <= EPS || (hit && distance >= hit.distance)) continue;
    const point = add(eye, dir, distance);
    if (contains(face, point)) hit = { face, point, distance };
  }
  return hit;
}

function placementPlane(faces, eye, dir) {
  const hit = raycast(faces, eye, dir);
  const ground = dir[1] < -EPS ? -eye[1] / dir[1] : Infinity;
  const distance = Math.min(hit?.distance ?? Infinity, ground);
  if (distance < 0.1 || distance > 2000) return;
  const point = add(eye, dir, distance);
  const { normal, offset } = distance === ground ? { normal: basis(1), offset: 0 } : hit.face;
  return { point, normal, offset };
}

export function cubeAtRay(faces, eye, dir, step) {
  const plane = placementPlane(faces, eye, dir);
  if (!plane) return;
  const { point, normal, offset } = plane;

  // Snap the base corner in the hit plane. The half-size offset keeps the
  // footprint under the cursor even at whole-metre snap increments.
  const horizontal = parallel(normal, basis(1));
  const [u, v] = gridAxes(normal);
  const snap = axis => Math.round((dot(point, axis) - cubeSize / 2) / step) * step;
  const origin = normal.map(x => x * offset);
  const bottom = origin[1] + Math.min(0, normal[1] * cubeSize);
  if (horizontal && bottom < -EPS) return;
  const minV = horizontal ? -Infinity : Math.ceil((-bottom - EPS) / (v[1] * step)) * step;
  const a = add(add(origin, u, snap(u)), v, Math.max(snap(v), minV));
  const b = add(a, u, cubeSize);
  return prism([a, b, add(b, v, cubeSize), add(a, v, cubeSize)], normal.map(x => x * cubeSize));
}

// Translate without rotating the construction. The closest vertex rests on
// the hit plane, even when a bevel (rather than a box corner) touches it.
export function templateOffset(tiles, faces, eye, dir, step) {
  const plane = placementPlane(faces, eye, dir);
  if (!plane) return;
  const { point, normal, offset } = plane;
  const [u, v] = gridAxes(normal);
  const points = tiles.flatMap(t => t.points);
  const { lo, hi } = bounds(points.map(p => [dot(p, u), dot(p, v), dot(p, normal)]));
  const snap = (axis, i) => Math.round((dot(point, axis) - (hi[i] - lo[i]) / 2) / step) * step - lo[i];
  const translation = add(normal.map(x => x * (offset - lo[2])), u, snap(u, 0));
  let rise = snap(v, 1);
  const bottom = bounds(points).lo[1] + translation[1] + v[1] * rise;
  if (bottom < -EPS) {
    if (v[1] < EPS) return;
    rise += Math.ceil((-bottom - EPS) / (v[1] * step)) * step;
  }
  return add(translation, v, rise);
}

export function translate(tiles, delta) {
  return tiles.map(tile => ({ ...tile, points: tile.points.map(p => add(p, delta)),
    offset: tile.offset + dot(tile.normal, delta) }));
}

// Rotate upright about the base pivot, then translate. Recompute the plane
// from its rotated normal so clipped fragments retain their patch identity.
export function transformTemplate(tiles, pivot, delta, degrees) {
  const radians = degrees * Math.PI / 180, c = Math.cos(radians), s = Math.sin(radians);
  const rotate = ([x, y, z]) => [c * x + s * z, y, -s * x + c * z];
  return tiles.map(tile => {
    const points = tile.points.map(p => add(add(pivot, rotate(diff(p, pivot))), delta));
    const normal = rotate(tile.normal);
    return { ...tile, points, normal, offset: dot(normal, points[0]) };
  });
}

// Bounds are measured in the local directions of the feature, not in screen space.
function range(origin, dir, lo, hi) {
  const d = dot(origin, dir);
  return [{ normal: negate(dir), offset: -d - lo }, { normal: dir, offset: d + hi }];
}

function clip(tiles, planes, remove = false) {
  const result = [];
  for (let tile of tiles) {
    if (remove && planes.some(f => tile.points.every(p => dot(f.normal, p) >= f.offset - EPS))) {
      result.push(tile);
      continue;
    }
    for (const plane of planes) {
      const [a, b] = split(tile, plane);
      if (remove && a) result.push(a);
      tile = b;
      if (!tile) break;
    }
    if (!remove && tile) result.push(tile);
  }
  return result;
}

function strip(edge, width, pad = 0) {
  return [...range(edge.a, edge.dir, -pad, edge.length + pad), ...range(edge.a, edge.inside, 0, width)];
}

// Opposing boundaries one cell apart describe an existing wall. Their overlap
// stops where the end widens into a coplanar base.
function narrowRun(face, along, point) {
  const parallel = face.edges.filter(e => e.along === along &&
    e.a[along] <= point[along] + EPS && point[along] <= e.b[along] + EPS);
  for (const left of parallel) {
    const i = left.across;
    if (left.sign > 0 || point[i] < left.a[i] - EPS || point[i] > left.a[i] + 1 + EPS) continue;
    for (const right of parallel) {
      if (right.sign < 0 || Math.abs(right.a[i] - left.a[i] - 1) > EPS) continue;
      const lo = Math.max(left.a[along], right.a[along]);
      const hi = Math.min(left.b[along], right.b[along]);
      if (hi - lo > EPS) return { face, tiles: clip(face.tiles,
        [...range(left.a, basis(i), 0, 1), ...range([0,0,0], basis(along), lo, hi)]) };
    }
  }
}

function wallBoundary(faces, face, edge, anchor) {
  const { a, along, across, sign } = edge;
  if (face.axis === undefined || along === undefined || across === undefined) return;
  if (along === 1) {
    const own = narrowRun(face, along, anchor);
    if (own) return own;
  }
  if (face.axis === 1 && Math.abs(edge.length - 1) > EPS) return;
  const probe = add(anchor, face.normal, -0.5);
  const neighbor = faces.find(f => f.axis === across && Math.abs(f.level - a[across]) < EPS &&
    f.sign === sign && contains(f, probe));
  if (neighbor) return narrowRun(neighbor, across === 1 ? along : 1, probe);
}

export function target(faces, face, edge, vertex, anchor) {
  if (vertex) {
    const u = face.edges[0].dir, v = cross(face.normal, u);
    const tiles = clip(face.tiles, [...range(vertex, u, -1, 1), ...range(vertex, v, -1, 1)]);
    return { kind: 'Vertex', face, tiles, vertex };
  }
  if (!edge) return { kind: 'Face', face, tiles: face.tiles };
  const point = anchor ?? midpoint(edge.a, edge.b);
  const end = wallBoundary(faces, face, edge, point);
  if (end) {
    const segment = outline(end.face, end.tiles).find(e => e.along === edge.along &&
      axes.every(i => point[i] >= e.a[i] - EPS && point[i] <= e.b[i] + EPS));
    if (segment) return { kind: 'Edge', ...end, edge: segment, extend: end.face.axis !== 1 };
  }
  return { kind: 'Edge', face, tiles: clip(face.tiles, strip(edge, 1)), edge };
}

// Split only the selected surface's polygons along its tile boundary.
// Patch identity stays intact so paint does not create editing seams.
export function paintSurface(solid, face, emission) {
  if (face.tiles.every(tile => tile.emission === emission)) return solid;
  for (const tile of face.tiles) {
    const planes = tile.points.map((a, i, points) => {
      const normal = unit(cross(diff(points[(i + 1) % points.length], a), tile.normal));
      return { normal, offset: dot(normal, a) };
    });
    solid = solid.flatMap(poly => {
      if (poly.patch !== tile.patch || length(diff(poly.normal, tile.normal)) > EPS ||
          Math.abs(poly.offset - tile.offset) > EPS) return [poly];
      const { outside, inside } = partition(poly, planes);
      return inside ? outside.concat({ ...inside, emission }) : outside;
    });
  }
  return solid;
}

export function extrude(solid, { face, tiles }, delta) {
  if (!delta) return solid;
  const patch = Symbol(), vector = face.normal.map(x => x * delta);
  for (const tile of tiles) {
    const brush = prism(tile.points, vector, patch);
    brush[1].emission = tile.emission;
    // Keep the cap's identity when a cell moves back into its original plane.
    if (tiles === face.tiles) brush[1].patch = tile.patch;
    solid = boolean(solid, brush, delta > 0);
  }
  return solid;
}

function gridCell(point, side) {
  const min = point.map((x, i) => {
    const plane = Math.round(x / cubeSize) * cubeSize;
    if (Math.abs(x - plane) > EPS) return Math.floor(x / cubeSize) * cubeSize;
    return side[i] < 0 ? plane - cubeSize : plane;
  });
  return { min, max: min.map(x => x + cubeSize) };
}

function clipToCell(brush, cell, patch) {
  for (const side of cell) {
    const tangent = unit(diff(side.points[1], side.points[0]));
    brush = halfBrush(brush, reverse(side), tangent, patch);
    if (!brush.length) break;
  }
  return brush;
}

const centroid = ({ points }) => axes.map(i => points.reduce((sum, p) => sum + p[i], 0) / points.length);

export function opening(face, point = centroid(face.tiles[0])) {
  const source = face.tiles.find(tile => containsPoint(tile, point));
  if (!source) return;
  const inward = diff(centroid(source), point);
  const side = face.normal.map((x, i) => Math.abs(x) > EPS ? -x : inward[i]);
  const { min, max } = gridCell(point, side);
  const cell = box(min, max);
  const local = connectedPatches(clip(face.tiles, cell)).find(group =>
    group.some(tile => containsPoint(tile, point)));
  if (!local) return;
  const edges = outline(face, local);
  for (let rim = 1; rim >= 0.01; rim /= 2) {
    let tiles = local;
    for (const edge of edges) {
      tiles = clip(tiles, strip(edge, rim, rim), true);
      if (!tiles.length) break;
    }
    if (tiles.length) return { kind: 'Remove', face, tiles, cell, anchor: point };
  }
}

export function punch(solid, { face, tiles, cell }) {
  const patch = Symbol();
  const vector = face.normal.map(x => -x * cubeSize * Math.sqrt(3));
  for (const tile of tiles) {
    const brush = clipToCell(prism(tile.points, vector, patch), cell, patch);
    solid = cutConnected(solid, brush, centroid(tile));
  }
  return solid;
}

function depth(face, edge, point) {
  let limit = Infinity;
  for (const e of face.edges) {
    const d = dot(e.dir, edge.dir);
    if (Math.abs(d) < EPS) continue;
    const t = dot(diff(point, e.a), edge.dir) / d;
    if (t < -EPS || t > e.length + EPS) continue;
    const distance = dot(diff(add(e.a, e.dir, t), point), edge.inside);
    if (distance > EPS) limit = Math.min(limit, distance);
  }
  return limit;
}

// At a grid plane, cut toward the material or fill toward the empty corner.
// At an endpoint stay on the selected segment's side of the seam.
function bevelCell(edge, lo, hi, hit, bisector, fill) {
  const point = add(edge.a, edge.dir, Math.max(lo, Math.min(hi, hit)));
  const side = edge.dir.map((d, i) => Math.abs(d) > EPS ? d * (hi - hit < EPS ? -1 : 1)
    : Math.abs(bisector[i]) > EPS ? bisector[i] * (fill ? 1 : -1) : edge.inside[i]);
  const { min, max } = gridCell(point, side);
  // Sloped edges can cross a world cell boundary between texture seams.
  for (const i of axes) {
    if (Math.abs(edge.dir[i]) < EPS) continue;
    const start = (min[i] - edge.a[i]) / edge.dir[i];
    const end = (max[i] - edge.a[i]) / edge.dir[i];
    lo = Math.max(lo, Math.min(start, end));
    hi = Math.min(hi, Math.max(start, end));
  }
  const a = add(edge.a, edge.dir, lo), b = add(edge.a, edge.dir, hi);
  return { cell: box(min, max), edge: { ...edge, a, b, length: hi - lo } };
}

function fillBrush({ edge, other, normal, patch, cell }, first, second) {
  const { a, b, inside } = edge;
  const u = add(a, inside, first), v = add(a, other.inside, second);
  // Start with both finite runs. At zero degrees the plane is parallel to
  // the first run, so the fill is a slab instead of a zero-area triangle.
  const block = prism([a, u, add(u, other.inside, second), v], diff(b, a), patch);
  const limits = [u, v].map(p => dot(diff(p, a), normal)).filter(d => d > EPS);
  const plane = { normal: negate(normal), offset: -dot(a, normal) - Math.min(...limits) };
  return clipToCell(halfBrush(block, plane, edge.dir, patch), cell, patch);
}

export function bevelTarget(faces, face, edge, anchor, angle = 45) {
  for (const neighbor of faces) {
    if (parallel(face.normal, neighbor.normal)) continue;
    for (const other of neighbor.edges) {
      if (!parallel(edge.dir, other.dir) || !onLine(edge.a, edge.dir, other.a)) continue;
      const lo = Math.max(0, dot(diff(other.a, edge.a), edge.dir));
      const hi = Math.min(edge.length, dot(diff(other.b, edge.a), edge.dir));
      const hit = dot(diff(anchor, edge.a), edge.dir);
      if (hi - lo < EPS || hit < lo - EPS || hit > hi + EPS) continue;
      const fill = dot(edge.inside, neighbor.normal) > 0;
      const local = bevelCell(edge, lo, hi, hit, unit(add(face.normal, neighbor.normal)), fill);
      const radians = angle * Math.PI / 180;
      const scale = Math.cos(radians);
      const normal = add(face.normal.map(x => x * scale), edge.inside, (fill ? 1 : -1) * Math.sin(radians));
      const mid = midpoint(local.edge.a, local.edge.b);
      const first = depth(face, edge, mid), second = depth(neighbor, other, mid);
      const item = { kind: 'Bevel', face, ...local, anchor, other, fill, angle, scale,
        span: Math.min(first, second), normal, patch: Symbol() };
      if (fill) {
        item.wedge = fillBrush(item, first, second);
        if (!item.wedge.length) continue;
        const reach = p => dot(diff(p, mid), normal) / scale;
        item.span = Math.max(...item.wedge.flatMap(t => t.points.map(reach)));
      }
      return item;
    }
  }
}

export function bevel(solid, { edge, fill, span, normal, patch, cell, wedge, scale }, width) {
  if (width < EPS) return solid;
  const { a, b } = edge;
  // Measure drag depth perpendicular to the hovered face, even at 0 degrees.
  const offset = dot(normal, a) + (fill ? 1 : -1) * width * scale;
  if (fill) {
    const plane = { normal: negate(normal), offset: -offset };
    const brush = width >= span ? wedge : halfBrush(wedge, plane, edge.dir, patch);
    return brush.length ? boolean(solid, brush, true) : solid;
  }
  const brush = halfBrush(cell, { normal, offset }, edge.dir, patch);
  return cutConnected(solid, brush, midpoint(a, b));
}

// Only follow material connected to the entry point inside the clipped brush.
function cutConnected(solid, brush, point) {
  if (!brush.length) return solid;
  const pieces = solid.map(tile => partition(tile, brush, true));
  const front = pieces.map(p => p.inside).filter(Boolean);
  const walls = internalFaces(solid, brush);
  const seed = front.find(tile => Math.abs(dot(tile.normal, point) - tile.offset) < EPS &&
    containsPoint(tile, point));
  const group = connectedPatches(front.concat(walls)).find(group => group.includes(seed));
  const reached = new Set(group);
  const result = [];
  pieces.forEach(({ outside, inside }, i) => {
    if (reached.has(inside)) result.push(...outside);
    else result.push(solid[i]);
  });
  for (const tile of walls) if (reached.has(tile)) result.push(reverse(tile));
  return result;
}
