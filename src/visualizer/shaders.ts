/** Most lights the shaders evaluate at once; the brightest held keys win. */
export const MAX_LIGHTS = 16;

const NOISE = /* glsl */ `
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; }
  return s;
}`;

// ---- Notes -----------------------------------------------------------------
// Everything on the note wall uses wall coordinates in px: x across, y up from the keys.

export const NOTE_VERT = /* glsl */ `
attribute vec4 iRect;   // center x, bottom y, width, height
attribute vec4 iColor;  // rgb, alpha
attribute vec4 iMisc;   // seed, fade toward top, held, unused
varying vec2 vP; varying vec2 vHalf; varying vec4 vColor; varying vec4 vMisc; varying float vY;
void main() {
  vHalf = iRect.zw * 0.5;
  vP = position.xy * (iRect.zw + 4.0);
  vColor = iColor; vMisc = iMisc;
  vec3 p = vec3(iRect.x + vP.x, iRect.y + vHalf.y + vP.y, 0.0);
  vY = p.y;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

export const NOTE_FRAG = /* glsl */ `
uniform float uTime, uRadius, uFill, uOutline, uFar, uGlowPass, uKeyW;
uniform int uMaterial;
uniform bool uInner;
varying vec2 vP; varying vec2 vHalf; varying vec4 vColor; varying vec4 vMisc; varying float vY;
${NOISE}
void main() {
  if (vY < 0.0) discard;
  float r = min(vHalf.x, vHalf.y) * uRadius;
  vec2 q = abs(vP) - vHalf + r;
  float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  float aa = max(fwidth(sd), 1e-4);
  float cover = clamp(0.5 - sd / aa, 0.0, 1.0);
  if (cover <= 0.0) discard;

  // Rounded bevel: a fake height field gives each bar a real surface to light.
  vec2 g = (q.x > 0.0 && q.y > 0.0) ? normalize(q) : (q.x > q.y ? vec2(1, 0) : vec2(0, 1));
  float bevel = min(vHalf.x, vHalf.y) * (uMaterial == 1 ? 0.55 : 0.95);
  float b = clamp(-sd / bevel, 0.0, 1.0);
  vec3 n = normalize(vec3(g * sign(vP) * (1.0 - b), sqrt(max(1.0 - (1.0 - b) * (1.0 - b), 0.02))));
  float up = clamp(vP.y / (2.0 * vHalf.y) + 0.5, 0.0, 1.0);

  vec3 c = vColor.rgb;
  vec3 emit = c;       // light the body gives off
  float body = uFill;  // how much it covers what's behind
  float spec = pow(max(dot(n, normalize(vec3(-0.45, 0.55, 0.75))), 0.0), 40.0);

  if (uMaterial == 0) {
    emit = c;
  } else if (uMaterial == 1) {
    float ndl = max(dot(n, normalize(vec3(-0.35, 0.5, 0.8))), 0.0);
    emit = c * (0.25 + 0.95 * ndl) + vec3(0.55) * spec;
  } else if (uMaterial == 2) {
    float rim = pow(1.0 - n.z, 1.6);
    float streak = smoothstep(0.16, 0.0, abs(vP.x / vHalf.x + 0.48)) * smoothstep(0.0, 0.25, b);
    float depth = mix(0.75, 0.3, up);
    emit = c * (depth + 1.5 * rim) + mix(c, vec3(1.0), 0.6) * (0.35 * streak) + vec3(0.9) * spec;
    body = mix(uFill * 0.75, 1.0, rim * 0.8);
  } else if (uMaterial == 3) {
    float tube = pow(n.z, 3.0);
    emit = c * (0.35 + 0.75 * tube) + mix(c, vec3(1.0), 0.55) * pow(n.z, 22.0) * 0.6;
    body = mix(uFill, 1.0, tube);
  } else {
    vec2 uv = vec2(vP.x / uKeyW * 1.4 + vMisc.x * 17.0, vP.y / uKeyW * 0.55 - uTime * 1.6);
    float w = fbm(uv + fbm(uv * 1.7 + uTime * 0.35) * 1.6);
    float vein = pow(1.0 - abs(w * 2.0 - 0.95), 9.0);
    emit = c * (0.25 + 1.3 * w * w) + mix(c, vec3(1.0, 0.95, 0.85), 0.55) * vein * 1.3;
    body = mix(uFill * 0.8, 1.0, vein);
  }

  // Bars get hotter as they touch the key that is sounding them.
  float heat = vMisc.z * exp(-vY / (uKeyW * 2.2));
  emit += mix(c, vec3(1.0), 0.35) * heat * 0.9;

  float fade = vColor.a * mix(1.0, mix(1.0, 0.06, up), vMisc.y);
  fade *= 1.0 - smoothstep(uFar * 0.72, uFar, vY);

  vec3 rgb = emit * body;
  float a = body;
  if (uOutline > 0.0) {
    float line = smoothstep(-uOutline - aa, -uOutline + aa, sd);
    rgb = mix(rgb, mix(c, vec3(1.0), 0.12) * 1.25, line);
    a = mix(a, 1.0, line);
  }
  if (uInner && uMaterial == 0) {
    float d = abs(sd + uOutline + 3.0);
    float hi = clamp(1.2 - d / aa, 0.0, 1.0) * 0.5;
    rgb = mix(rgb, mix(c, vec3(1.0), 0.55), hi);
    a = mix(a, 1.0, hi);
  }
  // The glow pass wants the whole bar luminous even when it is nearly transparent.
  if (uGlowPass > 0.5) { rgb = max(rgb, c * 0.55); a = 1.0; }
  gl_FragColor = vec4(rgb, a) * (cover * fade);
}`;

// ---- Melody chain ----------------------------------------------------------

export const LINE_VERT = /* glsl */ `
attribute vec4 iEnds;   // x1, y1, x2, y2
attribute vec4 iColA; attribute vec4 iColB;
uniform float uWidth;
varying vec4 vColor; varying float vSide; varying float vY;
void main() {
  vec2 a = iEnds.xy, d = iEnds.zw - iEnds.xy;
  vec2 dir = d / max(length(d), 0.001);
  float half_ = uWidth * 0.5 + 1.0;
  float t = position.x + 0.5;
  vec2 p = a + d * t + vec2(-dir.y, dir.x) * position.y * 2.0 * half_;
  vColor = mix(iColA, iColB, t); vSide = position.y * 2.0 * half_; vY = p.y;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
}`;

export const LINE_FRAG = /* glsl */ `
uniform float uWidth, uFar;
varying vec4 vColor; varying float vSide; varying float vY;
void main() {
  if (vY < 0.0) discard;
  float a = clamp(uWidth * 0.5 + 0.5 - abs(vSide), 0.0, 1.0) * vColor.a * (1.0 - smoothstep(uFar * 0.72, uFar, vY));
  gl_FragColor = vec4(vColor.rgb * a, a);
}`;

// ---- Ripples and hit flares ------------------------------------------------

export const SPRITE_VERT = /* glsl */ `
attribute vec4 iPos;    // x, y, half width, half height
attribute vec4 iColor;  // rgb, alpha
attribute vec2 iInfo;   // kind (0 ripple, 1 flare), ring thickness or seed
varying vec2 vUv; varying vec4 vColor; varying vec2 vInfo; varying vec2 vSize;
void main() {
  vUv = position.xy * 2.0; vColor = iColor; vInfo = iInfo; vSize = iPos.zw;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(iPos.xy + vUv * iPos.zw, 2.0, 1.0);
}`;

export const SPRITE_FRAG = /* glsl */ `
uniform float uTime;
varying vec2 vUv; varying vec4 vColor; varying vec2 vInfo; varying vec2 vSize;
void main() {
  if (vInfo.x < 0.5) {
    float d = (1.0 - length(vUv)) * vSize.y;
    float ring = smoothstep(0.0, 1.0, d) * smoothstep(vInfo.y + 1.0, vInfo.y * 0.4, d);
    gl_FragColor = vec4(vColor.rgb * ring * vColor.a, ring * vColor.a);
    return;
  }
  float r = length(vUv);
  float edge = smoothstep(1.0, 0.55, r);
  float ang = atan(vUv.y, vUv.x);
  float core = exp(-r * r * 90.0) * 1.6 + 0.035 / (r * r * 14.0 + 0.05);
  float streak = exp(-abs(vUv.y) * 60.0) * exp(-abs(vUv.x) * 4.0) * 0.9;
  float rays = pow(max(0.0, sin(ang * 7.0 + vInfo.y * 20.0 + uTime * 0.7) * sin(ang * 4.0 - uTime * 0.5)), 6.0) * exp(-r * 5.0) * 0.9;
  float flicker = 0.9 + 0.1 * sin(uTime * 31.0 + vInfo.y * 40.0);
  float k = (core + streak + rays) * edge * flicker * vColor.a;
  gl_FragColor = vec4(mix(vColor.rgb, vec3(1.0), clamp(core * 0.45, 0.0, 0.85)) * k, 0.0);
}`;

// ---- Particles -------------------------------------------------------------
// Motion is a closed-form function of age, so the GPU simulates them all and a
// video rendered frame by frame gets exactly the same physics as the screen.

export const PARTICLE_VERT = /* glsl */ `
attribute vec4 iStart;  // xyz, birth time
attribute vec4 iVel;    // xyz, lifetime
attribute vec4 iTint;   // rgb, size
attribute float iSeed;
uniform float uTime, uGravity, uTurbulence, uUnit;
uniform int uType;
varying vec2 vUv; varying vec3 vColor; varying float vK; varying float vSeed;
vec3 at(float t) {
  const float drag = 1.5;
  vec3 p = iStart.xyz + iVel.xyz * (1.0 - exp(-drag * t)) / drag;
  p.y -= 0.5 * uGravity * t * t;
  float s = iSeed * 6.2831;
  float amp = uTurbulence * uUnit * (1.0 - exp(-t * 1.6));
  p.x += amp * (sin(t * 2.1 + s) + 0.6 * sin(t * 4.7 + s * 3.0 + p.y / uUnit * 0.35));
  p.y += amp * 0.5 * sin(t * 2.9 + s * 2.0);
  p.z += amp * 0.6 * sin(t * 2.4 + s * 5.0);
  return p;
}
void main() {
  float t = uTime - iStart.w;
  float k = t / iVel.w;
  if (iVel.w <= 0.0 || t < 0.0 || k >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vK = k; vSeed = iSeed; vColor = iTint.rgb; vUv = position.xy * 2.0;
  vec4 mv = modelViewMatrix * vec4(at(t), 1.0);
  float size = iTint.w;
  if (uType == 3) size *= 4.0 + 9.0 * k;
  if (uType == 4) size *= 1.8;
  if (uType == 1) {
    vec4 before = modelViewMatrix * vec4(at(max(0.0, t - 0.028)), 1.0);
    vec2 d = mv.xy - before.xy;
    float len = length(d);
    vec2 dir = len > 0.01 ? d / len : vec2(0.0, 1.0);
    float s = size * (1.0 - 0.6 * k);
    mv.xy += dir * position.y * (len + 2.0 * s) + vec2(-dir.y, dir.x) * position.x * 1.6 * s;
  } else {
    float a = uType == 2 ? iSeed * 6.28 + t * (iSeed - 0.5) * 3.0 : 0.0;
    mv.xy += mat2(cos(a), sin(a), -sin(a), cos(a)) * position.xy * 2.0 * size * (uType == 2 ? 2.6 : 1.6);
  }
  gl_Position = projectionMatrix * mv;
}`;

export const PARTICLE_FRAG = /* glsl */ `
uniform int uType;
uniform float uTime;
varying vec2 vUv; varying vec3 vColor; varying float vK; varying float vSeed;
${NOISE}
void main() {
  float r = length(vUv);
  float life = smoothstep(0.0, 0.08, vK) * (1.0 - vK) * (1.0 - vK * 0.3);
  vec3 c = vColor; float a = 0.0; float solid = 0.0;
  if (uType == 0) {
    a = exp(-r * r * 5.0) * smoothstep(1.0, 0.7, r) * life * 1.4;
    c = mix(c, vec3(1.0), exp(-r * r * 18.0) * 0.6);
  } else if (uType == 1) {
    a = exp(-vUv.x * vUv.x * 5.0) * smoothstep(1.0, 0.2, abs(vUv.y)) * life * 2.6;
    // Sparks cool as they age: white hot, then their color, then a dull red.
    c = mix(mix(vec3(1.0, 0.95, 0.85), c, smoothstep(0.0, 0.25, vK)), c * vec3(0.9, 0.35, 0.25), smoothstep(0.55, 1.0, vK));
  } else if (uType == 2) {
    vec2 q = abs(vUv);
    float s = exp(-q.x * 14.0) * exp(-q.y * 2.6) + exp(-q.y * 14.0) * exp(-q.x * 2.6) + exp(-r * r * 26.0);
    a = s * smoothstep(1.0, 0.6, r) * life * 1.5 * (0.7 + 0.3 * sin(uTime * 9.0 + vSeed * 50.0));
    c = mix(c, vec3(1.0), 0.35);
  } else if (uType == 3) {
    float n = fbm(vUv * 1.6 + vSeed * 30.0 + vec2(0.0, -uTime * 0.25));
    a = smoothstep(1.0, 0.0, r) * smoothstep(0.25, 0.8, n) * sin(3.1416 * clamp(vK, 0.0, 1.0)) * 0.16;
  } else {
    float rim = smoothstep(0.62, 0.92, r) * smoothstep(1.0, 0.94, r);
    float glint = exp(-dot(vUv - vec2(-0.4, 0.45), vUv - vec2(-0.4, 0.45)) * 45.0);
    a = (rim * 0.9 + 0.05 * step(r, 0.95) + glint * 1.3) * smoothstep(0.0, 0.1, vK) * smoothstep(1.0, 0.85, vK);
    c = mix(c, vec3(1.0), glint * 0.8);
  }
  gl_FragColor = vec4(c * a, solid);
}`;

// ---- Light falling on the note wall ----------------------------------------

export const WALL_VERT = /* glsl */ `
uniform vec2 uSize;
varying vec2 vB;
void main() { vB = vec2(position.x, position.y + 0.5) * uSize; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

export const WALL_FRAG = /* glsl */ `
uniform vec4 uLights[${MAX_LIGHTS}];
uniform vec3 uLightColors[${MAX_LIGHTS}];
uniform int uLightCount;
uniform float uTime, uKeyW, uFar, uSpill, uBeams, uHaze, uGuides, uOctave, uFirstC;
varying vec2 vB;
${NOISE}
void main() {
  vec2 p = vB / uKeyW;
  float n = 0.0;
  if (uHaze > 0.0 && uLightCount > 0) {
    vec2 q = p * vec2(0.22, 0.13) + vec2(uTime * 0.03, -uTime * 0.22);
    n = smoothstep(0.32, 0.85, fbm(q + 1.3 * fbm(q * 1.4 + vec2(-uTime * 0.05, uTime * 0.04))));
  }
  vec3 col = vec3(0.0);
  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    if (i >= uLightCount) break;
    float dx = p.x - uLights[i].x / uKeyW;
    float dx2 = dx * dx, y = max(p.y, 0.0);
    float pool = 0.16 / (1.0 + dx2 * 0.5 + y * y * 0.22);
    float beam = exp(-dx2 * 2.2 / (1.0 + y * 0.12)) * exp(-y * 0.11) * 0.42;
    float smoke = exp(-dx2 / (2.5 + y * 1.6)) * exp(-y * 0.1) * n * 0.75;
    col += uLightColors[i] * uLights[i].w * (pool * uSpill + beam * uBeams + smoke * uHaze);
  }
  if (uGuides > 0.0) {
    float g = abs(fract((vB.x - uFirstC) / uOctave + 0.5) - 0.5) * uOctave;
    col += vec3(uGuides) * clamp(1.0 - g / max(fwidth(vB.x), 0.5), 0.0, 1.0);
  }
  gl_FragColor = vec4(col * (1.0 - smoothstep(uFar * 0.6, uFar, vB.y)), 0.0);
}`;

// ---- Backdrop --------------------------------------------------------------

export const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 1.0, 1.0); }`;

export const BACKDROP_FRAG = /* glsl */ `
uniform vec3 uColorA, uColorB;
uniform int uStyle;
uniform float uTime, uAspect, uImageAspect, uDim;
uniform sampler2D uImage;
varying vec2 vUv;
${NOISE}
void main() {
  vec3 c = uColorA;
  vec2 p = vec2((vUv.x - 0.5) * uAspect, vUv.y);
  if (uStyle == 1) {
    c = mix(uColorB, uColorA, smoothstep(0.0, 1.0, vUv.y));
  } else if (uStyle == 2) {
    float spot = exp(-dot(p - vec2(0.0, 0.62), (p - vec2(0.0, 0.62)) * vec2(1.6, 2.6)));
    float mist = 0.75 + 0.5 * fbm(p * 2.2 + vec2(uTime * 0.02, uTime * 0.012));
    c = mix(uColorA, uColorB, spot * mist);
  } else if (uStyle == 3) {
    c = mix(uColorB, uColorA, smoothstep(0.0, 0.8, vUv.y));
    for (int i = 0; i < 2; i++) {
      vec2 g = p * (i == 0 ? 42.0 : 85.0), id = floor(g);
      float h = hash(id + float(i) * 19.0);
      vec2 o = vec2(hash(id + 3.1), hash(id + 7.7)) * 0.7 + 0.15;
      float tw = 0.6 + 0.4 * sin(uTime * (0.6 + h * 2.0) + h * 60.0);
      c += vec3(0.8, 0.88, 1.0) * step(0.86, h) * smoothstep(0.09, 0.0, length(fract(g) - o)) * tw * (i == 0 ? 0.8 : 0.35);
    }
  } else if (uStyle == 4) {
    vec2 s = uAspect > uImageAspect ? vec2(1.0, uImageAspect / uAspect) : vec2(uAspect / uImageAspect, 1.0);
    c = texture2D(uImage, (vUv - 0.5) * s + 0.5).rgb * (1.0 - uDim);
  }
  gl_FragColor = vec4(c, 1.0);
}`;

// ---- Key lighting, spliced into three's physical material ------------------

export const KEY_FRAG_HEAD = /* glsl */ `
uniform vec4 uLights[${MAX_LIGHTS}];
uniform vec3 uLightColors[${MAX_LIGHTS}];
uniform int uLightCount;
uniform float uKeyLight, uKeyW, uKeyLen, uReflect;
uniform vec3 uTint; uniform float uTintAmount;
uniform sampler2D uGlowMap; uniform mat4 uProj; uniform vec3 uWallPoint, uWallNormal, uWallUp;
varying vec3 vKeyPos;`;

export const KEY_FRAG_BODY = /* glsl */ `
{
  vec3 P = -vViewPosition, V = normalize(vViewPosition);
  float along = clamp(-vKeyPos.y / uKeyLen, 0.0, 1.0);
  // Contact shade where the keys disappear under the fallboard.
  outgoingLight *= mix(0.35, 1.0, smoothstep(0.0, 0.16, along));
  if (uTintAmount > 0.0) {
    float lum = dot(outgoingLight, vec3(0.3, 0.5, 0.2));
    vec3 lit = uTint * (0.22 + 0.7 * exp(-along * 2.6)) + uTint * min(lum, 0.6) * 0.45;
    outgoingLight = mix(outgoingLight, lit, uTintAmount * 0.85);
  }
  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    if (i >= uLightCount) break;
    vec3 d = (viewMatrix * vec4(uLights[i].xyz, 1.0)).xyz - P;
    vec3 L = normalize(d);
    float fall = uLights[i].w / (1.0 + dot(d, d) / (uKeyW * uKeyW * 5.0));
    float nl = max(dot(normal, L), 0.0) * 0.9 + 0.1;
    float sp = pow(max(dot(normal, normalize(L + V)), 0.0), 60.0);
    outgoingLight += uLightColors[i] * fall * uKeyLight * (diffuseColor.rgb * nl * 1.9 + sp * 1.4);
  }
  // Follow the mirrored view ray to the note wall and pick up what's glowing there.
  if (uReflect > 0.0) {
    vec3 R = reflect(-V, normal);
    float down = dot(R, uWallNormal);
    float s = dot(uWallPoint - P, uWallNormal) / down;
    if (abs(down) > 0.02 && s > 0.0) {
      vec3 H = P + R * s;
      vec4 c = uProj * vec4(H, 1.0);
      vec2 uv = c.xy / c.w * 0.5 + 0.5;
      float ok = step(0.0, dot(H - uWallPoint, uWallUp)) * step(0.0, uv.x) * step(uv.x, 1.0) * smoothstep(1.0, 0.8, uv.y);
      float fres = 0.22 + 0.78 * pow(1.0 - max(dot(normal, V), 0.0), 4.0);
      outgoingLight += texture2D(uGlowMap, uv).rgb * ok * fres * uReflect;
    }
  }
}
#include <opaque_fragment>`;

