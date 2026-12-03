// Effect, Look and background registry. Each effect is a fragment shader (GLSL ES 1 syntax; three.js adapts it
// for WebGL 2) plus a param list the inspector turns into controls. Sizes are in "reference pixels" at a 1080-px
// tall canvas (U = res.y / 1080), so preview and full-size export look the same.
// Textures are premultiplied alpha; shaders unpremultiply (unpm) before color work and premultiply (pm) after.
import { animateParams, applyTracks } from '../core/anim.js';

export const GLSL_COMMON = /* glsl */`
precision highp float;
uniform sampler2D tex; uniform vec2 res; uniform float time; uniform float seed; uniform float phase; // phase: 0-1 through the loop
varying vec2 vUv;
#define U (res.y / 1080.0)
#define TAU 6.28318530718
vec4 T(vec2 uv) { return texture2D(tex, uv); }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21) + seed * 0.1371); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }
vec4 unpm(vec4 c) { return c.a > 0.0001 ? vec4(c.rgb / c.a, c.a) : vec4(0.0); }
vec4 pm(vec4 c) { return vec4(c.rgb * c.a, c.a); }
`;

const R = (key, label, min, max, def, step = 0.01) => ({ key, label, type: 'range', min, max, default: def, step });
const C = (key, label, def) => ({ key, label, type: 'color', default: def });

