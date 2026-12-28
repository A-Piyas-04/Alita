// The Orbit: a gyroscope of machined steel around a point of light.
// One drawing for both apps. The web wraps it for WebGL, the phone for Skia, so it may only use
// what both understand: no `out` variables, no dynamic loops, no globals that change.
uniform float uPixel;    // one pixel, in units where the picture runs from -1 to 1
uniform vec3 uTurn;      // outer ring tilt, inner ring tilt, how far the marks have travelled
uniform vec2 uLean;      // towards the pointer, or the way the phone is held
uniform float uLevel;    // 0 to 1: the voice
uniform float uChase;    // 0 to 1: how much light runs round the outer ring
uniform float uGlow;     // how far the core lights up the air around it
uniform vec3 uCore;
uniform vec3 uDark;      // the steel, away from the light
uniform vec3 uLight;     // the steel, towards the light

mat3 aboutX(float a) { float s = sin(a); float c = cos(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
mat3 aboutY(float a) { float s = sin(a); float c = cos(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
mat3 aboutZ(float a) { float s = sin(a); float c = cos(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }

// Where a point is, seen from each ring.
vec3 onOuter(vec3 p) { return aboutX(uTurn.x) * (aboutZ(0.42) * p); }
vec3 onInner(vec3 p) { return aboutX(1.15) * (aboutY(uTurn.y) * (aboutZ(-0.5) * p)); }

float band(vec3 p, float radius, float thick, float high) {
  vec2 q = abs(vec2(length(p.xz) - radius, p.y)) - vec2(thick, high);
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.014;
}
float ball(vec3 p) { return length(p) - 0.24 * (1.0 + 0.34 * uLevel); }
float steel(vec3 p) {
  return min(band(onOuter(p), 0.84, 0.012, 0.055), band(onInner(p), 0.56, 0.010, 0.040));
}
float all_(vec3 p) { return min(steel(p), ball(p)); }

vec3 facing(vec3 p) {
  vec2 e = vec2(1.0, -1.0) * 0.004;
  return normalize(e.xyy * all_(p + e.xyy) + e.yyx * all_(p + e.yyx) +
                   e.yxy * all_(p + e.yxy) + e.xxx * all_(p + e.xxx));
}

// A studio: a big soft light above on the left, a strip on the right, a dark floor.
vec3 room(vec3 r) {
  float sky = smoothstep(-0.55, 0.85, r.y * 0.8 - r.x * 0.35 + r.z * 0.15);
  float strip = smoothstep(0.10, 0.0, abs(r.x - 0.55)) * smoothstep(-0.6, 0.2, r.y);
  float lamp = pow(max(dot(r, normalize(vec3(-0.45, 0.75, 0.48))), 0.0), 18.0);
  return mix(uDark, uLight, sky * 0.72) + uLight * (strip * 0.35 + lamp * 0.75);
}

vec4 orbit(vec2 xy) {
  mat3 lean = aboutX(uLean.y) * aboutY(uLean.x);
  vec3 eye = lean * vec3(xy * 0.80, 2.6);
  vec3 ray = lean * normalize(vec3(xy * 0.085, -1.0));
  float far = 0.0;
  float near = 9.0;
  float nearAt = 0.0;
  for (int i = 0; i < 56; i++) {
    float d = all_(eye + ray * far);
    if (d < near) { near = d; nearAt = far; }
    if (d < 0.0015 || far > 4.6) break;
    far += d * 0.92;
  }
  // Soft edges: whatever a ray almost touches is drawn a little.
  float cover = 1.0 - smoothstep(0.0, uPixel * 1.6 + 0.0015, near);
  vec3 color = vec3(0.0);
  if (cover > 0.0) {
    vec3 p = eye + ray * nearAt;
    vec3 n = facing(p);
    vec3 r = reflect(ray, n);
    if (ball(p) < steel(p)) {
      float front = max(dot(n, -ray), 0.0);
      float shine = pow(max(dot(r, normalize(vec3(-0.45, 0.75, 0.48))), 0.0), 26.0);
      color = uCore * (0.42 + 0.66 * front) + vec3(0.9) * shine * 0.8 + room(r) * 0.10;
    } else {
      vec3 a = onOuter(p);
      vec3 b = onInner(p);
      bool outer = band(a, 0.84, 0.012, 0.055) < band(b, 0.56, 0.010, 0.040);
      vec3 q = outer ? a : b;
      float angle = atan(q.z, q.x);
      // Brushed along the ring, with engraved marks on the outer one.
      float grain = 0.94 + 0.06 * sin(q.y * 420.0);
      float mark = 0.0;
      if (outer) {
        float step_ = abs(fract((angle + uTurn.z) * 24.0 / 6.2831853) - 0.5);
        mark = smoothstep(0.075, 0.03, step_) * smoothstep(0.052, 0.040, abs(q.y)) * smoothstep(0.03, 0.012, uPixel);
      }
      color = room(r) * grain * (1.0 - 0.62 * mark);
      float away = length(p);
      float lit = max(dot(n, -p / away), 0.0) / (0.35 + away * away * 2.2);
      color += uCore * lit * (0.75 + 0.9 * uLevel) * uGlow;
      if (outer && uChase > 0.0) {
        float tail = fract((angle - uTurn.z * 5.0) / 6.2831853);
        color += uCore * pow(tail, 5.0) * uChase * 1.15;
      }
    }
  }
  float air = exp(-length(xy) * (5.2 - 1.8 * uLevel)) * uGlow * 0.55 * smoothstep(1.0, 0.55, length(xy));
  float shown = cover + (1.0 - cover) * air;
  return vec4(clamp(color, 0.0, 1.0) * cover + uCore * air * (1.0 - cover), shown);
}
