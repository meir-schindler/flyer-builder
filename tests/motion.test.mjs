// Sample-input tests for P3 (round 2) and Q3 (round 3: direction checkbox, any counts, notices, stacked motions): ∿ in both directions, flicker, color animation, Move/Size,
// motion presets, reset, older flyers converted, color blends and the text echo. Known inputs, known answers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { trackValue, applyTracks, animateLayer, colorTrackValue, speedNotices, trackNotices, motionNotices } from '../app/js/core/anim.js';
import { MOTION_PRESETS, presetsFor, presetsOn, applyPreset, removeMotion, resetMotion, upgradeDoc } from '../app/js/core/motion.js';
import { mixColor, shiftHue, gradientStops, gradientLine, gradientRadius, echoCopies, hasGradient } from '../app/js/core/paint.js';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ≈ ${b}`);

test('rotation swing goes both ways from 0 (angles wrap instead of stopping at the edge)', () => {
  const tr = { mode: 'swing', min: 0, max: 360, wrap: true, amount: 20 / 360, cycles: 1 };
  near(trackValue(0, tr, 2.5, 10), 10);    // quarter loop: +10°
  near(trackValue(0, tr, 7.5, 10), -10);   // three quarters: −10° (it used to stop at 0)
  near(trackValue(0, { ...tr, amount: -20 / 360 }, 2.5, 10), -10); // below 0: starts the other way
});

test('swing at the edge of a range swings away from the edge, keeping its full size', () => {
  const tr = { mode: 'swing', min: 0, max: 1, amount: 0.5, cycles: 1 }; // ±0.25
  near(trackValue(1, tr, 2.5, 10), 1);     // center moved to 0.75: top of the swing
  near(trackValue(1, tr, 7.5, 10), 0.5);   // bottom of the swing (it used to sit at 1 half the time)
  near(trackValue(1, tr, 0, 10), 0.75);
});

test('flicker: rests at the value, sometimes jumps away, same at the same moment', () => {
  const tr = { mode: 'flicker', min: 0, max: 1, amount: 0.4, cycles: 3 };
  const vals = Array.from({ length: 480 }, (_, i) => trackValue(1, tr, i / 32, 15));
  const low = vals.filter(v => Math.abs(v - 0.6) < 1e-9).length, high = vals.filter(v => v === 1).length;
  assert.equal(low + high, vals.length);       // only the two values
  assert.ok(low > 60 && low < 300, `${low}`); // about a third of the time away
  assert.equal(trackValue(1, tr, 3.3, 15), trackValue(1, tr, 3.3, 15));
});

test('color tracks: hue goes round and back, swing reaches the other color halfway, A to B', () => {
  near(parseInt(colorTrackValue('#ff0000', { kind: 'color', mode: 'hue', cycles: 1 }, 0, 12).slice(1), 16), 0xff0000);
  assert.equal(colorTrackValue('#ff0000', { kind: 'color', mode: 'hue', cycles: 1 }, 4, 12), '#00ff00'); // a third of the way: 120°
  assert.equal(colorTrackValue('#000000', { kind: 'color', mode: 'swing', to: '#ffffff', cycles: 1 }, 5, 10), '#ffffff');
  assert.equal(colorTrackValue('#000000', { kind: 'color', mode: 'ab', from: '#000000', to: '#ffffff', start: 0, dur: 1 }, 5, 10), '#ffffff');
  const out = applyTracks({ data: { color: '#ff0000' } }, { 'data.color': { kind: 'color', mode: 'hue', cycles: 1 } }, 6, 12);
  assert.equal(out.data.color, '#00ffff');
});

test('applyTracks keeps lists as lists (a Look slider: macros.1)', () => {
  const out = applyTracks({ macros: [0.6, 0.5] }, { 'macros.1': { mode: 'ab', min: 0, max: 1, from: 0, to: 1, start: 0, dur: 1 } }, 5, 10);
  assert.ok(Array.isArray(out.macros)); near(out.macros[1], 1); near(out.macros[0], 0.6);
});

test('Move and Size shift and scale the layer as it is drawn (text size too)', () => {
  const l = { id: 'm', type: 'text', x: 0.5, y: 0.5, w: 0.4, h: 0.2, data: { size: 0.1 }, dx: 0.1, dy: -0.05, scale: 1.5 };
  const a = animateLayer(l, 0, 15);
  near(a.x, 0.6); near(a.y, 0.45); near(a.w, 0.6); near(a.data.size, 0.15);
  assert.equal(l.w, 0.4);
});

test('motions are their own settings, stacked on the ∿ settings; Turntable only for 3D; reset clears all motion', () => {
  assert.ok(presetsFor('model').some(p => p.id === 'turntable'));
  assert.ok(!presetsFor('text').some(p => p.id === 'turntable'));
  const l = applyPreset(applyPreset({ type: 'shape', tracks: { opacity: { mode: 'swing' } } }, 'float'), 'spin');
  assert.deepEqual(Object.keys(l.tracks), ['opacity']); // the ∿ settings stay as they were
  assert.deepEqual(l.motions.map(m => m.id), ['float', 'spin']);
  applyPreset(l, 'spin'); assert.equal(l.motions.length, 2); // no doubles
  const pulse = applyPreset({ id: 'p', type: 'shape', x: 0.5, y: 0.5, w: 0.2, h: 0.2, data: {} }, 'pulse');
  near(animateLayer(pulse, 1.25, 15).w, 0.2 * 1.04); // a quarter of the first of 3 beats: +4%
  pulse.motions[0].strength = 2; near(animateLayer(pulse, 1.25, 15).w, 0.2 * 1.08); // strength 200%
  pulse.motions[0].reverse = true; near(animateLayer(pulse, 1.25, 15).w, 0.2 * 0.92); // the other way: shrinks first
  // stacked: a Rotation ∿ swing plus Spin both count
  const both = applyPreset({ id: 's', type: 'shape', x: 0, y: 0, w: 1, h: 1, data: {}, rotation: 0,
    tracks: { rotation: { mode: 'swing', min: 0, max: 360, wrap: true, amount: 20 / 360, cycles: 1 } } }, 'spin');
  near(animateLayer(both, 2.5, 10).rotation, 10 + 90);
  near(animateLayer(both, 2.5, 10).restRotation, 0);
  for (const p of MOTION_PRESETS) assert.ok(p.legacy().length > 0 && p.name && p.hint);
  const r = resetMotion({ ...pulse, anim: { in: 'fade' }, dx: 0.1, scale: 2, effects: [{ effect: 'blur', tracks: { radius: { mode: 'go' } } }] });
  assert.equal(r.motions, undefined); assert.equal(r.anim, undefined); assert.equal(r.dx, undefined); assert.equal(r.scale, undefined);
  assert.equal(r.effects[0].tracks, undefined);
  assert.equal(removeMotion(applyPreset({ type: 'text' }, 'sway'), 'sway').motions, undefined);
});

test('Breathe dips and comes back; Flicker only drops opacity; a 3D Turntable turns the model', () => {
  const b = applyPreset({ id: 'b', type: 'text', x: 0, y: 0, w: 1, h: 1, data: {}, opacity: 1 }, 'breathe');
  near(animateLayer(b, 0, 10).opacity, 1); near(animateLayer(b, 2.5, 10).opacity, 0.5); // 2 per loop: lowest at a quarter
  const f = applyPreset({ id: 'f', type: 'text', x: 0, y: 0, w: 1, h: 1, data: {}, opacity: 1 }, 'flicker');
  const vals = new Set(Array.from({ length: 300 }, (_, i) => +animateLayer(f, i / 20, 15).opacity.toFixed(6)));
  assert.deepEqual([...vals].sort(), [0.6, 1]);
  const m = applyPreset({ id: 'm', type: 'model', x: 0, y: 0, w: 1, h: 1, data: { yaw: 10 } }, 'turntable');
  near(animateLayer(m, 5, 20).data.yaw, 100);
});

test('older flyers: Keeps moving, 3D Turntable/Float, round-2 presets and negative "How far" are converted', () => {
  const doc = upgradeDoc({ duration: 15, layers: [
    { type: 'shape', anim: { in: 'fade', loop: 'float', loopAmount: 0.01, cycles: 2 }, data: {} },
    { type: 'model', data: { yaw: -62, spin: -30, float: 0.5 } },
    { type: 'model', data: { yaw: 0, spin: 0, float: 0 } },
    { type: 'image', data: {}, tracks: { dx: { mode: 'swing', min: -0.5, max: 0.5, amount: 0.04, cycles: 1 }, dy: { mode: 'swing', min: -0.5, max: 0.5, amount: 0.02, cycles: 2 },
      opacity: { mode: 'swing', min: 0, max: 1, amount: -0.3, cycles: 1 } }, effects: [{ tracks: { amount: { mode: 'flicker', amount: -0.5 } } }] }] });
  const [a, b, c, d] = doc.layers;
  assert.deepEqual(a.anim, { in: 'fade' });
  assert.deepEqual(a.motions, [{ id: 'float', strength: 1, cycles: 2 }]); assert.equal(a.tracks, undefined); // old Float = the Float motion
  assert.equal(b.tracks['data.yaw'].mode, 'go'); assert.equal(b.tracks['data.yaw'].cycles, 1); assert.equal(b.tracks['data.yaw'].reverse, true); // 30°/s × 15 s = 1¼ turns → 1
  assert.equal(b.tracks.dy.mode, 'swing');
  assert.ok(!('spin' in b.data) && !('float' in b.data));
  assert.equal(c.tracks, undefined);
  assert.deepEqual(d.motions.map(m => m.id), ['drift']); // Drift, not Float (Float is part of Drift)
  assert.deepEqual(Object.keys(d.tracks), ['opacity']);
  near(d.tracks.opacity.amount, 0.3); assert.equal(d.tracks.opacity.reverse, true);
  near(d.effects[0].tracks.amount.amount, 0.5); assert.equal(d.effects[0].tracks.amount.reverse, true);
  const before = JSON.stringify(doc);
  upgradeDoc(doc); assert.equal(JSON.stringify(doc), before); // running twice changes nothing
});

test('"The other way" checkbox is the direction; counts can be any number', () => {
  const tr = { mode: 'swing', min: 0, max: 360, wrap: true, amount: 20 / 360, cycles: 1 };
  near(trackValue(0, { ...tr, reverse: true }, 2.5, 10), -10);
  near(trackValue(0, { ...tr, cycles: 0.5 }, 5, 10), 10); // half a swing by the middle of the loop: at its top
  near(trackValue(0, { mode: 'go', min: 0, max: 360, cycles: 1.5 }, 10, 10), 180); // 1½ turns: ends half way round (a jump at the restart)
  near(trackValue(0, { mode: 'go', min: 0, max: 360, cycles: 100 }, 0.05, 10), 180);
});

test('notices: not whole, too fast for the frame rate, flashing (warnings, never limits)', () => {
  const kinds = (...a) => speedNotices(...a).map(n => n.kind);
  assert.deepEqual(kinds(3, { D: 15, fps: 30 }), []);
  assert.deepEqual(kinds(2.5, { D: 15, fps: 30 }), ['loop']);
  assert.deepEqual(kinds(225, { D: 15, fps: 30 }), []);           // 15 swings a second: just showable at 30 fps
  assert.deepEqual(kinds(226, { D: 15, fps: 30 }), ['fast']);
  assert.deepEqual(kinds(226, { D: 15, fps: 60 }), []);
  assert.deepEqual(kinds(45, { D: 15, fps: 30, flashes: true }), []); // exactly 3 a second
  assert.deepEqual(kinds(46, { D: 15, fps: 30, flashes: true }), ['flash']);
  assert.deepEqual(kinds(375, { D: 15, fps: 60, flashes: true }), ['flash']); // the owner's 25 Hz strobe at 60 fps: shown, with the warning
  assert.deepEqual(kinds(375, { D: 15, fps: 30, flashes: true }), ['fast', 'flash']);
  assert.match(speedNotices(375, { D: 15, fps: 30 })[0].text, /30 fps.*60 fps/);
  assert.deepEqual(trackNotices({ mode: 'flicker', cycles: 9 }, 'opacity', 15, 30).map(n => n.kind), ['flash']); // 9 × 16 × 0.35 / 15 ≈ 3.4 a second
  assert.deepEqual(trackNotices({ mode: 'swing', cycles: 60 }, 'rotation', 15, 30).map(n => n.kind), []); // turning isn't flashing
  assert.deepEqual(trackNotices({ mode: 'ab', cycles: 2.5 }, 'opacity', 15, 30), []);
  assert.deepEqual(motionNotices({ id: 'flicker', cycles: 10 }, MOTION_PRESETS.find(p => p.id === 'flicker'), 15, 30).map(n => n.kind), ['flash']);
});

test('color blends: mixing, hue turning, stops, and the line reaching the corners', () => {
  assert.equal(mixColor('#000000', '#ffffff', 0.5), '#808080');
  assert.equal(shiftHue('#ff0000', 240), '#0000ff');
  assert.equal(shiftHue('#808080', 90), '#808080'); // gray has no hue
  assert.deepEqual(gradientStops('#111111', { color2: '#222222' }), [[0, '#111111'], [1, '#222222']]);
  assert.deepEqual(gradientStops('#111111', { color2: '#222222', color3: '#333333' }).map(s => s[0]), [0, 0.5, 1]);
  const [x0, y0, x1, y1] = gradientLine(0, 100, 50);
  near(x0, -50); near(y0, 0); near(x1, 50); near(y1, 0);
  const d = gradientLine(45, 100, 100); near(d[2], 50); near(d[3], 50); // corner to corner, like the old QR blend
  near(gradientRadius(6, 8), 5);
  assert.ok(hasGradient({ gradient: 'radial' }) && !hasGradient({ gradient: 'none' }) && !hasGradient({}));
});

test('echo: copies farthest first, color modes, fade, older one-copy echo unchanged', () => {
  assert.deepEqual(echoCopies(null), []);
  assert.deepEqual(echoCopies({ color: '#c7aee6', x: 0.04, y: 0.04, width: 0.03 }), [{ dx: 0.04, dy: 0.04, color: '#c7aee6', alpha: 1 }]);
  const f = echoCopies({ color: '#000000', color2: '#ffffff', mode: 'fade', count: 3, x: 0.1, y: 0 });
  assert.deepEqual(f.map(c => c.color), ['#ffffff', '#808080', '#000000']); near(f[0].dx, 0.3); near(f[2].dx, 0.1);
  const h = echoCopies({ color: '#ff0000', mode: 'hue', hue: 240, count: 2 });
  assert.deepEqual(h.map(c => c.color), ['#0000ff', '#00ff00']);
  const a = echoCopies({ color: '#fff', count: 4, fade: 1 });
  near(a[0].alpha, 0); near(a[3].alpha, 0.75);
  assert.equal(echoCopies({ color: '#fff', count: 2.6 }).length, 3); // animated counts round to whole copies
});

test('presetsOn: the motions on a layer, in the order added', () => {
  const l = { type: 'image' };
  assert.deepEqual(presetsOn(l), []);
  applyPreset(l, 'spin'); applyPreset(l, 'drift');
  assert.deepEqual(presetsOn(l), ['spin', 'drift']);
  l.motions[0].cycles = 3; // changed by hand: still on
  assert.deepEqual(presetsOn(l), ['spin', 'drift']);
});

test('Spin on its axis (3D): a model-only motion that turns data.axisTurn, full turns per loop', () => {
  assert.ok(presetsFor('model').some(p => p.id === 'axisspin'));
  assert.ok(!presetsFor('image').some(p => p.id === 'axisspin'));
  const m = applyPreset({ id: 'm', type: 'model', x: 0, y: 0, w: 1, h: 1, data: { axisTurn: 10 } }, 'axisspin');
  assert.equal(animateLayer(m, 0, 20).data.axisTurn, 10);
  assert.equal(animateLayer(m, 5, 20).data.axisTurn, 100);
  assert.equal(animateLayer(m, 5, 20).data.yaw, undefined, 'the record-player turn is untouched');
});
