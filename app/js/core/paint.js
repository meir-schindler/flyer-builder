// Color blends shared by text, shapes and QR codes, plus the text echo. Pure (no DOM), so node tests can import it.
// Does: color mixing and hue turning, gradient stops and the gradient line for a box, and where each echo copy goes and its color.
// Reads: layer data keys gradient ('none' | 'linear' | 'radial'), color2, color3 (optional third color), gradAngle (degrees,
//        0 = left to right, 90 = top to bottom; default 45 = corner to corner), and echo = { count, x, y, width, solid, mode, color, color2, hue, fade }.
// Assumes: colors are #rrggbb (or #rgb); angles in degrees; canvas y points down.
import { hexToRgb, rgbToHex } from './color.js';

export const GRADIENTS = [['none', 'One color'], ['linear', 'Blend in a line'], ['radial', 'Blend from the middle']];
export const ECHO_MODES = [['one', 'One color'], ['fade', 'Fade to a second color'], ['hue', 'Shift the hue']];
export const ECHO_DEFAULT = { count: 1, x: 0.04, y: 0.04, width: 0.03, solid: false, mode: 'one', color: '#c7aee6', color2: '#6a63e8', hue: 120, fade: 0 };

/** a → b by k (0…1). */
export function mixColor(a, b, k) {
  const A = hexToRgb(a), B = hexToRgb(b);
  return rgbToHex(A.map((v, i) => v + (B[i] - v) * k));
}

/** The color with its hue turned by deg degrees (lightness and saturation kept). */
export function shiftHue(hex, deg) {
  const [r, g, b] = hexToRgb(hex).map(v => v / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return rgbToHex([r, g, b].map(v => v * 255));
  const s = d / (1 - Math.abs(2 * l - 1));
  let hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  hh = ((hh * 60 + deg) % 360 + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((hh / 60) % 2 - 1)), m = l - c / 2;
  const [R, G, B] = hh < 60 ? [c, x, 0] : hh < 120 ? [x, c, 0] : hh < 180 ? [0, c, x] : hh < 240 ? [0, x, c] : hh < 300 ? [x, 0, c] : [c, 0, x];
  return rgbToHex([R + m, G + m, B + m].map(v => v * 255));
}

export const hasGradient = d => d?.gradient === 'linear' || d?.gradient === 'radial';

/** Color stops [[offset, color], …] from the first color c1 and the layer's second (and optional third) color. */
export function gradientStops(c1, d) {
  const c2 = d.color2 || '#6a63e8';
  return d.color3 ? [[0, c1], [0.5, c2], [1, d.color3]] : [[0, c1], [1, c2]];
}

/** Start and end of a linear blend across a w×h box centered on 0,0, so the first and last colors just reach the far corners. */
export function gradientLine(angle, w, h) {
  const a = (angle ?? 45) * Math.PI / 180, cx = Math.cos(a), sy = Math.sin(a);
  const half = Math.abs(w / 2 * cx) + Math.abs(h / 2 * sy);
  return [-cx * half, -sy * half, cx * half, sy * half];
}

/** Radius of a blend from the middle that reaches the corners of a w×h box. */
export const gradientRadius = (w, h) => Math.hypot(w, h) / 2;

/** Echo copies, farthest first (drawn first, so nearer copies sit on top): offsets in font-size units, color and opacity. */
export function echoCopies(echo) {
  if (!echo?.color) return [];
  const e = { ...ECHO_DEFAULT, ...echo };
  const n = Math.max(0, Math.min(30, Math.round(e.count)));
  const out = [];
  for (let k = n; k >= 1; k--) {
    const f = n > 1 ? (k - 1) / (n - 1) : 0; // 0 nearest … 1 farthest
    const color = e.mode === 'fade' ? mixColor(e.color, e.color2, f) : e.mode === 'hue' ? shiftHue(e.color, e.hue * k / n) : e.color;
    out.push({ dx: e.x * k, dy: e.y * k, color, alpha: Math.max(0, Math.min(1, 1 - e.fade * k / n)) });
  }
  return out;
}