export const EFFECTS = {
  glow: {
    name: 'Glow / bloom', category: 'Light', passes: 'bloom',
    params: [R('threshold', 'Threshold', 0, 1, 0.55), R('radius', 'Radius', 1, 40, 12, 1), R('strength', 'Strength', 0, 3, 1.2), C('tint', 'Tint', '#ffffff')],
  },
  glints: {
    name: 'Star glints', category: 'Light',
    params: [R('threshold', 'Threshold', 0.3, 1, 0.82), R('length', 'Length', 4, 160, 60, 1), R('amount', 'Amount', 0, 4, 1.4), C('color', 'Color', '#e8e4ff')],
    frag: `uniform float u_threshold, u_length, u_amount; uniform vec3 u_color;
      float bp(vec2 uv) { vec4 c = T(uv); return smoothstep(u_threshold, 1.0, luma(unpm(c).rgb) * c.a); }
      void main() {
        vec4 c = T(vUv); vec2 px = U / res; float s = 0.0;
        for (int i = 1; i <= 24; i++) {
          float f = float(i) / 24.0, d = f * u_length, w = (1.0 - f) * (1.0 - f);
          s += w * (bp(vUv + vec2(d * px.x, 0.0)) + bp(vUv - vec2(d * px.x, 0.0)) + bp(vUv + vec2(0.0, d * px.y)) + bp(vUv - vec2(0.0, d * px.y)));
        }
        s = s / 9.0;
        float a = clamp(s * u_amount, 0.0, 1.0);
        gl_FragColor = vec4(c.rgb + u_color * s * u_amount, max(c.a, a));
      }`,
  },
  duotone: {
    name: 'Gradient map / duotone', category: 'Chrome & color',
    params: [C('shadow', 'Shadows', '#05040c'), C('mid', 'Mids', '#7d7cf0'), C('high', 'Highlights', '#ffb35c'), R('contrast', 'Contrast', 0.3, 3, 1.2), R('amount', 'Amount', 0, 1, 1)],
    frag: `uniform vec3 u_shadow, u_mid, u_high; uniform float u_contrast, u_amount;
      void main() { vec4 c = unpm(T(vUv)); float l = clamp((luma(c.rgb) - 0.5) * u_contrast + 0.5, 0.0, 1.0);
        vec3 g = l < 0.5 ? mix(u_shadow, u_mid, l * 2.0) : mix(u_mid, u_high, l * 2.0 - 1.0);
        gl_FragColor = pm(vec4(mix(c.rgb, g, u_amount), c.a)); }`,
  },
  chrome: {
    name: 'Liquid chrome', category: 'Chrome & color',
    params: [R('relief', 'Relief', 0, 30, 10), R('soft', 'Softness', 1, 20, 5), R('bands', 'Bands', 0.5, 6, 2), C('sky', 'Sky', '#9c9cff'), C('horizon', 'Horizon', '#ff8a3d'), C('ground', 'Ground', '#06060c'), R('amount', 'Amount', 0, 1, 1)],
    frag: `uniform float u_relief, u_soft, u_bands, u_amount; uniform vec3 u_sky, u_horizon, u_ground;
      float L(vec2 uv) { vec4 c = T(uv); return luma(unpm(c).rgb) * c.a; }
      void main() {
        vec4 c = unpm(T(vUv)); vec2 px = u_soft * U / res; float l = L(vUv);
        float lx = L(vUv + vec2(px.x, 0.0)) - L(vUv - vec2(px.x, 0.0));
        float ly = L(vUv + vec2(0.0, px.y)) - L(vUv - vec2(0.0, px.y));
        vec3 n = normalize(vec3(-lx * u_relief, -ly * u_relief, 1.0));
        vec3 r = reflect(vec3(0.0, 0.0, -1.0), n);
        float e = r.y * 0.5 + 0.5 + (l - 0.5) * 0.6;
        float band = fract(e * u_bands);
        vec3 env = mix(u_ground, u_sky, smoothstep(0.25, 0.75, band));
        env = mix(env, u_horizon, exp(-pow((band - 0.48) * 9.0, 2.0)));
        env += vec3(1.0) * pow(max(0.0, dot(r, normalize(vec3(0.45, 0.6, 0.66)))), 24.0) * 0.9 + pow(l, 6.0) * 0.5;
        gl_FragColor = pm(vec4(mix(c.rgb, env, u_amount), c.a));
      }`,
  },
  stripes: {
    name: 'Structured-light stripes', category: 'Signal',
    params: [R('freq', 'Stripes', 2, 80, 22, 1), R('bend', 'Bend by light', 0, 6, 1.6), R('angle', 'Angle', -90, 90, 12, 1), R('hard', 'Softness', 0.02, 1, 0.25), R('phase', 'Drift', 0, 1, 0), R('amount', 'Amount', 0, 1, 0.9), R('lift', 'Light boost', 0, 1, 0.35)],
    frag: `uniform float u_freq, u_bend, u_angle, u_hard, u_phase, u_amount, u_lift;
      void main() { vec4 c = unpm(T(vUv)); vec2 p = (vUv - 0.5) * vec2(res.x / res.y, 1.0); float a = radians(u_angle);
        float s = dot(p, vec2(cos(a), sin(a)));
        float w = sin((s * u_freq + luma(c.rgb) * u_bend + u_phase) * TAU);
        float m = smoothstep(-u_hard, u_hard, w);
        vec3 col = c.rgb * mix(1.0, m * (1.0 + u_lift), u_amount);
        gl_FragColor = pm(vec4(col, c.a)); }`,
  },
  laser: {
    name: 'Laser scan line', category: 'Signal',
    params: [R('pos', 'Position', 0, 1, 0.62), R('angle', 'Angle', -90, 90, 0, 1), R('width', 'Width', 0.5, 20, 3), R('trail', 'Afterglow', 0, 0.5, 0.12), R('amount', 'Amount', 0, 3, 1.2), C('color', 'Color', '#ff3df2')],
    frag: `uniform float u_pos, u_angle, u_width, u_trail, u_amount; uniform vec3 u_color;
      void main() { vec4 c = T(vUv); float a = radians(u_angle + 90.0);
        vec2 p = (vUv - 0.5) * vec2(res.x / res.y, 1.0); float d = dot(p, vec2(cos(a), sin(a))) - (u_pos - 0.5);
        float line = exp(-pow(d / (u_width / 1080.0), 2.0));
        float trail = d > 0.0 && u_trail > 0.0 ? exp(-d / u_trail) * 0.35 : 0.0;
        float k = (line + trail) * u_amount * (0.35 + 0.65 * luma(unpm(c).rgb));
        gl_FragColor = vec4(c.rgb + u_color * k, max(c.a, clamp(line * u_amount, 0.0, 1.0))); }`,
  },
  rgbsplit: {
    name: 'RGB split', category: 'Signal',
    params: [R('amount', 'Offset', 0, 40, 6, 0.5), R('angle', 'Angle', -180, 180, 0, 1)],
    frag: `uniform float u_amount, u_angle;
      void main() { float a = radians(u_angle); vec2 o = vec2(cos(a), sin(a)) * u_amount * U / res;
        vec4 r = T(vUv + o), g = T(vUv), b = T(vUv - o);
        gl_FragColor = vec4(r.r, g.g, b.b, max(max(r.a, g.a), b.a)); }`,
  },
  scanlines: {
    name: 'Scanlines / CRT', category: 'Signal',
    params: [R('spacing', 'Line spacing', 2, 24, 5, 0.5), R('amount', 'Darkness', 0, 1, 0.35), R('vignette', 'Vignette', 0, 1, 0.35), R('glow', 'Phosphor glow', 0, 1, 0.2)],
    frag: `uniform float u_spacing, u_amount, u_vignette, u_glow;
      void main() { vec4 c = T(vUv); float y = gl_FragCoord.y / (u_spacing * U);
        float line = 1.0 - u_amount * (0.5 - 0.5 * cos(y * TAU));
        vec2 v = vUv - 0.5; float vig = 1.0 - u_vignette * smoothstep(0.25, 0.75, length(v * vec2(res.x / res.y, 1.0)));
        vec3 col = c.rgb * line * vig + c.rgb * u_glow * 0.25;
        gl_FragColor = vec4(col, c.a); }`,
  },
  glitch: {
    name: 'Glitch slices', category: 'Signal',
    params: [R('bands', 'Bands', 4, 120, 36, 1), R('density', 'How many', 0, 1, 0.22), R('amount', 'Shift', 0, 0.3, 0.06), R('split', 'Color split', 0, 1, 0.5), R('variant', 'Variant', 0, 50, 1, 1)],
    frag: `uniform float u_bands, u_density, u_amount, u_split, u_variant;
      void main() { float band = floor(vUv.y * u_bands); float h = hash(vec2(band, u_variant));
        vec2 uv = vUv; float on = step(1.0 - u_density, h);
        float sh = (hash(vec2(band * 1.7, u_variant + 3.1)) - 0.5) * 2.0 * u_amount * on; uv.x += sh;
        vec4 g = T(uv), r = T(uv + vec2(sh * u_split, 0.0)), b = T(uv - vec2(sh * u_split, 0.0));
        gl_FragColor = vec4(r.r, g.g, b.b, max(max(r.a, g.a), b.a)); }`,
  },
  jitter: {
    name: 'Interlace jitter', category: 'Signal',
    params: [R('line', 'Line height', 1, 16, 3, 0.5), R('amount', 'Shift', 0, 40, 8, 0.5), R('rough', 'Patchiness', 0, 1, 0.5), R('variant', 'Variant', 0, 50, 3, 1)],
    frag: `uniform float u_line, u_amount, u_rough, u_variant;
      void main() { float row = floor(gl_FragCoord.y / (u_line * U));
        float patchy = smoothstep(u_rough, 1.0, noise(vec2(row * 0.07, u_variant)) + 0.3);
        float sh = (hash(vec2(row, u_variant)) - 0.5) * u_amount * patchy * (mod(row, 2.0) < 1.0 ? 1.0 : 0.4);
        gl_FragColor = T(vUv + vec2(sh * U / res.x, 0.0)); }`,
  },
  halftone: {
    name: 'Halftone', category: 'Print',
    params: [R('size', 'Dot size', 3, 40, 9, 0.5), R('angle', 'Angle', 0, 90, 45, 1), R('amount', 'Amount', 0, 1, 1)],
    frag: `uniform float u_size, u_angle, u_amount;
      void main() { float a = radians(u_angle); mat2 rot = mat2(cos(a), -sin(a), sin(a), cos(a));
        float cell = u_size * U; vec2 p = rot * gl_FragCoord.xy; vec2 ctr = (floor(p / cell) + 0.5) * cell;
        vec2 cuv = (transpose(rot) * ctr) / res; vec4 cc = unpm(T(cuv)); float l = luma(cc.rgb);
        float r = sqrt(l) * cell * 0.62; float d = length(p - ctr);
        float dotm = 1.0 - smoothstep(r - 0.8, r + 0.8, d);
        vec4 o = unpm(T(vUv));
        gl_FragColor = pm(vec4(mix(o.rgb, cc.rgb * dotm / max(l, 0.08) * l, u_amount), o.a)); }`,
  },
  grain: {
    name: 'Film grain', category: 'Print',
    params: [R('amount', 'Amount', 0, 0.5, 0.12), R('size', 'Grain size', 1, 6, 1.5, 0.5)],
    frag: `uniform float u_amount, u_size;
      void main() { vec4 c = T(vUv); float n = hash(floor(gl_FragCoord.xy / (u_size * U))) - 0.5;
        gl_FragColor = vec4(c.rgb + n * u_amount * c.a, c.a); }`,
  },
  warp: {
    name: 'Liquid warp', category: 'Distort',
    params: [R('amount', 'Amount', 0, 0.2, 0.03), R('scale', 'Scale', 0.5, 12, 3), R('variant', 'Variant', 0, 50, 2, 1)],
    frag: `uniform float u_amount, u_scale, u_variant;
      void main() { vec2 p = vUv * vec2(res.x / res.y, 1.0) * u_scale + u_variant;
        vec2 o = vec2(fbm(p), fbm(p + 7.13)) - 0.5;
        gl_FragColor = T(vUv + o * u_amount * vec2(res.y / res.x, 1.0)); }`,
  },
  mirror: {
    name: 'Mirror / kaleidoscope', category: 'Distort',
    params: [R('mode', 'Mode: 0 left→right, 1 top→bottom, 2 kaleidoscope', 0, 2, 0, 1), R('segments', 'Segments', 2, 16, 6, 1), R('rotate', 'Rotate', 0, 360, 0, 1)],
    frag: `uniform float u_mode, u_segments, u_rotate;
      void main() { vec2 uv = vUv;
        if (u_mode < 0.5) uv.x = 0.5 - abs(uv.x - 0.5);
        else if (u_mode < 1.5) uv.y = 0.5 + abs(uv.y - 0.5);
        else { vec2 p = (uv - 0.5) * vec2(res.x / res.y, 1.0); float r = length(p);
          float a = atan(p.y, p.x) + radians(u_rotate); float seg = TAU / u_segments;
          a = abs(mod(a, seg) - seg * 0.5); uv = vec2(cos(a), sin(a)) * r / vec2(res.x / res.y, 1.0) + 0.5; }
        gl_FragColor = T(uv); }`,
  },
  adjust: {
    name: 'Adjust (brightness, contrast, saturation)', category: 'Chrome & color',
    params: [R('brightness', 'Brightness', -0.5, 0.5, 0), R('contrast', 'Contrast', 0, 3, 1), R('saturation', 'Saturation', 0, 2, 1)],
    frag: `uniform float u_brightness, u_contrast, u_saturation;
      void main() { vec4 c = unpm(T(vUv)); vec3 col = (c.rgb - 0.5) * u_contrast + 0.5 + u_brightness;
        col = mix(vec3(luma(col)), col, u_saturation); gl_FragColor = pm(vec4(clamp(col, 0.0, 1.0), c.a)); }`,
  },
  // ---- Image-aware (ports of Shadow Shimmer recipes). They read the picture's light and edges. "Cycles" = whole
  // loops per Reel, so motion loops seamlessly (0 = still). Grow effects are fully grown at the start of the loop.
  shimmer: {
    name: 'Highlight shimmer', category: 'Image-aware',
    params: [R('low', 'From light level', 0, 1, 0.35), R('high', 'To light level', 0, 1, 0.8), R('amount', 'Ripple', 0, 30, 8), R('scale', 'Ripple size', 0.5, 12, 4),
      R('glow', 'Sparkle', 0, 2, 0.5), C('color', 'Sparkle color', '#dfe6ff'), R('cycles', 'Cycles', 0, 6, 1, 1)],
    frag: `uniform float u_low, u_high, u_amount, u_scale, u_glow, u_cycles; uniform vec3 u_color;
      void main() {
        vec4 c = unpm(T(vUv)); float l = luma(c.rgb);
        float m = smoothstep(u_low, mix(u_low, u_high, 0.35), l) * (1.0 - smoothstep(u_high, u_high + 0.15, l));
        float a = TAU * u_cycles * phase; vec2 p = vUv * vec2(res.x / res.y, 1.0) * u_scale;
        vec2 q = p + 1.6 * vec2(cos(a), sin(a));
        vec2 o = (vec2(noise(q), noise(q + 5.2)) - 0.5) * 2.0 * u_amount * U / res;
        vec4 d = unpm(T(vUv + o * m));
        vec3 col = mix(c.rgb, d.rgb, m) + u_color * u_glow * m * pow(noise(q * 2.3 + 9.1), 4.0) * 2.0;
        gl_FragColor = pm(vec4(col, c.a)); }`,
  },
  leds: {
    name: 'Edge LEDs', category: 'Image-aware',
    params: [R('threshold', 'Edge strength', 0.02, 0.5, 0.12), R('dot', 'LED size', 2, 24, 7, 1), R('spacing', 'Pulse spacing', 1, 30, 8), R('tail', 'Pulse length', 0.05, 1, 0.35),
      R('ox', 'From (across)', 0, 1, 0.5), R('oy', 'From (down)', 0, 1, 0.5), R('amount', 'Brightness', 0, 3, 1.4), C('color', 'Color', '#7df9ff'), R('cycles', 'Cycles', 0, 6, 1, 1)],
    frag: `uniform float u_threshold, u_dot, u_spacing, u_tail, u_ox, u_oy, u_amount, u_cycles; uniform vec3 u_color;
      float L(vec2 uv) { vec4 c = T(uv); return luma(unpm(c).rgb) * c.a; }
      float edge(vec2 uv) { vec2 px = 1.5 * U / res;
        float gx = L(uv + vec2(px.x, 0.0)) - L(uv - vec2(px.x, 0.0)), gy = L(uv + vec2(0.0, px.y)) - L(uv - vec2(0.0, px.y));
        return length(vec2(gx, gy)); }
      void main() {
        vec4 c = T(vUv); float cell = u_dot * U * 1.6;
        vec2 id = floor(gl_FragCoord.xy / cell), ctr = (id + 0.5) * cell / res;
        float e = smoothstep(u_threshold, u_threshold * 1.8, edge(ctr));
        vec2 asp = vec2(res.x / res.y, 1.0);
        float f = fract(length((ctr - vec2(u_ox, 1.0 - u_oy)) * asp) * u_spacing - u_cycles * phase);
        float pulse = u_cycles > 0.0 ? smoothstep(u_tail, 0.0, f) : 1.0;
        float r = length(gl_FragCoord.xy - (id + 0.5) * cell) / (u_dot * U * 0.5);
        float led = e * smoothstep(1.0, 0.6, r) * (0.15 + 0.85 * pulse) * u_amount;
        float halo = e * pulse * exp(-r * r * 0.35) * 0.4 * u_amount;
        vec3 add = u_color * (led + halo);
        gl_FragColor = vec4(c.rgb + add, max(c.a, clamp(led, 0.0, 1.0))); }`,
  },
  linegrow: {
    name: 'Line grow', category: 'Image-aware',
    params: [R('threshold', 'Line darkness', 0.01, 0.3, 0.06), R('radius', 'Line width', 1, 12, 3), R('progress', 'Grown', 0, 1, 1), R('wobble', 'Wobble', 0, 0.5, 0.15),
      R('ox', 'From (across)', 0, 1, 0.5), R('oy', 'From (down)', 0, 1, 1), R('amount', 'Glow', 0, 3, 1.2), C('color', 'Color', '#ff6a3d'), R('cycles', 'Cycles', 0, 6, 1, 1)],
    frag: `uniform float u_threshold, u_radius, u_progress, u_wobble, u_ox, u_oy, u_amount, u_cycles; uniform vec3 u_color;
      float L(vec2 uv) { vec4 c = T(uv); return luma(unpm(c).rgb) * c.a; }
      void main() {
        vec4 c = T(vUv); vec2 px = u_radius * U / res; float l = L(vUv), avg = 0.0;
        for (int i = 0; i < 8; i++) { float a = float(i) * TAU / 8.0; avg += L(vUv + vec2(cos(a), sin(a)) * px); }
        float line = smoothstep(u_threshold, u_threshold * 2.0, avg / 8.0 - l);
        vec2 asp = vec2(res.x / res.y, 1.0); vec2 p = vUv * asp;
        float d = length(p - vec2(u_ox, 1.0 - u_oy) * asp) / length(asp) + (fbm(p * 4.0) - 0.5) * u_wobble;
        float g = u_cycles > 0.0 ? abs(1.0 - 2.0 * fract(u_cycles * phase)) : 1.0;
        float reach = u_progress * g * 1.25;
        float on = line * smoothstep(reach, reach - 0.03, d);
        float tip = line * exp(-pow((d - reach) / 0.025, 2.0)) * step(0.001, reach);
        gl_FragColor = vec4(c.rgb + u_color * (on + tip * 1.5) * u_amount, max(c.a, clamp(on * u_amount, 0.0, 1.0))); }`,
  },
  fillgrow: {
    name: 'Region fill grow', category: 'Image-aware',
    params: [R('threshold', 'Light level', 0, 1, 0.45), R('dark', 'Fill dark areas', 0, 1, 0, 1), R('progress', 'Grown', 0, 1, 1), R('wobble', 'Wobble', 0, 0.5, 0.2),
      R('ox', 'From (across)', 0, 1, 0.5), R('oy', 'From (down)', 0, 1, 0.5), R('amount', 'Fill', 0, 1, 0.6), C('color', 'Color', '#8a6cff'), C('front', 'Edge color', '#ffffff'), R('cycles', 'Cycles', 0, 6, 1, 1)],
    frag: `uniform float u_threshold, u_dark, u_progress, u_wobble, u_ox, u_oy, u_amount, u_cycles; uniform vec3 u_color, u_front;
      void main() {
        vec4 c = unpm(T(vUv)); float l = luma(c.rgb);
        float m = smoothstep(u_threshold - 0.06, u_threshold + 0.06, l); if (u_dark > 0.5) m = 1.0 - m;
        vec2 asp = vec2(res.x / res.y, 1.0); vec2 p = vUv * asp;
        float d = length(p - vec2(u_ox, 1.0 - u_oy) * asp) / length(asp) + (fbm(p * 3.0 + 4.0) - 0.5) * u_wobble;
        float g = u_cycles > 0.0 ? abs(1.0 - 2.0 * fract(u_cycles * phase)) : 1.0;
        float reach = u_progress * g * 1.3;
        float inside = m * smoothstep(reach, reach - 0.02, d), front = m * exp(-pow((d - reach) / 0.012, 2.0)) * step(0.001, reach);
        vec3 tint = mix(c.rgb, u_color * (0.35 + 0.9 * l), inside * u_amount) + u_front * front;
        gl_FragColor = pm(vec4(tint, c.a)); }`,
  },
  neontrace: {
    name: 'Neon edge trace', category: 'Image-aware',
    params: [R('threshold', 'Edge strength', 0.02, 0.5, 0.1), R('width', 'Line width', 0.5, 6, 1.5), R('length', 'Trail length', 0.05, 1, 0.5),
      R('ox', 'Center (across)', 0, 1, 0.5), R('oy', 'Center (down)', 0, 1, 0.5), R('amount', 'Brightness', 0, 3, 1.5), C('color', 'Color', '#ff2bd6'), C('color2', 'Head color', '#ffffff'), R('cycles', 'Cycles', 0, 6, 1, 1)],
    frag: `uniform float u_threshold, u_width, u_length, u_ox, u_oy, u_amount, u_cycles; uniform vec3 u_color, u_color2;
      float L(vec2 uv) { vec4 c = T(uv); return luma(unpm(c).rgb) * c.a; }
      void main() {
        vec4 c = T(vUv); vec2 px = u_width * U / res;
        float tl = L(vUv + vec2(-px.x, px.y)), t = L(vUv + vec2(0.0, px.y)), tr = L(vUv + px), l = L(vUv - vec2(px.x, 0.0)), r = L(vUv + vec2(px.x, 0.0));
        float bl = L(vUv - px), b = L(vUv - vec2(0.0, px.y)), br = L(vUv + vec2(px.x, -px.y));
        float gx = tr + 2.0 * r + br - tl - 2.0 * l - bl, gy = tl + 2.0 * t + tr - bl - 2.0 * b - br;
        float e = smoothstep(u_threshold, u_threshold * 2.0, length(vec2(gx, gy)) * 0.25);
        vec2 q = (vUv - vec2(u_ox, 1.0 - u_oy)) * vec2(res.x / res.y, 1.0);
        float ang = atan(q.y, q.x) / TAU + 0.5;
        float f = fract(ang - u_cycles * phase);
        float trail = u_cycles > 0.0 ? smoothstep(u_length, 0.0, f) : 1.0, head = u_cycles > 0.0 ? smoothstep(0.03, 0.0, f) : 0.0;
        vec3 add = (u_color * trail + u_color2 * head) * e * u_amount;
        gl_FragColor = vec4(c.rgb + add, max(c.a, clamp(e * trail * u_amount, 0.0, 1.0))); }`,
  },
  // Paper cut-out: a solid border around wherever the layer is not see-through (text, a cut-out picture, the 3D model
  // as it is drawn), like a sticker. Rough edge 0 = machine/laser cut (even, smooth); 1 = cut by hand with scissors.
  // Two passes in pipeline.js (CUTOUT_ROWS, CUTOUT_FRAG): distance to the shape, then the border drawn under the layer.
  cutout: {
    name: 'Paper cut-out', category: 'Paper', passes: 'cutout',
    params: [R('width', 'Border width', 0, 80, 14, 0.5), C('color', 'Border color', '#ffffff'), R('rough', 'Rough edge (hand cut)', 0, 1, 0),
      R('size', 'Wobble length', 10, 200, 60, 1), R('variant', 'Variant', 0, 50, 1, 1)],
  },
};

