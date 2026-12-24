import { dot } from './solid.mjs';

const projection = [0.55, -0.26];
const lightSpace = `
uniform vec4 lightBounds;
const vec2 lightShear = vec2(${projection.join(', ')});
vec3 lightPosition(vec3 point) {
  vec3 p = (point - lightBounds.xyz) / lightBounds.w;
  return vec3(p.xz + lightShear * p.y, -p.y);
}`;

const depthVertex = `#version 300 es
layout(location=0) in vec3 position;
${lightSpace}
void main() {
  gl_Position = vec4(2.0 * lightPosition(position), 1.0);
}`;

const vertex = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec4 emission;
layout(location=3) in vec2 lightUV;
uniform vec3 eye, right, up, forward;
uniform vec2 scale;
out vec3 world;
out vec2 atlasUV;
flat out vec3 n;
flat out vec4 glow;
void main() {
  world = position;
  atlasUV = lightUV;
  n = normal;
  glow = emission;
  vec3 v = position - eye;
  float z = dot(forward, v);
  gl_Position = vec4(scale * vec2(dot(right, v), dot(up, v)), z * 1.0001 - 0.2, z);
}`;

const fragment = `#version 300 es
precision highp float;
in vec3 world;
in vec2 atlasUV;
flat in vec3 n;
flat in vec4 glow;
uniform vec3 eye, shadowBounds;
uniform vec3 right, up, forward;
uniform vec2 scale;
uniform bool preview, lit;
uniform sampler2D ground, wall, shadow, lightmap, aoDepth;
uniform highp sampler2DShadow depthMap;
out vec4 color;
${lightSpace}

float ambientOcclusion() {
  const vec2 offsets[8] = vec2[8](
    vec2(1.0, 0.0), vec2(0.707, 0.707), vec2(0.0, 1.0), vec2(-0.707, 0.707),
    vec2(-1.0, 0.0), vec2(-0.707, -0.707), vec2(0.0, -1.0), vec2(0.707, -0.707)
  );
  vec2 resolution = vec2(textureSize(aoDepth, 0));
  vec2 uv = gl_FragCoord.xy / resolution;
  float z = 0.1 / max(1.00005 - gl_FragCoord.z, 0.000001);
  vec3 position = vec3((uv * 2.0 - 1.0) * z / scale, z);
  vec3 surfaceNormal = n.y == 2.0 ? vec3(0.0, 1.0, 0.0) : n;
  vec3 normal = vec3(dot(surfaceNormal, right), dot(surfaceNormal, up), dot(surfaceNormal, forward));
  // SSAO: units are decimetres; sample two bounded depth-buffer rings.
  float radius = 3.0;
  float pixelRadius = clamp(scale.x * resolution.x * 0.5 * radius / z, 1.0, 24.0);
  float blocked = 0.0;
  for (int i = 0; i < 12; i++) {
    float sampleRadius = i < 8 ? 0.7 : 0.35;
    vec2 sampleUV = uv + offsets[i < 8 ? i : (i - 8) * 2] * pixelRadius * sampleRadius / resolution;
    float depth = texture(aoDepth, sampleUV).r;
    if (depth < 0.99999) {
      float sampleZ = 0.1 / max(1.00005 - depth, 0.000001);
      vec3 samplePosition = vec3((sampleUV * 2.0 - 1.0) * sampleZ / scale, sampleZ);
      vec3 delta = samplePosition - position;
      float distance = length(delta);
      if (distance > 0.0001 && distance < radius)
        blocked += max(dot(normal, delta) - 0.02, 0.0) / distance
          * (1.0 - smoothstep(radius * 0.35, radius, distance));
    }
  }
  return 0.4 * min(0.55, blocked * 0.3);
}

float occlusion() {
  float facing = n.y - dot(n.xz, lightShear);
  if (facing <= 0.0) return 0.4;
  vec3 p = lightPosition(world) + 0.5;
  float texel = 1.0 / float(textureSize(depthMap, 0).x);
  // Follow the receiving plane across the filter so inclined faces and
  // steep walls don't shadow themselves at neighboring texels.
  vec2 slope = n.xz / facing;
  float bias = texel * (0.1 + abs(slope.x) + abs(slope.y));
  float lit = 0.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
    vec2 d = vec2(x, y) * texel;
    lit += texture(depthMap, vec3(p.xy + d, p.z + dot(slope, d) - bias));
  }
  return mix(0.4, 1.0 - lit / 9.0, smoothstep(0.0, 0.2, facing));
}

