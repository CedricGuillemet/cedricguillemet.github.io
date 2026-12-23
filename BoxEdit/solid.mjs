// A solid is a closed boundary of outward-facing convex polygons. Distances
// are in tenths of a metre; inclined intersections need fractional positions.
export const EPS = 1e-6;
export const axes = [0, 1, 2];
export const add = (p, v, t = 1) => p.map((x, i) => x + v[i] * t);
export const diff = (a, b) => add(a, b, -1);
export const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
export const length = v => Math.hypot(...v);
export const unit = v => v.map(x => x / length(v));
export const cross = ([a, b, c], [x, y, z]) => [b*z - c*y, c*x - a*z, a*y - b*x];
export const negate = v => v.map(x => -x);
export const basis = i => axes.map(j => +(i === j));
export const midpoint = (a, b) => add(a, diff(b, a), 0.5);

export function bounds(points) {
  const lo = [Infinity, Infinity, Infinity], hi = negate(lo);
  for (const p of points) for (const i of axes) {
    lo[i] = Math.min(lo[i], p[i]);
    hi[i] = Math.max(hi[i], p[i]);
  }
  return { lo, hi };
}

export function polygon(points, patch) {
  const normal = unit(cross(diff(points[1], points[0]), diff(points[2], points[0])));
  return { points, patch, normal, offset: dot(normal, points[0]) };
}

export function reverse(poly) {
  return { ...poly, points: [...poly.points].reverse(), normal: negate(poly.normal), offset: -poly.offset };
}

export function prism(base, vector, patch = Symbol()) {
  const first = polygon(base, patch);
  if (dot(first.normal, vector) > 0) return prism([...base].reverse(), vector, patch);
  const top = base.map(p => add(p, vector));
  const result = [first, polygon([...top].reverse(), patch)];
  for (let i = 0; i < base.length; i++) {
    const j = (i + 1) % base.length;
    result.push(polygon([base[j], base[i], top[i], top[j]], patch));
  }
  return result;
}

export function box([x, y, z], [u, v, w]) {
  return prism([[x,y,z], [u,y,z], [u,y,w], [x,y,w]], [0,v-y,0]);
}

function fragment(poly, points) {
  const clean = points.filter((p, i) => {
    const a = diff(p, points.at(i - 1)), b = diff(points[(i + 1) % points.length], p);
    return length(cross(a, b)) > EPS * Math.max(length(a), length(b));
  });
  if (clean.length >= 3) return { ...poly, points: clean };
}

// Split without changing ownership: BSP fragments must not become new handles.
export function split(poly, { normal, offset }, coplanarFront = false) {
  const d = poly.points.map(p => dot(normal, p) - offset);
  const front = d.some(x => x > EPS), back = d.some(x => x < -EPS);
  if (!front && !back) return coplanarFront ? [poly] : [null, poly];
  if (!back) return [poly];
  if (!front) return [null, poly];
  const outside = [], inside = [];
  poly.points.forEach((p, i) => {
    const j = (i + 1) % d.length;
    if (d[i] >= -EPS) outside.push(p);
    if (d[i] <= EPS) inside.push(p);
    if ((d[i] > EPS && d[j] < -EPS) || (d[i] < -EPS && d[j] > EPS)) {
      const q = add(p, diff(poly.points[j], p), d[i] / (d[i] - d[j]));
      outside.push(q);
      inside.push(q);
    }
  });
  return [fragment(poly, outside), fragment(poly, inside)];
}

// Partition the solid only where a brush face crosses it. A missing front
// subtree is air; a missing back subtree is solid.
function clipBrush(brush, solid, adding) {
  if (!brush.length) return [];
  const [plane, ...rest] = solid;
  const front = [], back = [], outer = [], inner = [];
  for (const poly of rest) {
    if (poly.points.every(p => Math.abs(dot(plane.normal, p) - plane.offset) < EPS)) continue;
    const [a, b] = split(poly, plane);
    if (a) front.push(a);
    if (b) back.push(b);
  }
  for (const poly of brush) {
    // Classify the air side of the brush, even if two disconnected parts
    // of the solid share this plane with opposite orientations.
    const [a, b] = split(poly, plane, dot(poly.normal, plane.normal) > 0);
    if (a) outer.push(a);
    if (b) inner.push(b);
  }
  return [
    ...(front.length ? clipBrush(outer, front, adding) : adding ? outer : []),
    ...(back.length ? clipBrush(inner, back, adding) : adding ? [] : inner.map(reverse))
  ];
}

// Subtraction reverses each clipped face. Clipping again tests the other
// side and restores the brush winding, excluding coincident exterior faces.
export function internalFaces(solid, brush) {
  return clipBrush(clipBrush(brush, solid, false), solid, false);
}

// Keep the positive half of a convex brush, including its new end cap.
export function halfBrush(brush, { normal, offset }, tangent, patch) {
  const front = [];
  let back = false;
  for (const tile of brush) {
    const [a, b] = split(tile, { normal, offset }, dot(tile.normal, normal) < 0);
    if (a) front.push(a);
    if (b) back = true;
  }
  if (!front.length || !back) return front;
  const across = cross(normal, tangent);
  const center = normal.map(x => x * offset);
  let radius = 0;
  for (const tile of brush) for (const p of tile.points)
    radius = Math.max(radius, length(diff(p, center)));
  const points = [[-1,-1], [1,-1], [1,1], [-1,1]].map(([u, v]) =>
    add(add(center, tangent, u * (radius + 1)), across, v * (radius + 1)));
  return front.concat(clipBrush([{ points, normal, offset, patch }], brush, false));
}

export function partition(poly, brush, keepOpposite = false) {
  // Avoid subdividing unrelated patches on the infinite brush planes.
  if (brush.some(f => poly.points.every(p => dot(f.normal, p) > f.offset + EPS)))
    return { outside: [poly] };
  const outside = [];
  let inside = poly;
  for (const plane of brush) {
    const [a, b] = split(inside, plane, keepOpposite && dot(poly.normal, plane.normal) < 0);
    if (a) outside.push(a);
    inside = b;
    if (!inside) break;
  }
  return { outside, inside };
}

export function boolean(solid, brush, adding) {
  if (!solid.length) return adding ? brush : [];
  const result = [];
  for (const poly of solid) result.push(...partition(poly, brush).outside);
  return result.concat(clipBrush(brush, solid, adding));
}

// Both boundaries can be concave or disconnected. Keep exterior faces from
// each, testing both sides of the copy to leave coincident faces to the scene.
export function union(solid, copy) {
  if (!solid.length || !copy.length) return solid.concat(copy);
  const a = bounds(solid.flatMap(t => t.points)), b = bounds(copy.flatMap(t => t.points));
  if (axes.some(i => a.hi[i] < b.lo[i] - EPS || b.hi[i] < a.lo[i] - EPS))
    return solid.concat(copy);
  const exposed = clipBrush(copy, solid, true);
  const unique = clipBrush(exposed.map(reverse), solid, true).map(reverse);
  return clipBrush(solid, copy, true).concat(unique);
}
