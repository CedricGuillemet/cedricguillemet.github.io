'use strict';
// GLSL ES 3.00 sources. All positions are virtual pixels, y down.
const VS = `#version 300 es
uniform vec4 uRect; uniform vec2 uRes; out vec2 p; out vec2 q;
void main(){ q = vec2(gl_VertexID & 1, gl_VertexID >> 1); p = uRect.xy + q * uRect.zw; gl_Position = vec4(p / uRes * vec2(2., -2.) + vec2(-1., 1.), 0., 1.); }`;
const HEAD = `#version 300 es
precision highp float; precision highp int; in vec2 p; in vec2 q; out vec4 o; uniform float uT;
const float TAU = 6.2831853;
float hash(vec2 v){ return fract(sin(dot(v, vec2(127.1, 311.7))) * 43758.5453); }
float bayer(vec2 v){ ivec2 i = ivec2(v) & 3; int m[16] = int[16](0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5); return (float(m[i.y * 4 + i.x]) + .5) / 16.; }
mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
`;
const FS = {
  // painted table + coloured light + a live demo effect in the middle of the playfield
  table: HEAD + `uniform sampler2D uTex, uLight, uText; uniform int uFx; uniform float uMix, uAmb; uniform vec3 uFlash;
float noise(vec2 v){ vec2 i = floor(v), f = fract(v); f = f*f*(3.-2.*f); return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
vec3 rainbow(float h){ return .5 + .5 * cos(TAU * (h + vec3(0., .33, .67))); }
vec3 boingBall(vec2 c, float r, float spin, vec3 bg){ float d = length(c); if (d > r) return bg; vec3 n = vec3(c / r, 0.); n.z = sqrt(1. - dot(n.xy, n.xy)); n.xy = rot(.3) * n.xy; float lo = atan(n.x, n.z) / TAU * 16. + spin, la = asin(clamp(n.y, -1., 1.)) / TAU * 16.; return (mod(floor(lo) + floor(la), 2.) < 1. ? vec3(1., .08, .1) : vec3(1.)) * (.45 + .6 * max(0., dot(n, vec3(-.4, -.6, .69)))); }
vec3 fx(vec2 c){
  float t = uT, r = length(c), a = atan(c.y, c.x);
  if (uFx == 1) { vec2 g = abs(fract((c + vec2(0., 4.)) / 16.) - .5); vec3 b = vec3(.16, .15, .2); if (max(g.x, g.y) > .44) b = vec3(.6, .1, .7); float x = abs(fract(t * .22) * 2. - 1.) * 110. - 55., y = 34. - abs(sin(t * 2.6)) * 74.; vec2 d = c - vec2(x, y); if (length(d - vec2(9., 7.)) < 34.) b *= .45; return boingBall(d, 34., t * 5. * sign(fract(t * .22) - .5), b); }
  if (uFx == 2) { vec2 u = rot(t * .9) * c * (1.1 + .8 * sin(t * .7)) + vec2(sin(t) * 40., t * 20.); vec2 k = floor(u / 16.); float ck = mod(k.x + k.y, 2.); vec2 f = fract(u / 16.) - .5; vec3 b = ck < 1. ? vec3(1., .65, .1) : vec3(.35, .05, .5); if (length(f) < .28) b = ck < 1. ? vec3(.8, .1, .2) : vec3(1., .85, .4); return b; }
  if (uFx == 3) { float y = (c.y + 95.) / 190., n = noise(vec2(c.x * .05, c.y * .045 + t * 3.)) * .6 + noise(vec2(c.x * .11, c.y * .09 + t * 5.)) * .4; float h = clamp(n * 1.1 + y * 1.15 - .72, 0., 1.); h = floor(h * 10.) / 10.; return clamp(vec3(h * 2.6, h * 2.6 - .8, h * 3. - 2.), 0., 1.); }
  if (uFx == 4) { vec3 b = vec3(.02, .03, .12); float z = -9.; for (int i = 0; i < 18; i++) { float k = float(i) / 18. * TAU; vec3 v = vec3(cos(k * 2.), sin(k * 3.), sin(k)) * 58.; v.xz = rot(t) * v.xz; v.yz = rot(t * .7) * v.yz; float s = 200. / (200. + v.z); vec2 d = c - v.xy * s; float R = 9. * s, l = length(d) / R; if (l < 1. && -v.z > z * 100.) { z = -v.z / 100.; vec3 n = vec3(d / R, sqrt(1. - l * l)); float f = max(0., dot(n, vec3(-.5, -.6, .62))); b = mix(vec3(.05, .15, .6), i % 2 == 0 ? vec3(.5, .9, 1.) : vec3(1., .5, .7), f) + step(.93, f); } } return b; }
  if (uFx == 5) { vec3 b = vec3(.03, .02, .1), ro = vec3(c / 62., -3.), rd = vec3(0., 0., 1.); ro.xz = rot(t) * ro.xz; rd.xz = rot(t) * rd.xz; ro.yz = rot(t * .8) * ro.yz; rd.yz = rot(t * .8) * rd.yz; ro.xy = rot(t * .5) * ro.xy; rd.xy = rot(t * .5) * rd.xy; vec3 m = 1. / rd, n = m * ro, k = abs(m) * .85, t1 = -n - k, t2 = -n + k; float N = max(max(t1.x, t1.y), t1.z), F = min(min(t2.x, t2.y), t2.z); if (N < F) { for (int i = 0; i < 2; i++) { vec3 h = ro + rd * (i == 0 ? F : N), ab = abs(h); vec2 u = ab.x > ab.y && ab.x > ab.z ? h.yz : ab.y > ab.z ? h.xz : h.xy; bool tri = u.x * u.y > 0. != (abs(u.x) > abs(u.y)); vec3 cc = tri ? vec3(.2, 1., .85) : vec3(.95, .95, 1.); b = mix(b, cc, i == 0 ? .35 : .45); if (max(abs(u.x), abs(u.y)) > .81) b += .3; } } return b; }
  if (uFx == 6) { vec3 b = vec3(.02, .0, .08); for (int i = 0; i < 7; i++) { float y = sin(t * 1.6 + float(i) * .55) * 72., d = abs(c.y - y) / 8.; if (d < 1.) b = rainbow(float(i) / 7.) * (1. - floor(d * 5.) / 5.) * 1.2; } return b; }
  if (uFx == 7) { float z = 900. / (r + 2.), u = a / TAU * 16. + t; bool k = mod(floor(u) + floor(z * .12 + t * 5.), 2.) < 1.; return (k ? vec3(.75, .35, 1.) : vec3(.15, .05, .4)) * clamp(r / 60., .05, 1.2); }
  if (uFx == 8) { vec3 b = mix(vec3(.0, .05, .25), vec3(.35, .0, .35), floor((c.y + 90.) / 12.) / 15.); for (int i = 0; i < 3; i++) { float x = c.x + t * (70. + float(i) * 25.) + float(i) * 300., y = c.y - float(i - 1) * 46. - sin(c.x * .04 + t * 3. + float(i)) * 14.; ivec2 k = ivec2(mod(x * .5, float(textureSize(uText, 0).x)), floor(y * .5) + 7.); if (k.y >= 0 && k.y < 14 && texelFetch(uText, k, 0).r > .5) b = rainbow(y * .03 + t * .4) * .5 + .5; } return b; }
  if (uFx == 9) { float v = sin(c.x * .045 + t) + sin(c.y * .05 - t * 1.3) + sin((c.x + c.y) * .035 + t * .7) + sin(length(c + vec2(sin(t) * 40., cos(t * .8) * 40.)) * .07); return rainbow(floor(v * 6.) / 24. + t * .1); }
  if (uFx == 10) { vec3 b = vec3(.0, .05, .02); vec2 u = c + vec2(sin(t * 1.5) * 18., t * 8.), k = floor(u / 26.), f = floor((fract(u / 26.) - .5) * 13.); f.x = abs(f.x + (f.x < 0. ? 1. : 0.)); int rows[8] = int[8](4, 2, 7, 13, 31, 23, 20, 8); int y = int(f.y) + 4; if (y >= 0 && y < 8 && f.x < 5. && (rows[y] >> int(f.x) & 1) == 1) b = mod(k.x + k.y, 2.) < 1. ? vec3(.5, 1., .3) : vec3(1., .9, .3); return b; }
  if (uFx == 11) { vec3 b = vec3(.01, .01, .06); for (int i = 0; i < 4; i++) { float k = float(i), z = fract(k * .25 + t * .45), s = mix(9., .6, z); vec2 g = floor(c * s * .12), f = fract(c * s * .12) - .5; float h = hash(g + k * 17.); if (h > .6 && length(f) < .16 + .22 * (1. - z)) b += mix(vec3(.4, .5, 1.), vec3(1.), z) * (.3 + z); } return b + vec3(.1, .2, .7) * exp(-r * .05); }
  if (uFx == 12) { vec2 u = vec2(sin(t * .9), cos(t * 1.1)) * 38., v = vec2(sin(t * 1.2 + 2.), cos(t * .7)) * 38.; bool k = (mod(length(c - u), 12.) < 6.) != (mod(length(c - v), 12.) < 6.); return k ? vec3(.85, .9, 1.) : vec3(.1, .1, .45); }
  float s = 0.; vec3 b = vec3(.03, .02, .08); for (int i = 0; i < 5; i++) { float k = float(i), w = -1.57 + sin(t * (1. + k * .3) + k) * .9; vec2 g = c - vec2((k - 2.) * 34., 95.); float d = abs(mod(atan(g.y, g.x) - w + 3.14159, TAU) - 3.14159); b += rainbow(k * .2 + t * .2) * step(d, .13) * .8; } return b;
}
void main(){
  vec4 b = texelFetch(uTex, ivec2(p), 0); vec3 c = b.rgb; vec2 m = floor(p / 2.) * 2. + 1. - vec2(152., 334.);
  if (uFx > 0 && b.a > .9) { float k = 1. - smoothstep(72., 112., length(m * vec2(.86, .9))); if (k * uMix > bayer(p / 2.)) c = mix(c, fx(m), .84) * .86; }
  vec3 l = texture(uLight, vec2(p.x / 320., 1. - p.y / 520.)).rgb;
  o = vec4(c * (uAmb + l * 1.7) + l * l * .1 + uFlash * c, 1.);
}`,
  glow: HEAD + `uniform vec3 uCol; void main(){ float d = length(q - .5) * 2.; float k = max(0., 1. - d); o = vec4(uCol * k * k, 1.); }`,
  tex: HEAD + `uniform sampler2D uTex, uLight; uniform vec4 uSrc, uTint; uniform float uLit; void main(){ vec4 c = texelFetch(uTex, ivec2(floor(uSrc.xy + q * uSrc.zw)), 0); vec3 l = texture(uLight, vec2(p.x / 320., 1. - p.y / 520.)).rgb; c *= uTint; if (uLit > 0.) c.rgb *= uLit + l * 1.4; o = c; }`,
  sphere: HEAD + `uniform sampler2D uLight; uniform vec3 uS; uniform int uKind; uniform mat3 uRot; uniform vec3 uCol; uniform float uGlow;
void main(){ vec2 d = (floor(p) + .5 - uS.xy) / uS.z; float r = dot(d, d); if (r > 1.) discard; vec3 n = vec3(d, sqrt(1. - r)), l = texture(uLight, vec2(uS.x / 320., 1. - uS.y / 520.)).rgb, c; float f = max(0., dot(n, normalize(vec3(-.5, -.7, .6)))), sp = step(.955, f);
  if (uKind == 0) { float h = -n.y + n.x * .15; c = h > .55 ? vec3(.55, .65, .95) : h > .15 ? vec3(.88, .93, 1.) : h > -.05 ? vec3(.35, .38, .62) : h > -.45 ? vec3(.22, .16, .42) : vec3(.5, .45, .8); c *= .62 + .5 * n.z; c += l * .35; }
  else if (uKind == 1) { vec3 b = uRot * n; float u = floor((atan(b.y, b.x) / TAU + .5) * 6.), v = floor((asin(clamp(b.z, -1., 1.)) / 3.14159 + .5) * 4.); c = (mod(u + v, 2.) < 1. ? vec3(.95, .1, .12) : vec3(1.)) * (.45 + .65 * f) + l * .2; }
  else { c = uCol * (.25 + .75 * floor(f * 5.) / 4.) + uGlow * (.35 + uCol * .5); if (r > .82) c *= .4; }
  o = vec4(c + sp * .8, 1.); }`,
  flip: HEAD + `uniform vec4 uSeg; uniform vec2 uR; uniform int uShadow; void main(){ vec2 c = floor(p) + .5, d = uSeg.zw - uSeg.xy, e = c - uSeg.xy; float t = clamp(dot(e, d) / dot(d, d), 0., 1.); vec2 v = e - d * t; float R = mix(uR.x, uR.y, t), s = length(v) - R; if (s > .3) discard; if (uShadow == 1) { o = vec4(0., 0., .05, .45); return; }
  float up = -v.y / R; vec3 k = s > -.9 ? vec3(.25, .02, .08) : s > -2. ? (up > .1 ? vec3(1., .45, .45) : vec3(.8, .1, .16)) : up > .3 ? vec3(1.) : up > -.2 ? vec3(.86, .88, .98) : vec3(.62, .64, .82); if (length(e) < 2.6) k = length(e) < 1.3 ? vec3(.3, .34, .5) : vec3(.75, .8, .95); o = vec4(k, 1.); }`,
  // adds bloom and reduces the picture to a small palette with ordered dithering
  post: HEAD + `uniform sampler2D uTex, uLight; void main(){ vec3 c = texelFetch(uTex, ivec2(gl_FragCoord.xy), 0).rgb, l = texture(uLight, vec2(p.x / 320., 1. - p.y / 520.)).rgb; c += l * .16; o = vec4(floor(clamp(c, 0., 1.) * 23. + bayer(p) * .9) / 23., 1.); }`,
  // native resolution output: sharp upscale of the table, round dots for the dot matrix
  out: HEAD + `uniform sampler2D uTex, uDmd; uniform float uScale, uCrt, uCam, uView; uniform vec2 uShake;
float dots(vec2 u){ vec2 i = floor(u); if (i.x < 0. || i.y < 0. || i.x > 127. || i.y > 31.) return 0.; return texelFetch(uDmd, ivec2(i), 0).r * 255.; }
void main(){
  vec2 s = p.y < uView ? vec2(p.x, p.y + uCam) : vec2(p.x, p.y - uView + 520.); bool table = p.y < uView;
  if (table) { vec2 t = clamp(s + uShake, vec2(.5), vec2(319.5, 519.5)), f = fract(t); f = clamp(f * uScale, 0., .5) + clamp((f - 1.) * uScale + .5, 0., .5); vec2 u = (floor(t) + f) / vec2(320., 520.); vec3 c = texture(uTex, vec2(u.x, 1. - u.y)).rgb;
    if (uCrt > 0.) { float l = abs(fract(s.y) - .5) * 2.; c *= mix(1., 1.18 - .5 * l * l, step(1.9, uScale)); int k = int(gl_FragCoord.x) % 3; c *= vec3(k == 0 ? 1.1 : .94, k == 1 ? 1.1 : .94, k == 2 ? 1.1 : .94); }
    o = vec4(c, 1.); return; }
  float pitch = 2.4375; vec2 g = (s - vec2(4., 521.)) / pitch, i = floor(g), f = fract(g) - .5; vec3 amber = vec3(1., .42, .06); float w = 1. / (pitch * uScale) * .7;
  float inside = step(0., g.x) * step(g.x, 128.) * step(0., g.y) * step(g.y, 32.), v = dots(g), dt = 1. - smoothstep(.43 - w, .43 + w, length(f)), bl = 0.;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { vec2 k = vec2(x, y); bl += dots(i + k) * exp(-dot(k - f, k - f) * .75); }
  float lum = v < .5 ? .055 : v < 1.5 ? .3 : v < 2.5 ? .6 : 1.; vec3 c = inside * (amber * lum * dt + vec3(.22, .2, .1) * dt * step(2.5, v)) + amber * bl * .028 * inside;
  if (inside < .5) c = s.y < 521. ? vec3(.3, .32, .45) : vec3(.05, .05, .08); o = vec4(c, 1.); }`,
};
const FXID = { none: 0, boing: 1, roto: 2, fire: 3, vectors: 4, glenz: 5, copper: 6, tunnel: 7, scroller: 8, plasma: 9, lamers: 10, stars: 11, moire: 12, party: 13 };