float grid(vec2 p) {
  vec2 w = max(fwidth(p), vec2(0.0001));
  vec2 dist = abs(fract(p + 0.5) - 0.5) / w;
  return (1.0 - smoothstep(0.0, 1.1, min(dist.x, dist.y)))
       * (1.0 - smoothstep(0.18, 0.55, max(w.x, w.y)));
}
void main() {
  vec3 c;
  if (n.y == 2.0) {
    vec2 p = world.xz;
    float dist = length(eye - world);
    float fade = 1.0 - smoothstep(25.0, 95.0, dist);
    float lines = 0.042 * grid(p) + 0.115 * grid(p / 10.0);
    c = mix(vec3(0.929, 0.941, 0.957), vec3(0.966, 0.973, 0.981) - lines, fade);
    vec2 uv = (p - shadowBounds.xy) / shadowBounds.z;
    c *= 1.0 - texture(shadow, uv).a * vec3(0.68, 0.61, 0.52);
  } else if (length(n.xz) < 0.000001) {
    vec3 texel = texture(ground, vec2(world.x, world.z * n.y) / 10.0).rgb;
    c = texel * vec3(1.12, 1.17, 1.23);
    if (n.y < 0.0) c *= 0.68;
  } else {
    vec3 u = normalize(cross(vec3(0, 1, 0), n));
    vec2 uv = vec2(dot(world, u), dot(world, cross(u, n)));
    vec3 texel = texture(wall, uv / 10.0).rgb;
    float light = clamp(0.5 + dot(n, vec3(-0.5, 0.32, 0.5)), 0.0, 1.0);
    vec3 tint = mix(vec3(0.86, 0.72, 0.7), vec3(1.09, 0.99, 0.95), light);
    tint += vec3(0.08, 0.14, 0.12) * n.y;
    c = mix(texel * tint, vec3(1.0), 0.26 * texel.b);
    c *= 1.0 - 0.14 * exp(-world.y * 1.8);
  }
  if (n.y != 2.0) {
    if (lit && !preview) c *= texture(lightmap, atlasUV).rgb;
    else c *= 1.0 - occlusion() * vec3(0.41, 0.36, 0.29);
  }
  c *= 1.0 - ambientOcclusion();
  if (glow.a > 0.5) c = glow.rgb;
  if (preview) {
    if (dot(n, eye - world) <= 0.0) discard;
    if (glow.a < 0.5)
      c = vec3(0.12, 0.53, 1.0) * (0.56 + dot(c, vec3(0.28, 0.38, 0.14))) + 0.15 * c;
  }
  color = vec4(c, 1.0);
}`;

function program(gl, vertex, fragment) {
  const p = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(p, shader);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
  gl.useProgram(p);
  return p;
}

// Bake projected floor shadows on edits rather than on every camera move.
function floorShadow(ctx, solid, center, size) {
  const length = size * 2.8;
  const x = center[0] - length / 2, z = center[2] - length / 2;
  const scale = ctx.canvas.width / length;
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-x, -z);
  function layer(dx, dz, blur, opacity) {
    ctx.filter = `blur(${blur * scale}px)`;
    ctx.globalAlpha = opacity;
    ctx.beginPath();
    for (const { points, normal } of solid) {
      if (!dx && !dz) {
        if (normal[1] >= 0 || points.some(p => p[1] > 0.001)) continue;
      } else if (dot(normal, [-dx, 1, dz]) <= 0) continue;
      points.forEach(([x, y, z], i) => {
        if (i) ctx.lineTo(x + dx * y, z - dz * y);
        else ctx.moveTo(x + dx * y, z - dz * y);
      });
      ctx.closePath();
    }
    ctx.fill();
  }
  layer(projection[0], -projection[1], 0.58, 0.38);
  layer(0, 0, 1.15, 0.3);
  layer(0, 0, 0.16, 0.52);
  ctx.restore();
  return [x, z, length];
}

export async function renderer(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false });
  if (!gl) throw Error('WebGL 2 is required. Enable hardware acceleration in your browser.');
  const depth = program(gl, depthVertex, `#version 300 es
    void main() {}`);
  const depthBounds = gl.getUniformLocation(depth, 'lightBounds');
  const p = program(gl, vertex, fragment);
  const aoDepthProgram = program(gl, vertex, `#version 300 es
    precision highp float;
    void main() {}`);
  gl.useProgram(p);
  const location = name => gl.getUniformLocation(p, name);
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0.929, 0.941, 0.957, 1);
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  await Promise.all(['Ground', 'Wall'].map(async (name, i) => {
    const image = new Image();
    image.src = `${name}.png`;
    await image.decode();
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT,
      Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    gl.uniform1i(location(name.toLowerCase()), i);
  }));
  const shadow = document.createElement('canvas');
  shadow.width = shadow.height = 1024;
  gl.activeTexture(gl.TEXTURE2);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.uniform1i(location('shadow'), 2);
  const resolution = 1024;
  const framebuffer = gl.createFramebuffer();
  const depthMap = gl.createTexture();
  gl.activeTexture(gl.TEXTURE3);
  gl.bindTexture(gl.TEXTURE_2D, depthMap);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, resolution, resolution);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depthMap, 0);
  gl.drawBuffers([gl.NONE]);
  gl.readBuffer(gl.NONE);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
    throw Error('Cannot create the model shadow map.');
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.uniform1i(location('depthMap'), 3);
  const lightmap = gl.createTexture();
  gl.activeTexture(gl.TEXTURE4);
  gl.bindTexture(gl.TEXTURE_2D, lightmap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.uniform1i(location('lightmap'), 4);
  const aoFramebuffer = gl.createFramebuffer();
  const aoDepth = gl.createTexture();
  gl.activeTexture(gl.TEXTURE5);
  gl.bindTexture(gl.TEXTURE_2D, aoDepth);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.NONE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, aoFramebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, aoDepth, 0);
  gl.drawBuffers([gl.NONE]);
  gl.readBuffer(gl.NONE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.uniform1i(location('aoDepth'), 5);
  gl.activeTexture(gl.TEXTURE2);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  for (const i of [0, 1, 2, 3]) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, i === 3 ? 2 : i === 2 ? 4 : 3, gl.FLOAT, false, 48, i === 3 ? 40 : i * 12);
  }
  let count, previewStart, floorCount, aoWidth = 0, aoHeight = 0;
  function update(solid, center, size, elevation, preview = [], atlas) {
    const data = [];
    function fan(points, n, emission, uv) {
      const color = emission ? [1, 3, 5].map(i => parseInt(emission.slice(i, i + 2), 16) / 255).concat(1) : [0,0,0,0];
      for (let i = 2; i < points.length; i++)
        for (const j of [0, i - 1, i]) data.push(...points[j], ...n, ...color, ...(uv?.[j] ?? [0,0]));
    }
    fan([[-2000,-0.005,-2000], [2000,-0.005,-2000], [2000,-0.005,2000], [-2000,-0.005,2000]], [0,2,0]);
    floorCount = data.length / 12;
    solid.forEach(({ points, normal, emission }, i) => fan(points, normal, emission, atlas?.charts[i].uv));
    previewStart = data.length / 12;
    for (const { points, normal, emission } of preview) fan(points, normal, emission);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
    count = data.length / 12;
    // The projected width is at most (1 + abs(lightShear.x)) times the model size.
    const lightBounds = [...center, size * 1.6 + 0.1];
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(0, 0, resolution, resolution);
    gl.useProgram(depth);
    gl.uniform4fv(depthBounds, lightBounds);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, floorCount, count - floorCount);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(p);
    gl.uniform4fv(location('lightBounds'), lightBounds);
    gl.uniform3fv(location('shadowBounds'), floorShadow(shadow.getContext('2d'), solid.concat(preview), center, size + elevation));
    gl.activeTexture(gl.TEXTURE2);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, shadow);
  }
  function draw({ eye, right, up, forward, focal, width, height }, lit = false) {
    if (canvas.width !== aoWidth || canvas.height !== aoHeight) {
      aoWidth = canvas.width;
      aoHeight = canvas.height;
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, aoDepth);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, aoWidth, aoHeight, 0,
        gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, aoFramebuffer);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
        throw Error('Cannot create the ambient occlusion depth buffer.');
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    gl.viewport(0, 0, aoWidth, aoHeight);
    gl.bindFramebuffer(gl.FRAMEBUFFER, aoFramebuffer);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(aoDepthProgram);
    gl.uniform3fv(gl.getUniformLocation(aoDepthProgram, 'eye'), eye);
    gl.uniform3fv(gl.getUniformLocation(aoDepthProgram, 'right'), right);
    gl.uniform3fv(gl.getUniformLocation(aoDepthProgram, 'up'), up);
    gl.uniform3fv(gl.getUniformLocation(aoDepthProgram, 'forward'), forward);
    gl.uniform2f(gl.getUniformLocation(aoDepthProgram, 'scale'), 2 * focal / width, 2 * focal / height);
    gl.drawArrays(gl.TRIANGLES, 0, count);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(p);
    gl.uniform3fv(location('eye'), eye);
    gl.uniform3fv(location('right'), right);
    gl.uniform3fv(location('up'), up);
    gl.uniform3fv(location('forward'), forward);
    gl.uniform2f(location('scale'), 2 * focal / width, 2 * focal / height);
    gl.uniform1i(location('lit'), lit);
    gl.uniform1i(location('preview'), 0);
    gl.drawArrays(gl.TRIANGLES, 0, previewStart);
    if (previewStart < count) {
      gl.uniform1i(location('preview'), 1);
      gl.drawArrays(gl.TRIANGLES, previewStart, count - previewStart);
    }
  }
  function uploadLightmap({ atlas, pixels }) {
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, lightmap);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, atlas.size, atlas.size, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    const error = gl.getError();
    gl.activeTexture(gl.TEXTURE2);
    if (error !== gl.NO_ERROR) throw Error(`WebGL lightmap upload failed (${error}).`);
  }
  return { update, draw, uploadLightmap, textureLimit: gl.getParameter(gl.MAX_TEXTURE_SIZE) };
}
