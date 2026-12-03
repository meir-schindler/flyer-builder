// Color helpers, the WCAG contrast checker, and k-means palette sampling. Pure.

export function hexToRgb(hex) {
  let h = String(hex).replace('#', '');
  if (h.length === 3) h = [...h].map(c => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export const rgbToHex = ([r, g, b]) => '#' + [r, g, b].map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');

/** WCAG relative luminance of an sRGB color (0–1). */
export function luminance(c) {
  const [r, g, b] = (typeof c === 'string' ? hexToRgb(c) : c).map(v => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a, b) {
  const la = typeof a === 'number' ? a : luminance(a), lb = typeof b === 'number' ? b : luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Contrast verdict for text over a background: big titles need 3:1, other text 4.5:1. */
export function contrastCheck(textColor, bgLuminances, big) {
  const worst = bgLuminances.reduce((w, l) => Math.min(w, contrastRatio(textColor, l)), Infinity);
  const need = big ? 3 : 4.5;
  return { ratio: worst, need, ok: worst >= need };
}

/** Seeded random generator (mulberry32). */
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** k-means over RGBA bytes (every `step`-th pixel). Returns [{hex, share}] sorted by share, largest first. */
export function samplePalette(rgba, k = 6, { step = 4, iterations = 12, seed = 7 } = {}) {
  const pts = [];
  for (let i = 0; i < rgba.length; i += 4 * step) if (rgba[i + 3] > 127) pts.push([rgba[i], rgba[i + 1], rgba[i + 2]]);
  if (!pts.length) return [];
  const rand = rng(seed);
  const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  // k-means++ seeding
  const cents = [pts[Math.floor(rand() * pts.length)].slice()];
  while (cents.length < Math.min(k, pts.length)) {
    const dist = pts.map(p => Math.min(...cents.map(c => d2(p, c))));
    const total = dist.reduce((s, v) => s + v, 0);
    if (!total) break;
    let r = rand() * total, i = 0;
    while ((r -= dist[i]) > 0 && i < pts.length - 1) i++;
    cents.push(pts[i].slice());
  }
  const assign = new Int32Array(pts.length);
  for (let it = 0; it < iterations; it++) {
    const sum = cents.map(() => [0, 0, 0, 0]);
    pts.forEach((p, i) => {
      let best = 0, bd = Infinity;
      cents.forEach((c, j) => { const d = d2(p, c); if (d < bd) { bd = d; best = j; } });
      assign[i] = best;
      const s = sum[best]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++;
    });
    sum.forEach((s, j) => { if (s[3]) cents[j] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
  }
  const counts = cents.map(() => 0);
  assign.forEach(a => counts[a]++);
  return cents.map((c, j) => ({ hex: rgbToHex(c), share: counts[j] / pts.length }))
    .filter(c => c.share > 0).sort((a, b) => b.share - a.share);
}

/** The k main colors of a small picture (RGBA bytes, e.g. 32×32), largest share first, as hex. */
export function dominantColors(rgba, k = 5) {
  return samplePalette(rgba, k, { step: 1, iterations: 10, seed: 5 }).map(c => c.hex);
}

/** Hue (0–360), saturation and lightness (0–1) of a color. */
export function hsl(c) {
  const [r, g, b] = (typeof c === 'string' ? hexToRgb(c) : c).map(v => v / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s, l };
}

const mixHex = (a, b, k) => { const A = hexToRgb(a), B = hexToRgb(b); return rgbToHex(A.map((v, i) => v + (B[i] - v) * k)); };
/** Push a color toward black (or white) until its luminance is below (or above) a target. */
function pushTo(hex, toward, ok) { let c = hex; for (let i = 0; i < 24 && !ok(luminance(c)); i++) c = mixHex(c, toward, 0.2); return c; }
const hueGap = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };
/** Turn a color's hue by deg degrees. */
function turnHue(hex, deg) {
  const { h, s, l } = hsl(hex), hh = ((h + deg) % 360 + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((hh / 60) % 2 - 1)), m = l - c / 2;
  const [R, G, B] = hh < 60 ? [c, x, 0] : hh < 120 ? [x, c, 0] : hh < 180 ? [0, c, x] : hh < 240 ? [0, x, c] : hh < 300 ? [x, 0, c] : [c, 0, x];
  return rgbToHex([R + m, G + m, B + m].map(v => v * 255));
}

/** A flyer palette [dark, main, accent, hot, light] from a picture's main colors (largest share first): dark is the
 *  darkest pushed below luminance 0.03, light the lightest pushed above 0.8, hot the most saturated (kept bright enough
 *  to read on dark), accent the next saturated color at least 35° of hue away (else hot turned 150°), main the most
 *  common of the rest. null without colors. */
export function paletteFromColors(colors) {
  const cs = (colors ?? []).filter(c => /^#[0-9a-f]{6}$/i.test(c));
  if (!cs.length) return null;
  const byLum = [...cs].sort((a, b) => luminance(a) - luminance(b));
  const dark = pushTo(byLum[0], '#000000', L => L < 0.03), light = pushTo(byLum.at(-1), '#ffffff', L => L > 0.8);
  const vivid = c => hsl(c).s * (1 - Math.abs(2 * hsl(c).l - 1)); // chroma: saturation that shows
  const bySat = [...cs].sort((a, b) => vivid(b) - vivid(a));
  let hot = bySat[0];
  if (vivid(hot) < 0.12) hot = turnHue('#ff5a3d', 0); // a grey picture: a warm signal color
  hot = pushTo(pushTo(hot, '#ffffff', L => L > 0.12), '#000000', L => L < 0.55);
  let accent = bySat.slice(1).find(c => vivid(c) > 0.08 && hueGap(hsl(c).h, hsl(hot).h) >= 35) ?? turnHue(hot, 150);
  accent = pushTo(accent, '#ffffff', L => L > 0.25);
  const used = new Set([dark, light, hot, accent].map(c => c.toLowerCase()));
  let main = cs.find(c => !used.has(c.toLowerCase()) && c !== byLum[0] && c !== byLum.at(-1)) ?? mixHex(hot, dark, 0.55);
  main = pushTo(pushTo(main, '#000000', L => L < 0.4), '#ffffff', L => L > 0.04);
  return [dark, main, accent, hot, light].map(c => c.toLowerCase());
}
