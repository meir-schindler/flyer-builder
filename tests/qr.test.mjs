// Sample-input tests for core/qr.js: every dot and eye style, rasterised from its shapes, still scans (read back with
// jsQR, a dev-only reader), and the contrast warning knows dark-on-light from too-close colors.
import test from 'node:test';
import assert from 'node:assert/strict';
import jsQR from 'jsqr';
import { qrMatrix, qrShapes, contrast, qrWarnings, QR_DOTS, QR_EYES } from '../app/js/core/qr.js';
import { qrText, asWebAddress } from '../app/js/core/qr.js';

/** Paint shapes (module units) black on white at px pixels per module, with a margin of q modules. */
function raster(m, shapes, px = 6, q = 3) {
  const size = (m.n + q * 2) * px, data = new Uint8ClampedArray(size * size * 4).fill(255);
  const ink = (X, Y) => { const i = (Y * size + X) * 4; data[i] = data[i + 1] = data[i + 2] = 0; };
  const inRound = (x, y, s, r) => { // point inside a rounded rect {x,y,w,h,r}
    const rr = Array.isArray(s.r) ? Math.max(...s.r) : s.r ?? 0;
    if (x < s.x || y < s.y || x > s.x + s.w || y > s.y + s.h) return false;
    const cx = Math.max(s.x + rr, Math.min(s.x + s.w - rr, x)), cy = Math.max(s.y + rr, Math.min(s.y + s.h - rr, y));
    return (x - cx) ** 2 + (y - cy) ** 2 <= rr * rr + 1e-9; void r;
  };
  const inside = (s, x, y) => {
    if (s.k === 'rect') return inRound(x, y, s);
    if (s.k === 'circle') return (x - s.x) ** 2 + (y - s.y) ** 2 <= s.r * s.r;
    if (s.k === 'poly') { let c = false; const p = s.pts; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; }
    if (s.k === 'ring') {
      const r = s.eye === 'circle' ? s.s / 2 : s.eye === 'rounded' || s.eye === 'leaf' ? 2 : 0;
      const outer = { x: s.x, y: s.y, w: s.s, h: s.s, r }, inner = { x: s.x + s.t, y: s.y + s.t, w: s.s - 2 * s.t, h: s.s - 2 * s.t, r: Math.max(0, r - s.t) };
      return inRound(x, y, outer) && !inRound(x, y, inner);
    }
    return false;
  };
  for (let Y = 0; Y < size; Y++) for (let X = 0; X < size; X++) {
    const x = (X + 0.5) / px - q, y = (Y + 0.5) / px - q;
    if (shapes.some(s => inside(s, x, y))) ink(X, Y);
  }
  return { data, size };
}

const URL_ = 'https://example.com/series-episode-007?ref=flyer';

for (const [dots] of QR_DOTS) for (const [eyes] of QR_EYES) {
  test(`QR scans: ${dots} dots, ${eyes} eyes`, () => {
    const m = qrMatrix(URL_, 'M');
    const { data, size } = raster(m, qrShapes(m, { dots, eyes }));
    assert.equal(jsQR(data, size, size)?.data, URL_);
  });
}

test('QR with a cleared middle (logo) still scans at the sturdiest level', () => {
  const m = qrMatrix(URL_, 'H'), s = Math.round(m.n * 0.22), c = Math.round((m.n - s) / 2);
  const { data, size } = raster(m, qrShapes(m, { dots: 'rounded', eyes: 'rounded' }, { x: c, y: c, s }));
  assert.equal(jsQR(data, size, size)?.data, URL_);
});

test('QR keeps non-English letters (UTF-8)', () => {
  const t = 'Café Ñandú ✦';
  const m = qrMatrix(t, 'M');
  const { data, size } = raster(m, qrShapes(m, {}));
  assert.equal(jsQR(data, size, size)?.data, t);
});

test('empty text gives no code', () => { assert.equal(qrMatrix('', 'M'), null); });

test('contrast: black on white is 21, equal colors are 1', () => {
  assert.equal(Math.round(contrast('#000000', '#ffffff')), 21);
  assert.equal(contrast('#777777', '#777777'), 1);
});

test('warnings: fine code has none; close colors and empty text are flagged', () => {
  assert.deepEqual(qrWarnings({ color: '#111111', bgColor: '#ffffff' }, URL_), []);
  assert.equal(qrWarnings({ color: '#bbbbbb', bgColor: '#ffffff' }, URL_).length, 1);
  assert.match(qrWarnings({}, '')[0], /empty/);
});

test('qrWarnings: a light third blend color counts too (P3)', () => {
  const base = { color: '#000000', color2: '#222222', gradient: 'linear', bg: true, bgColor: '#ffffff', margin: 2 };
  assert.ok(!qrWarnings(base, 'https://x.y').some(w => /too close/.test(w)));
  assert.ok(qrWarnings({ ...base, color3: '#f4f4f4' }, 'https://x.y').some(w => /too close/.test(w)));
});

test('qr: a link on a later date is found, bare addresses get https://', () => {
  assert.equal(qrText({ text: '{link}' }, [{ link: '' }, { link: 'example.com/tix' }]), 'https://example.com/tix');
  assert.equal(qrText({}, [{ link: 'https://a.co' }]), 'https://a.co');
  assert.equal(asWebAddress('www.series.events'), 'https://www.series.events');
  assert.equal(asWebAddress('mailto:a@b.co'), 'mailto:a@b.co');
  assert.equal(asWebAddress('Doors at 9'), 'Doors at 9');
  assert.equal(asWebAddress('hello'), 'hello');
  assert.equal(qrText({ text: '{link}' }, [{}]), '');
});