/** The border's widest reach in reference px (width plus the rough edge's wobble), so the distance search covers it. */
export const cutoutReach = p => Math.max(0, p.width) * (1 + 0.9 * 1.5 * p.rough) + 2;

/** Pass 1: distance (px) along the row to the nearest solid pixel (alpha ≥ 0.5), up to u_r; stored in 16 bits (R high, G low). */
export const CUTOUT_ROWS = /* glsl */`uniform float u_r;
  void main() { float best = u_r;
    if (T(vUv).a >= 0.5) best = 0.0;
    else for (int i = 1; i < 1024; i++) { float fi = float(i); if (fi > u_r) break;
      vec2 o = vec2(fi / res.x, 0.0); if (T(vUv + o).a >= 0.5 || T(vUv - o).a >= 0.5) { best = fi; break; } }
    float v = clamp(best / max(u_r, 1.0), 0.0, 1.0), hi = floor(v * 255.0) / 255.0;
    gl_FragColor = vec4(hi, fract(v * 255.0), 0.0, 1.0); }`;

/** Pass 2: true distance from the row distances up and down the column, then the border (wobbled for a hand cut) under the layer. */
export const CUTOUT_FRAG = /* glsl */`uniform sampler2D u_src; uniform float u_r, u_width, u_rough, u_size, u_variant; uniform vec3 u_color; uniform vec2 u_anchor;
  float Hd(vec2 uv) { vec4 c = T(uv); return (c.r + c.g / 255.0) * u_r; }
  void main() {
    float d = Hd(vUv);
    for (int i = 1; i < 1024; i++) { float fi = float(i); if (fi >= d || fi > u_r) break;
      vec2 o = vec2(0.0, fi / res.y); float h = min(Hd(vUv + o), Hd(vUv - o)); d = min(d, sqrt(h * h + fi * fi)); }
    vec2 p = (gl_FragCoord.xy - u_anchor) / U; // follows the layer, so the edge doesn't crawl when it moves
    // Hand cut: smooth over short stretches, drifting in and out over longer ones. Only two broad, smooth noise
    // layers (no fine grain), so the scissor line never looks jittery.
    vec2 q = p / u_size + vec2(u_variant * 7.31, u_variant * 3.17);
    float wob = ((noise(q) - 0.5) * 1.3 + (noise(q * 2.1 + 17.3) - 0.5) * 0.7) * 1.5;
    float w = max(0.0, u_width * (1.0 + u_rough * 0.9 * wob)) * U;
    float a = u_width > 0.0 ? 1.0 - smoothstep(w - 0.75, w + 0.75, d) : 0.0;
    vec4 s = texture2D(u_src, vUv);
    gl_FragColor = s + vec4(u_color * a, a) * (1.0 - s.a); }`;

