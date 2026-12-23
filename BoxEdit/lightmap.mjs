import { EPS, add, diff, dot, cross, length, unit } from './solid.mjs';

const padding = 2;
const maxAtlas = 1024;
const maxWork = 80_000_000;
const marchSteps = 64;
const batchRows = 16;

// Each convex boundary polygon gets a planar, metric chart and a two-texel
// gutter. Shelf packing never changes the requested world-space scale.
export function unwrap(solid, density, limit = maxAtlas) {
  if (!Number.isInteger(density) || density < 1 || density > 128)
    throw Error('Texel density must be a whole number from 1 to 128 texels/m.');
  if (!solid.length) throw Error('There is no geometry to unwrap.');
  const scale = density / 10;
  const charts = solid.map(tile => {
    const u = unit(diff(tile.points[1], tile.points[0]));
    const v = cross(tile.normal, u);
    const points = tile.points.map(p => [dot(p, u), dot(p, v)]);
    const minU = Math.min(...points.map(p => p[0])), minV = Math.min(...points.map(p => p[1]));
    const maxU = Math.max(...points.map(p => p[0])), maxV = Math.max(...points.map(p => p[1]));
    const width = Math.max(1, Math.ceil((maxU - minU) * scale - EPS));
    const height = Math.max(1, Math.ceil((maxV - minV) * scale - EPS));
    const origin = add(add(tile.normal.map(x => x * tile.offset), u, minU), v, minV);
    return { tile, u, v, origin, points: points.map(([x,y]) => [x - minU, y - minV]), width, height };
  });
  const ordered = [...charts].sort((a,b) => b.height - a.height || b.width - a.width);
  let size = 32, placed = false;
  while (size <= Math.min(limit, maxAtlas)) {
    let x = 0, y = 0, row = 0;
    placed = true;
    for (const chart of ordered) {
      const w = chart.width + 2 * padding, h = chart.height + 2 * padding;
      if (x + w > size) { x = 0; y += row; row = 0; }
      if (w > size || y + h > size) { placed = false; break; }
      chart.x = x; chart.y = y;
      x += w;
      row = Math.max(row, h);
    }
    if (placed) break;
    size *= 2;
  }
  if (!placed) throw Error(`Lightmap exceeds the ${Math.min(limit, maxAtlas)} × ${Math.min(limit, maxAtlas)} atlas limit at ${density} texels/m.`);
  const owner = new Uint32Array(size * size), edges = [], metadata = [], triangles = [];
  let covered = 0, lights = 0, lightArea = 0;
  for (const [index, chart] of charts.entries()) {
    const { tile, x, y, width, height, points, origin, u, v } = chart;
    for (let j = y; j < y + height + 2 * padding; j++) for (let i = x; i < x + width + 2 * padding; i++) {
      owner[j * size + i] = index + 1;
      covered++;
    }
    const edgeOffset = edges.length / 4;
    points.forEach(([a,b], i) => edges.push(a,b,...points[(i+1) % points.length]));
    metadata.push(...origin,0, ...u,0, ...v,0, ...tile.normal,0,
      x + padding,y + padding,width,height, edgeOffset,points.length,scale,0);
    chart.uv = points.map(([a,b]) => [(x + padding + a * scale) / size, (y + padding + b * scale) / size]);
    const color = tile.emission ? [1,3,5].map(i => parseInt(tile.emission.slice(i,i+2),16) / 255) : [0,0,0];
    for (let i = 2; i < tile.points.length; i++) {
      const a = tile.points[0], b = tile.points[i-1], c = tile.points[i];
      const area = length(cross(diff(b,a),diff(c,a))) / 200;
      if (tile.emission && color.some(x => x > 0)) { lights++; lightArea += area; }
      triangles.push(...a,area,...b,0,...c,0,...color,tile.emission && color.some(x => x > 0) ? 1 : 0);
    }
  }
  const triangleCount = triangles.length / 16;
  if (lights && size * Math.min(size, batchRows) * triangleCount * marchSteps > maxWork)
    throw Error(`Lightmap exceeds the ${maxWork.toLocaleString()} distance-test dispatch budget at ${density} texels/m. Reduce density or scene complexity.`);
  return { size, density, charts, owner, edges: new Float32Array(edges), metadata: new Float32Array(metadata),
    triangles: new Float32Array(triangles), triangleCount, lights, lightArea, covered };
}