// ---- Bloom and finishing ---------------------------------------------------

export const DOWN_FRAG = /* glsl */ `
uniform sampler2D uTex; uniform vec2 uTexel; varying vec2 vUv;
vec3 s(float x, float y) { return texture2D(uTex, vUv + vec2(x, y) * uTexel).rgb; }
void main() {
  vec3 c = s(0.0, 0.0) * 0.125;
  c += (s(-2.0, 2.0) + s(2.0, 2.0) + s(-2.0, -2.0) + s(2.0, -2.0)) * 0.03125;
  c += (s(0.0, 2.0) + s(-2.0, 0.0) + s(2.0, 0.0) + s(0.0, -2.0)) * 0.0625;
  c += (s(-1.0, 1.0) + s(1.0, 1.0) + s(-1.0, -1.0) + s(1.0, -1.0)) * 0.125;
  gl_FragColor = vec4(c, 1.0);
}`;

export const UP_FRAG = /* glsl */ `
uniform sampler2D uTex, uBase; uniform vec2 uTexel; uniform float uSpread; varying vec2 vUv;
vec3 s(float x, float y) { return texture2D(uTex, vUv + vec2(x, y) * uTexel).rgb; }
void main() {
  vec3 c = s(0.0, 0.0) * 4.0 + (s(-1.0, 0.0) + s(1.0, 0.0) + s(0.0, -1.0) + s(0.0, 1.0)) * 2.0
    + s(-1.0, -1.0) + s(1.0, -1.0) + s(-1.0, 1.0) + s(1.0, 1.0);
  gl_FragColor = vec4(mix(texture2D(uBase, vUv).rgb, c / 16.0, uSpread), 1.0);
}`;

export const FINISH_FRAG = /* glsl */ `
uniform sampler2D uScene, uBloom;
uniform float uGlow, uExposure, uVignette, uGrain, uTime;
varying vec2 vUv;
float rnd(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  vec3 c = (texture2D(uScene, vUv).rgb + texture2D(uBloom, vUv).rgb * uGlow) * uExposure;
  vec2 d = vUv - 0.5;
  c *= 1.0 - uVignette * smoothstep(0.15, 0.75, dot(d, d) * 1.6);
  // Soft shoulder: colors stay exact below 0.7, and hot cores roll off toward white like film.
  vec3 over = max(c - 0.7, 0.0);
  float spillover = dot(over, vec3(0.33));
  c = min(c, 0.7) + 0.3 * (1.0 - exp(-(over + spillover * 0.25) / 0.3));
  c = mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  // Even with grain off, one level of noise keeps dark gradients from banding in the video.
  float noise = rnd(gl_FragCoord.xy + fract(uTime * 7.13) * 411.0) - 0.5;
  c += noise * (1.0 / 255.0 + uGrain * 0.11 * (1.0 - 0.6 * dot(c, vec3(0.33))));
  gl_FragColor = vec4(c, 1.0);
}`;