// Looks: named stacks with macro sliders (0–1). `colors` comes from the doc palette when the Look uses it.
const mix = (a, b, t) => a + (b - a) * t;
const A0 = { phase: 0, frame: 0 };
/** Whole waves per loop, so the motion repeats exactly when the Reel loops. */
const wave = (a, cycles, offset = 0) => Math.sin(2 * Math.PI * cycles * (a.phase ?? 0) + offset);
/** A counter that ticks faster with more Motion (0 when Motion is 0): picks a new glitch pattern every few frames. */
const steps = (a, mot) => (mot > 0 ? Math.floor((a.frame ?? 0) / Math.max(2, Math.round(12 - 10 * mot))) % 50 : 0);
export const LOOKS = {
  'zebra-signal': {
    name: 'Zebra Signal', macros: ['Intensity', 'Color', 'Motion'],
    build: ([k, col, mot = 0.5], pal, a = A0) => [
      { effect: 'adjust', params: { contrast: mix(1.1, 1.8, k), saturation: 0 } },
      { effect: 'stripes', params: { freq: mix(14, 30, k), bend: 1.8, angle: 78, hard: 0.2, amount: mix(0.6, 1, k), lift: 0.4, phase: (a.phase * Math.round(mot * 8)) % 1 } },
      { effect: 'jitter', params: { amount: mix(3, 14, k), line: 3, rough: 0.45, variant: 3 + steps(a, mot) } },
      { effect: 'rgbsplit', params: { amount: mix(2, 10, col), angle: 0 } },
      { effect: 'grain', params: { amount: 0.1 } },
    ],
  },
  'chrome-cosmos': {
    name: 'Chrome Cosmos', macros: ['Intensity', 'Color', 'Motion'],
    build: ([k, col, mot = 0.5], pal, a = A0) => [
      { effect: 'chrome', params: { relief: mix(4, 16, k), bands: mix(1.2, 3, col), sky: pal[1] ?? '#9c9cff', horizon: pal[3] ?? '#ff8a3d', ground: pal[0] ?? '#05040c', amount: mix(0.5, 1, k) } },
      { effect: 'glow', params: { threshold: 0.6, radius: 14, strength: mix(0.4, 1.4, k) * (1 + 0.35 * mot * wave(a, 2)) } },
      { effect: 'glints', params: { threshold: 0.86, length: mix(30, 90, k) * (1 + 0.3 * mot * wave(a, 3, 1)), amount: mix(0.6, 1.8, k) * (1 + 0.5 * mot * wave(a, 3, 1)) } },
    ],
  },
  'ultraviolet-glitch': {
    name: 'Ultraviolet Glitch', macros: ['Intensity', 'Color', 'Motion'],
    build: ([k, col, mot = 0.5], pal, a = A0) => [
      { effect: 'duotone', params: { shadow: '#06010f', mid: col > 0.5 ? '#5a2bff' : '#8a2be2', high: '#e9b8ff', amount: 0.9 } },
      { effect: 'glitch', params: { density: mix(0.08, 0.35, k), amount: mix(0.02, 0.09, k), split: 0.6, variant: 1 + steps(a, mot) } },
      { effect: 'scanlines', params: { amount: mix(0.15, 0.45, k), spacing: 4 } },
      { effect: 'glow', params: { threshold: 0.5, radius: 10, strength: 0.9, tint: '#c9a2ff' } },
    ],
  },
  'riso-heat': {
    name: 'Riso Heat', macros: ['Intensity', 'Color', 'Motion'],
    build: ([k, col, mot = 0.5], pal, a = A0) => [
      { effect: 'duotone', params: { shadow: '#1d0b2b', mid: col > 0.5 ? '#ff3d6e' : '#ff5a1f', high: '#ffe9c7', contrast: mix(1, 1.6, k) } },
      { effect: 'halftone', params: { size: mix(5, 12, k), angle: 22, amount: mix(0.4, 0.9, k) } },
      { effect: 'rgbsplit', params: { amount: mix(1, 5, k), angle: ((35 + 360 * Math.round(mot * 2) * a.phase + 180) % 360) - 180 } },
      { effect: 'grain', params: { amount: 0.16 } },
    ],
  },
};