const shader = `
struct Chart { origin: vec4f, u: vec4f, v: vec4f, normal: vec4f, rect: vec4f, info: vec4f }
struct Triangle { a: vec4f, b: vec4f, c: vec4f, emission: vec4f }
struct Params { size: u32, triangleCount: u32, sample: u32, row: u32, lightArea: f32, unused1: f32, unused2: f32, unused3: f32 }
@group(0) @binding(0) var<storage, read> owners: array<u32>;
@group(0) @binding(1) var<storage, read> charts: array<Chart>;
@group(0) @binding(2) var<storage, read> edges: array<vec4f>;
@group(0) @binding(3) var<storage, read> triangles: array<Triangle>;
@group(0) @binding(4) var<storage, read_write> output: array<u32>;
@group(0) @binding(5) var<uniform> params: Params;
@group(0) @binding(6) var<storage, read_write> accumulation: array<vec4f>;
@group(0) @binding(7) var<storage, read_write> unresolved: atomic<u32>;

fn random(state: ptr<function, u32>) -> f32 {
  *state = *state + 0x9e3779b9u;
  var x = *state;
  x = (x ^ (x >> 16u)) * 0x7feb352du;
  x = (x ^ (x >> 15u)) * 0x846ca68bu;
  x = x ^ (x >> 16u);
  return f32(x >> 8u) / 16777216.0;
}

// Exact unsigned distance to each triangle defines a continuous scene field;
// sphere tracing advances by the nearest distance, not triangle intersections.
fn triangleDistance(p: vec3f, t: Triangle) -> f32 {
  let a = t.a.xyz; let b = t.b.xyz; let c = t.c.xyz;
  let ab = b - a; let ac = c - a; let ap = p - a;
  let d1 = dot(ab, ap); let d2 = dot(ac, ap);
  if (d1 <= 0.0 && d2 <= 0.0) { return length(ap); }
  let bp = p - b; let d3 = dot(ab, bp); let d4 = dot(ac, bp);
  if (d3 >= 0.0 && d4 <= d3) { return length(bp); }
  let vc = d1 * d4 - d3 * d2;
  if (vc <= 0.0 && d1 >= 0.0 && d3 <= 0.0) { return length(ap - ab * (d1 / (d1 - d3))); }
  let cp = p - c; let d5 = dot(ab, cp); let d6 = dot(ac, cp);
  if (d6 >= 0.0 && d5 <= d6) { return length(cp); }
  let vb = d5 * d2 - d1 * d6;
  if (vb <= 0.0 && d2 >= 0.0 && d6 <= 0.0) { return length(ap - ac * (d2 / (d2 - d6))); }
  let va = d3 * d6 - d5 * d4;
  if (va <= 0.0 && d4 - d3 >= 0.0 && d5 - d6 >= 0.0) {
    return length(bp - (c - b) * ((d4 - d3) / (d4 - d3 + d5 - d6)));
  }
  return abs(dot(ap, normalize(cross(ab, ac))));
}

fn visibility(origin: vec3f, direction: vec3f, rayLength: f32) -> u32 {
  var travel = 0.0;
  for (var step = 0u; step < ${marchSteps}u; step++) {
    if (travel >= rayLength - 0.03) { return 1u; }
    let p = origin + direction * travel;
    var distance = 1e30;
    for (var j = 0u; j < params.triangleCount; j++) {
      distance = min(distance, triangleDistance(p, triangles[j]));
    }
    if (distance < 0.015) { return 0u; }
    travel += distance * 0.9;
  }
  return 2u;
}

@compute @workgroup_size(8, 8)
fn bake(@builtin(global_invocation_id) id: vec3u) {
  let y = id.y + params.row;
  if (id.x >= params.size || y >= params.size) { return; }
  let index = y * params.size + id.x;
  let owner = owners[index];
  if (owner == 0u) { output[index] = 0xff000000u; return; }
  let chart = charts[owner - 1u];
  var q = (vec2f(f32(id.x), f32(y)) + 0.5 - chart.rect.xy) / chart.info.z;
  var inside = true;
  var best = 1e30;
  var closest = q;
  for (var i = 0u; i < u32(chart.info.y); i++) {
    let e = edges[u32(chart.info.x) + i];
    let d = e.zw - e.xy;
    if (d.x * (q.y - e.y) - d.y * (q.x - e.x) < -0.00001) { inside = false; }
    let h = clamp(dot(q - e.xy, d) / dot(d, d), 0.0, 1.0);
    let c = e.xy + h * d;
    let dist = dot(q-c,q-c);
    if (dist < best) { best = dist; closest = c; }
  }
  if (!inside) { q = closest; }
  let n = chart.normal.xyz;
  let p = chart.origin.xyz + chart.u.xyz * q.x + chart.v.xyz * q.y + n * 0.06;
  var light = vec3f(0.25, 0.25, 0.28);
  if (params.lightArea > 0.0) {
    var state = (index * 0x85ebca6bu) ^ (params.sample * 0xc2b2ae35u) ^ 0x27d4eb2du;
    let choice = random(&state) * params.lightArea;
    var area = 0.0;
    var chosen = 0u;
    for (var i = 0u; i < params.triangleCount; i++) {
      if (triangles[i].emission.w < 0.5) { continue; }
      chosen = i;
      area += triangles[i].a.w;
      if (choice < area) { break; }
    }
    let emitter = triangles[chosen];
    let r = sqrt(random(&state));
    let s = random(&state);
    let sourceNormal = normalize(cross(emitter.b.xyz - emitter.a.xyz, emitter.c.xyz - emitter.a.xyz));
    let source = emitter.a.xyz * (1.0 - r) + emitter.b.xyz * (r * (1.0 - s)) + emitter.c.xyz * (r * s) + sourceNormal * 0.06;
    let v = source - p;
    let dist = length(v);
    let direction = v / max(dist, 0.0001);
    let facing = max(dot(n, direction), 0.0) * max(dot(sourceNormal, -direction), 0.0);
    if (facing > 0.0) {
      let visibilityResult = visibility(p, direction, dist);
      if (visibilityResult == 1u) {
        light += emitter.emission.rgb * (2.5 * params.lightArea * facing / (dist * dist / 100.0 + 0.25));
      } else if (visibilityResult == 2u) {
        atomicAdd(&unresolved, 1u);
      }
    }
  }
  let average = mix(accumulation[index].xyz, light, 1.0 / f32(params.sample + 1u));
  accumulation[index] = vec4f(average, 0.0);
  let rgb = vec3u(round(clamp(average, vec3f(0.0), vec3f(1.0)) * 255.0));
  output[index] = rgb.x | (rgb.y << 8u) | (rgb.z << 16u) | 0xff000000u;
}`;

