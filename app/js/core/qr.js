// QR codes: the module grid for a text (via the vendored qrcode-generator) and the shapes that draw it in a style.
// Does: qrMatrix(text, level) -> { n, dark(r, c) }; qrShapes(matrix, style) -> shapes in module units (0..n) that
//       layers2d.js paints and the tests rasterise and scan; contrast() for the "will it scan?" warning.
// Reads: style = { dots: 'square'|'dots'|'rounded'|'diamond'|'bars'|'tiny', eyes: 'square'|'rounded'|'circle'|'leaf' }.
// Assumes: pure (no DOM), so node tests can import it. Text is encoded as UTF-8 bytes.
import qrcode from '../../vendor/qrcode/qrcode.mjs';
import { fillSlots } from './slots.js';

qrcode.stringToBytes = s => [...new TextEncoder().encode(s)]; // the library's default only keeps Latin-1

export const QR_DOTS = [['square', 'Squares'], ['rounded', 'Liquid (joined)'], ['dots', 'Dots'], ['diamond', 'Diamonds'], ['bars', 'Bars'], ['tiny', 'Pixels']];
export const QR_EYES = [['square', 'Square'], ['rounded', 'Rounded'], ['circle', 'Circle'], ['leaf', 'Leaf']];
export const QR_LEVELS = [['M', 'Normal'], ['Q', 'Sturdy'], ['H', 'Sturdiest (needed with a logo)']];

/** The QR grid for a text, or null when the text is empty or too long. */
export function qrMatrix(text, level = 'M') {
  if (!text) return null;
  try {
    const q = qrcode(0, level);
    q.addData(text, 'Byte');
    q.make();
    const n = q.getModuleCount();
    return { n, dark: (r, c) => r >= 0 && c >= 0 && r < n && c < n && q.isDark(r, c) };
  } catch { return null; }
}

/** Is (r, c) part of one of the three corner squares ("eyes")? */
export const inEye = (n, r, c) => (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);

/** Shapes in module units: { k: 'rect', x, y, w, h, r? } | { k: 'circle', x, y, r } | { k: 'poly', pts } |
 *  { k: 'ring', x, y, s, t, eye } (an eye's outer frame: size s, thickness t). eye = 'eye' marks eye parts (own color).
 *  clear = { x, y, s } leaves the middle empty for a logo. */
export function qrShapes(m, style = {}, clear = null) {
  const out = [], n = m.n, dots = style.dots ?? 'square', eyes = style.eyes ?? 'square';
  const cleared = (r, c) => clear && c + 1 > clear.x && c < clear.x + clear.s && r + 1 > clear.y && r < clear.y + clear.s;
  const on = (r, c) => m.dark(r, c) && !inEye(n, r, c) && !cleared(r, c);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (!on(r, c)) continue;
    if (dots === 'square') out.push({ k: 'rect', x: c, y: r, w: 1, h: 1 });
    else if (dots === 'dots') out.push({ k: 'circle', x: c + 0.5, y: r + 0.5, r: 0.45 });
    else if (dots === 'tiny') out.push({ k: 'rect', x: c + 0.12, y: r + 0.12, w: 0.76, h: 0.76 });
    else if (dots === 'diamond') out.push({ k: 'poly', pts: [[c + 0.5, r - 0.02], [c + 1.02, r + 0.5], [c + 0.5, r + 1.02], [c - 0.02, r + 0.5]] });
    else if (dots === 'rounded') { // circles joined to their right and lower neighbors: a liquid look
      out.push({ k: 'circle', x: c + 0.5, y: r + 0.5, r: 0.5 });
      if (on(r, c + 1)) out.push({ k: 'rect', x: c + 0.5, y: r, w: 1, h: 1 });
      if (on(r + 1, c)) out.push({ k: 'rect', x: c, y: r + 0.5, w: 1, h: 1 });
    } else if (dots === 'bars') { // vertical runs become rounded bars
      if (on(r - 1, c)) continue;
      let len = 1; while (on(r + len, c)) len++;
      out.push({ k: 'rect', x: c + 0.1, y: r + 0.05, w: 0.8, h: len - 0.1, r: 0.4 });
    }
  }
  for (const [ey, ex] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    out.push({ k: 'ring', x: ex, y: ey, s: 7, t: 1, eye: eyes });
    const inner = { x: ex + 2, y: ey + 2, w: 3, h: 3 };
    if (eyes === 'circle') out.push({ k: 'circle', x: ex + 3.5, y: ey + 3.5, r: 1.5, eye: true });
    else out.push({ k: 'rect', ...inner, r: eyes === 'rounded' ? 0.9 : eyes === 'leaf' ? [1.4, 0.2, 1.4, 0.2] : 0, eye: true });
  }
  return out;
}

/** WCAG contrast ratio of two #rrggbb colors (1 to 21). Phones want about 3 or more, dark code on a light ground. */
export function contrast(a, b) {
  const lum = hex => {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? '');
    if (!m) return 0;
    const v = [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16) / 255).map(x => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** Plain-language problems that could stop a phone reading the code ([] when it should scan). */
/** What a QR layer encodes: its text with slots filled from the first date, or (when that comes out empty) from the
 *  first date that has it, e.g. a Link typed on date 2 only. A bare web address ("example.com/tix") gets https://
 *  in front, or phones read it as plain text instead of offering to open it (round 4). */
export function qrText(d, events = []) {
  const tpl = d.text ?? '{link}';
  let text = '';
  for (const ev of events.length ? events : [{}]) { text = fillSlots(tpl, ev).trim(); if (text) break; }
  return asWebAddress(text);
}
export function asWebAddress(text) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(text) || /\s/.test(text)) return text; // has a scheme (https:, mailto:, tel:…) or is a sentence
  return /^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(\/\S*)?$/i.test(text) ? 'https://' + text : text;
}

export function qrWarnings(d, text) {
  const w = [];
  if (!text) w.push('The QR code is empty: fill in Event details → Link, or type an address.');
  else if (!qrMatrix(text, d.logo ? 'H' : d.level ?? 'M')) w.push('This address is too long for a QR code.');
  const bg = d.bg === false ? null : d.bgColor ?? '#ffffff';
  if (bg) {
    if (contrast(d.color ?? '#000000', bg) < 3 || (d.gradient && d.gradient !== 'none' && (contrast(d.color2 ?? d.color ?? '#000000', bg) < 3 || (d.color3 && contrast(d.color3, bg) < 3)))) w.push('The code and its background are too close in color; phones may not read it.');
  } else w.push('No background behind the code: it only scans if what is behind it is plain and much lighter (or darker).');
  if ((d.margin ?? 2) < 1) w.push('Leave a little margin around the code so phones can find its edge.');
  return w;
}