/** Expand a layer's effect list (effects and Looks) to plain effect steps with all params filled.
 *  a = { phase (0–1 through the loop), frame }: Looks move with their Motion macro, steps with `anim` swing one param. */
export function expandEffects(list = [], palette = [], a = A0) {
  const out = [];
  for (const step of list) {
    if (step.enabled === false) continue;
    const macros = step.look && step.tracks ? applyTracks({ macros: [...(step.macros ?? [0.6, 0.5, 0.5])] }, step.tracks, a.t ?? 0, a.D ?? 0).macros : step.macros;
    const steps = step.look ? (LOOKS[step.look]?.build(macros ?? [0.6, 0.5, 0.5], palette, a) ?? []) : [step];
    for (const s of steps) {
      const def = EFFECTS[s.effect];
      if (!def) continue;
      let params = {};
      for (const p of def.params) params[p.key] = s.params?.[p.key] ?? p.default;
      if (!step.look) params = animateParams(params, step.anim, def.params, a.phase ?? 0, step.tracks, a.t ?? 0, a.D ?? 0);
      out.push({ effect: s.effect, params });
    }
  }
  return out;
}

// Procedural backgrounds (fill the layer's box). q = position in canvas-height units, so stars keep their size when the box
// is resized; the Move and Size settings (dx, dy, scale, also when animated) carry the pattern with the box (bgMove).
/** [a, bx, by] so that pattern point = a × q + (bx, by), q = pixel / canvas height (y up): the point that sat at q while the
 *  layer was at rest now shows where the box has moved and grown to. A layer that isn't moved gives exactly [1, 0, 0]. */
