// Sample-input tests for app/js/core/anim.js (Reel motion): known inputs, known answers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { upgradeLayer } from '../app/js/core/motion.js';
import { loopRate, revealProgress, animateLayer, revealText, animateParams, effectsMove, coverTime, docMoves } from '../app/js/core/anim.js';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ≈ ${b}`);

test('loopRate: whole cycles per loop, never zero', () => {
  near(loopRate(0.3, 15), 5 / 15);      // 4.5 cycles -> 5 (rounds half up)
  near(loopRate(20 / 360, 15), 1 / 15); // 20°/s over 15 s = 0.83 turn -> 1 turn
  near(loopRate(0.01, 15), 1 / 15);     // tiny but moving -> 1 cycle, not frozen
  near(loopRate(-0.01, 15), -1 / 15);
  assert.equal(loopRate(0, 15), 0);
});

test('revealProgress: delay, length, and hiding again at the loop end', () => {
  const a = { in: 'fade', delay: 1, dur: 2 };
  near(revealProgress(a, 0.5, 15), 0); near(revealProgress(a, 2, 15), 0.5); near(revealProgress(a, 5, 15), 1);
  const o = { ...a, out: true };
  near(revealProgress(o, 14, 15), 0.5); near(revealProgress(o, 15, 15), 0);
  near(revealProgress({ in: 'none' }, 0, 15), 1);
});

test('animateLayer: rise moves down and fades; no anim returns the same object', () => {
  const l = { id: 'a', type: 'shape', x: 0.5, y: 0.5, w: 0.2, h: 0.2, opacity: 1, data: {} };
  assert.equal(animateLayer(l, 3, 15), l);
  const r = animateLayer({ ...l, anim: { in: 'rise', delay: 0, dur: 1, amount: 0.1 } }, 0, 15);
  near(r.y, 0.6); near(r.opacity, 0);
  const done = animateLayer({ ...l, anim: { in: 'rise', delay: 0, dur: 1 } }, 2, 15);
  near(done.y, 0.5); near(done.opacity, 1);
  assert.equal(l.y, 0.5); // the stored layer is untouched
});

test('animateLayer: typewriter on text sets reveal, on a shape falls back to fade', () => {
  const t = animateLayer({ id: 't', type: 'text', x: 0.5, y: 0.5, w: 1, h: 1, data: { size: 0.1 }, anim: { in: 'typewriter', dur: 2 } }, 1, 15);
  near(t.data.reveal, 0.5);
  const s = animateLayer({ id: 's', type: 'shape', x: 0.5, y: 0.5, w: 1, h: 1, data: {}, anim: { in: 'typewriter', dur: 2 } }, 1, 15);
  assert.equal(s.data.reveal, undefined); near(s.opacity, 1 - 0.5 ** 3);
});

test('animateLayer: an older pulse (converted on load) is back to its size at the loop end', () => {
  const l = upgradeLayer({ id: 'p', type: 'shape', x: 0.5, y: 0.5, w: 0.2, h: 0.2, data: {}, anim: { loop: 'pulse', loopAmount: 0.1, cycles: 3 } });
  near(animateLayer(l, 0, 15).w, 0.2); near(animateLayer(l, 15, 15).w, 0.2, 1e-12);
  near(animateLayer(l, 1.25, 15).w, 0.22); // a quarter of the first of 3 waves
});

test('revealText: typewriter keeps line breaks; glitch settles left to right', () => {
  assert.deepEqual(revealText(['SERIES', 'LIVE'], 0.5), ['SERIE', '']); // 5 of 10 letters
  assert.deepEqual(revealText(['AB', 'CD'], 1), ['AB', 'CD']);
  const g = revealText(['ABCD'], 1, 0.5, 0);
  assert.equal(g[0].slice(0, 2), 'AB'); assert.equal(g[0].length, 4);
  assert.deepEqual(revealText(['A B'], 1, 1, 0)[0][1], ' '); // spaces stay spaces
});

test('animateParams: swings around the value inside the range, back at loop end', () => {
  const defs = [{ key: 'amount', type: 'range', min: 0, max: 1 }];
  near(animateParams({ amount: 0.5 }, { key: 'amount', amount: 0.5, cycles: 1 }, defs, 0.25).amount, 0.75);
  near(animateParams({ amount: 0.9 }, { key: 'amount', amount: 1, cycles: 1 }, defs, 0.25).amount, 1); // clamped
  near(animateParams({ amount: 0.5 }, { key: 'amount', amount: 0.5, cycles: 2 }, defs, 1).amount, 0.5, 1e-12);
});

test('effectsMove, docMoves and coverTime', () => {
  assert.ok(effectsMove([{ look: 'zebra-signal', macros: [0.6, 0.5] }]));       // Motion defaults to 0.5
  assert.ok(!effectsMove([{ look: 'zebra-signal', macros: [0.6, 0.5, 0] }]));
  assert.ok(!effectsMove([{ effect: 'grain', params: {} }]));
  const doc = { duration: 15, globalEffects: [], layers: [
    { visible: true, anim: { in: 'fade', delay: 1, dur: 1 }, effects: [] }, { visible: true, anim: { in: 'rise', delay: 2.5, dur: 1 }, effects: [] }] };
  near(coverTime(doc), 3.8); assert.ok(docMoves(doc));
  near(coverTime({ ...doc, cover: 7 }), 7);
  near(coverTime({ duration: 15, layers: [] }), 0);
});

// ---------- animated settings (∿): swing, keep going, A to B ----------
import { trackValue, applyTracks, tracksMove } from '../app/js/core/anim.js';

test('track swing: rocks around the value and is back at the loop end', () => {
  const tr = { mode: 'swing', min: 0, max: 1, amount: 0.5, cycles: 1 };
  near(trackValue(0.5, tr, 0, 10), 0.5);
  near(trackValue(0.5, tr, 2.5, 10), 0.75); // quarter loop: + amount × range / 2
  near(trackValue(0.5, tr, 10, 10), 0.5);
  near(trackValue(0.9, tr, 2.5, 10), 1);    // kept inside the slider's range
});

test('track keep going: rotation makes whole turns and wraps round', () => {
  const tr = { mode: 'go', min: 0, max: 360, cycles: 2 };
  near(trackValue(0, tr, 2.5, 10), 180);
  near(trackValue(90, tr, 5, 10), 90);      // a full turn later: back where it started
  near(trackValue(0, { ...tr, reverse: true, cycles: 1 }, 2.5, 10), 270);
});

test('track A to B: eases from A to B, holds, and can go back before the loop ends', () => {
  const tr = { mode: 'ab', min: 0, max: 1, from: 0, to: 1, start: 1, dur: 2 };
  near(trackValue(0.7, tr, 0, 10), 0);
  near(trackValue(0.7, tr, 2, 10), 0.5);
  near(trackValue(0.7, tr, 5, 10), 1);
  near(trackValue(0.7, { ...tr, back: true }, 10, 10), 0);
});

test('applyTracks: nested settings change on a copy; the original stays', () => {
  const layer = { rotation: 0, data: { outline: { width: 0.02, color: '#fff' } }, tracks: { 'data.outline.width': { mode: 'ab', min: 0, max: 0.1, from: 0, to: 0.1, start: 0, dur: 1 } } };
  const out = applyTracks(layer, layer.tracks, 1, 10);
  near(out.data.outline.width, 0.1);
  assert.equal(out.data.outline.color, '#fff');
  assert.equal(layer.data.outline.width, 0.02);
  assert.ok(tracksMove(layer.tracks) && !tracksMove({}));
});

test('a layer or effect with a track counts as moving (Reels redraw it, MP4 export animates it)', () => {
  const still = { layers: [{ visible: true, type: 'shape', effects: [] }], globalEffects: [] };
  assert.equal(docMoves(still), false);
  assert.equal(docMoves({ ...still, layers: [{ ...still.layers[0], tracks: { rotation: { mode: 'go', min: 0, max: 360 } } }] }), true);
  assert.equal(effectsMove([{ effect: 'blur', params: {}, tracks: { radius: { mode: 'swing' } } }]), true);
  near(animateLayer({ id: 'a', x: 0.5, y: 0.5, w: 1, h: 1, rotation: 0, data: {}, tracks: { rotation: { mode: 'go', min: 0, max: 360 } } }, 5, 10).rotation, 180);
  const p = animateParams({ radius: 4 }, null, [{ key: 'radius', min: 0, max: 8 }], 0.5, { radius: { mode: 'ab', from: 0, to: 8, start: 0, dur: 1, min: 0, max: 8 } }, 5, 10);
  near(p.radius, 8);
});

test('A-to-B speed (ease): smooth start and end by default, fast start, slow start, steady; colors too', async () => {
  const { abProgress, trackValue, colorTrackValue, EASES, EASE_CHOICES } = await import('../app/js/core/anim.js');
  const tr = ease => ({ mode: 'ab', from: 0, to: 10, start: 2, dur: 4, ...(ease ? { ease } : {}) });
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);
  near(abProgress(tr(), 4, 30), 0.5); // halfway in time = halfway with smooth start and end
  near(abProgress(tr(), 3, 30), 4 * 0.25 ** 3); // slow start: a quarter of the time = 6.25 % of the way
  near(abProgress(tr('out'), 4, 30), 0.875); // fast start: 1 - 0.5³
  near(abProgress(tr('out'), 3, 30), 1 - 0.75 ** 3);
  near(abProgress(tr('in'), 4, 30), 0.125);
  near(abProgress(tr('steady'), 3, 30), 0.25);
  for (const e of [undefined, 'out', 'in', 'steady']) { near(abProgress(tr(e), 1, 30), 0); near(abProgress(tr(e), 6.5, 30), 1); } // still before and after
  near(trackValue(0, tr('out'), 4, 30), 8.75);
  assert.equal(colorTrackValue('#000000', { kind: 'color', mode: 'ab', from: '#000000', to: '#ffffff', start: 0, dur: 2, ease: 'steady' }, 1, 30), colorTrackValue('#000000', { kind: 'color', mode: 'ab', from: '#000000', to: '#ffffff', start: 0, dur: 2 }, 1, 30));
  assert.deepEqual(EASE_CHOICES.map(([k]) => k), Object.keys(EASES));
});