export async function createBaker(onLost) {
  if (!navigator.gpu) throw Error('WebGPU compute is unavailable in this browser.');
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw Error('No WebGPU compute adapter is available.');
  const device = await adapter.requestDevice();
  let closed = false, pipeline;
  device.lost.then(info => { if (!closed) onLost(`WebGPU device lost: ${info.message || info.reason}`); });
  try {
    const module = device.createShaderModule({ code: shader });
    const info = await module.getCompilationInfo();
    const errors = info.messages.filter(m => m.type === 'error');
    if (errors.length) throw Error(`WebGPU shader: ${errors.map(m => m.message).join('; ')}`);
    pipeline = await device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'bake' } });
  } catch (error) {
    closed = true;
    device.destroy();
    throw error;
  }

  async function start(solid, density, textureLimit) {
    const atlas = unwrap(solid, density, textureLimit);
    const buffers = [];
    function upload(data, usage) {
      const buffer = device.createBuffer({ size: Math.max(4, data.byteLength), usage, mappedAtCreation: true });
      buffers.push(buffer);
      new Uint8Array(buffer.getMappedRange()).set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
      buffer.unmap(); return buffer;
    }
    function allocate(size, usage) {
      const buffer = device.createBuffer({ size, usage });
      buffers.push(buffer);
      return buffer;
    }
    const storage = GPUBufferUsage.STORAGE;
    const bytes = atlas.size * atlas.size * 4;
    const accumulationBytes = bytes * 4;
    for (const size of [bytes, accumulationBytes, atlas.owner.byteLength, atlas.metadata.byteLength, atlas.edges.byteLength, atlas.triangles.byteLength]) {
      if (size > device.limits.maxStorageBufferBindingSize || size > device.limits.maxBufferSize)
        throw Error('Lightmap exceeds the WebGPU buffer limit.');
    }
    if (Math.ceil(atlas.size / 8) > device.limits.maxComputeWorkgroupsPerDimension)
      throw Error('Lightmap exceeds the WebGPU dispatch limit.');
    async function scoped(work) {
      device.pushErrorScope('out-of-memory');
      device.pushErrorScope('validation');
      let value, failure;
      try { value = await work(); } catch (error) { failure = error; }
      const validation = await device.popErrorScope();
      const memory = await device.popErrorScope();
      if (validation || memory) failure = Error((validation || memory).message);
      if (failure) throw failure;
      return value;
    }
    let bind, result, readback, params, stats, statsReadback;
    try { await scoped(async () => {
      const owner = upload(atlas.owner, storage), charts = upload(atlas.metadata, storage);
      const edges = upload(atlas.edges, storage), triangles = upload(atlas.triangles, storage);
      result = allocate(bytes, storage | GPUBufferUsage.COPY_SRC);
      readback = allocate(bytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const accum = allocate(accumulationBytes, storage);
      stats = allocate(4, storage | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST);
      statsReadback = allocate(4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      params = allocate(32, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
      bind = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries:
        [owner,charts,edges,triangles,result,params,accum,stats].map((buffer,binding) => ({ binding, resource: { buffer } })) });
    }); } catch (error) {
      for (const buffer of buffers) buffer.destroy();
      throw error;
    }
    let samples = 0, unresolvedTotal = 0, disposed = false, running = false;
    async function next(keepGoing = () => true) {
      if (disposed || running) throw Error('Lightmap sampler is not available.');
      if (samples >= 16_777_215) throw Error('Lightmap reached its floating-point sample limit.');
      running = true;
      try {
        return await scoped(async () => {
          const parameters = new ArrayBuffer(32), values = new DataView(parameters);
          values.setUint32(0, atlas.size, true);
          values.setUint32(4, atlas.triangleCount, true);
          values.setUint32(8, samples, true);
          values.setFloat32(16, atlas.lightArea, true);
          device.queue.writeBuffer(stats, 0, new Uint32Array([0]));
          for (let row = 0; row < atlas.size; row += batchRows) {
            if (!keepGoing()) return null;
            values.setUint32(12, row, true);
            device.queue.writeBuffer(params, 0, parameters);
            const encoder = device.createCommandEncoder();
            const pass = encoder.beginComputePass();
            pass.setPipeline(pipeline); pass.setBindGroup(0, bind);
            pass.dispatchWorkgroups(Math.ceil(atlas.size / 8), Math.ceil(Math.min(batchRows, atlas.size - row) / 8));
            pass.end();
            device.queue.submit([encoder.finish()]);
            await device.queue.onSubmittedWorkDone();
          }
          if (!keepGoing()) return null;
          const encoder = device.createCommandEncoder();
          encoder.copyBufferToBuffer(result, 0, readback, 0, bytes);
          encoder.copyBufferToBuffer(stats, 0, statsReadback, 0, 4);
          device.queue.submit([encoder.finish()]);
          await Promise.all([readback.mapAsync(GPUMapMode.READ), statsReadback.mapAsync(GPUMapMode.READ)]);
          const pixels = new Uint8Array(readback.getMappedRange().slice(0));
          unresolvedTotal += new Uint32Array(statsReadback.getMappedRange())[0];
          readback.unmap();
          statsReadback.unmap();
          return { atlas, pixels, samples: ++samples, unresolved: unresolvedTotal };
        });
      } finally {
        running = false;
      }
    }
    function dispose() {
      if (running) throw Error('Cannot dispose a running lightmap sampler.');
      if (!disposed) for (const buffer of buffers) buffer.destroy();
      disposed = true;
    }
    return { atlas, next, dispose };
  }
  return { start };
}