export function bgMove(layer, aspect) {
  const dx = layer.dx || 0, dy = layer.dy || 0, s = Math.max(1e-3, layer.scale ?? 1);
  if (!dx && !dy && s === 1) return [1, 0, 0];
  const cx = layer.x * aspect, cy = 1 - layer.y, rx = (layer.x - dx) * aspect, ry = 1 - (layer.y - dy); // now / at rest
  return [1 / s, rx - cx / s, ry - cy / s];
}
export const BACKGROUNDS = {
  stars: { name: 'Starfield + glints', params: [C('c1', 'Space', '#000000'), C('c2', 'Stars', '#ffffff'), C('c3', 'Glints', '#cfc8ff'), R('density', 'Density', 0, 1, 0.5), R('glints', 'Glints', 0, 1, 0.4), R('variant', 'Variant', 0, 99, 1, 1)] },
  nebula: { name: 'Nebula', params: [C('c1', 'Deep', '#03020a'), C('c2', 'Cloud', '#3b2a8f'), C('c3', 'Glow', '#ff7a3d'), R('scale', 'Scale', 0.5, 6, 2), R('intensity', 'Intensity', 0, 2, 1), R('density', 'Stars', 0, 1, 0.4), R('variant', 'Variant', 0, 99, 1, 1)] },
  aura: { name: 'Grainy aura gradient', params: [C('c1', 'Base', '#07060f'), C('c2', 'Color A', '#7d7cf0'), C('c3', 'Color B', '#ff8a3d'), R('spread', 'Spread', 0.1, 1.5, 0.6), R('grain', 'Grain', 0, 0.3, 0.08), R('variant', 'Variant', 0, 99, 1, 1)] },
  gradient: { name: 'Linear gradient', params: [C('c1', 'From', '#000000'), C('c2', 'To', '#2a2350'), R('angle', 'Angle', 0, 360, 90, 1)] },
  solid: { name: 'Solid color', params: [C('c1', 'Color', '#000000')] },
};

export const BG_FRAG = /* glsl */`
uniform float u_kind; uniform vec4 u_rect; uniform vec3 u_c1, u_c2, u_c3, u_move;
uniform float u_density, u_glints, u_scale, u_intensity, u_spread, u_grain, u_angle, u_variant;
vec3 stars(vec2 q, float dens, float gl) {
  vec3 col = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    float fi = float(i), sc = 40.0 + fi * 55.0; vec2 cell = floor(q * sc), f = fract(q * sc) - 0.5;
    float h = hash(cell + fi * 17.0 + u_variant);
    if (h > 1.0 - dens * (0.25 + fi * 0.15)) {
      vec2 o = vec2(hash(cell + 3.3 + u_variant), hash(cell + 7.7 + u_variant)) - 0.5; vec2 d = f - o * 0.7;
      float b = hash(cell + 11.0 + u_variant); float s = exp(-dot(d, d) * (900.0 - fi * 200.0)) * (0.4 + b);
      col += u_c2 * s;
      if (i == 0 && b > 1.0 - gl * 0.35) { float r = 0.012 / sc * 40.0;
        float crs = exp(-abs(d.x) * 40.0) * exp(-abs(d.y) * 4.0) + exp(-abs(d.y) * 40.0) * exp(-abs(d.x) * 4.0);
        col += u_c3 * crs * 1.4 * (b - 0.5); }
    }
  }
  return col;
}
void main() {
  vec2 uv = vUv; if (uv.x < u_rect.x || uv.x > u_rect.z || uv.y < u_rect.y || uv.y > u_rect.w) { gl_FragColor = vec4(0.0); return; }
  vec2 l = (uv - u_rect.xy) / (u_rect.zw - u_rect.xy); vec2 q = gl_FragCoord.xy / res.y * u_move.x + u_move.yz;
  vec3 col = u_c1;
  if (u_kind < 0.5) col = u_c1 + stars(q, u_density, u_glints);
  else if (u_kind < 1.5) { vec2 p = q * u_scale + u_variant * 1.37; vec2 w = vec2(fbm(p), fbm(p + 5.2));
    float n = fbm(p + w * 2.2); float n2 = fbm(p * 1.7 - w + 3.0);
    col = mix(u_c1, u_c2, smoothstep(0.3, 0.85, n) * u_intensity);
    col = mix(col, u_c3, smoothstep(0.55, 0.95, n2 * n * 1.6) * u_intensity);
    col += stars(q, u_density, 0.3); }
  else if (u_kind < 2.5) { vec2 a = vec2(hash(vec2(u_variant, 1.0)), hash(vec2(u_variant, 2.0)));
    vec2 b = vec2(hash(vec2(u_variant, 3.0)), hash(vec2(u_variant, 4.0)));
    float da = length(l - a), db = length(l - b);
    col = mix(u_c1, u_c2, exp(-da * da / (u_spread * u_spread * 0.5)));
    col = mix(col, u_c3, exp(-db * db / (u_spread * u_spread * 0.35)));
    col += (hash(gl_FragCoord.xy) - 0.5) * u_grain; }
  else if (u_kind < 3.5) { float a = radians(u_angle); float t = dot(l - 0.5, vec2(sin(a), -cos(a))) + 0.5;
    col = mix(u_c1, u_c2, clamp(t, 0.0, 1.0)); }
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;
export const BG_KINDS = ['stars', 'nebula', 'aura', 'gradient', 'solid'];
