// Sample-input tests for "Place on surface" maths (app/js/core/surface.js): corner pins and the sphere, with known answers.
import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { squareToQuad, quadToQuad, inv3, applyH, boxCorners, defaultPins, pinsOf, sphereBack, sphereToSource, sphereView,
  sphereCentreFromView, resolveSurface, onSurface } from '../app/js/core/surface.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);
const nearPt = (p, q, eps = 1e-9) => { near(p[0], q[0], eps); near(p[1], q[1], eps); };

test('surface: a square onto a square is a plain scale and shift', () => {
  const H = quadToQuad([[0, 0], [1, 0], [1, 1], [0, 1]], [[2, 3], [4, 3], [4, 5], [2, 5]]);
  nearPt(applyH(H, 0.5, 0.5), [3, 4]);
  nearPt(applyH(H, 0.25, 1), [2.5, 5]);
});

test('surface: unit square onto a trapezoid (known projective map)', () => {
  // top edge 0.25…0.75 at y 0, bottom edge 0…1 at y 1: a floor seen in perspective.
  const q = [[0.25, 0], [0.75, 0], [1, 1], [0, 1]];
  const H = squareToQuad(q);
  q.forEach((p, i) => nearPt(applyH(H, [0, 1, 1, 0][i], [0, 0, 1, 1][i]), p));
  // known answer: g = 0, h = -0.5 → w = 1 - v/2; the centre (0.5, 0.5) lands at (0.5, 1/3): the far (narrow) half looks shorter
  near(H[6], 0); near(H[7], -0.5);
  nearPt(applyH(H, 0.5, 0.5), [0.5, 1 / 3]);
  // and the inverse takes it back
  nearPt(applyH(inv3(H), 0.5, 1 / 3), [0.5, 0.5]);
});

test('surface: a box pinned onto the Deep Space console screen hits the four screen corners', () => {
  const box = { x: 0.5, y: 0.714, w: 0.66, h: 0.262 }, aspect = 9 / 16;
  const screen = [[0.204, 0.58], [0.798, 0.58], [0.865, 0.848], [0.136, 0.848]];
  const H = quadToQuad(boxCorners(box, aspect), screen);
  boxCorners(box, aspect).forEach((c, i) => nearPt(applyH(H, ...c), screen[i], 1e-9));
  const res = resolveSurface({ ...box, surface: { mode: 'flat', ...Object.fromEntries(['tl', 'tr', 'br', 'bl'].map((k, i) => [k, { x: screen[i][0], y: screen[i][1] }])) } },
    null, [], 0, 30, 30, aspect);
  assert.equal(res, null); // `now` missing → nothing to draw
});

test('surface: box corners follow rotation in a non-square flyer', () => {
  const c = boxCorners({ x: 0.5, y: 0.5, w: 0.2, h: 0.1, rotation: 90 }, 0.5); // flyer twice as tall as wide
  // h = 0.1 of the height = 0.2 width units (half: 0.1); turned 90° clockwise, the top-left corner (-0.1, -0.1) goes to
  // (+0.1, -0.1) width units = x 0.6, y 0.5 - 0.1 × 0.5 = 0.45 (shares)
  nearPt(c[0], [0.6, 0.45], 1e-12);
  const pins = defaultPins({ x: 0.5, y: 0.5, w: 0.2, h: 0.1 }, 0.5);
  assert.deepEqual(pinsOf(pins), [[0.4, 0.45], [0.6, 0.45], [0.6, 0.55], [0.4, 0.55]]);
});

test('surface: flat resolve with pins = box is the identity', () => {
  const l = { x: 0.3, y: 0.6, w: 0.4, h: 0.2, surface: { mode: 'flat', ...defaultPins({ x: 0.3, y: 0.6, w: 0.4, h: 0.2 }, 0.8) } };
  const r = resolveSurface(l, l, [], 0, 15, 30, 0.8);
  assert.equal(r.mode, 1);
  nearPt(applyH(r.inv, 0.21, 0.67), [0.21, 0.67], 1e-6);
  assert.equal(resolveSurface({ ...l, surface: { mode: 'off' } }, { ...l, surface: { mode: 'off' } }, [], 0, 15, 30, 0.8), null);
});

test('surface: sphere centre and a point 30° round (known answers)', () => {
  const ball = { cx: 0.5, cy: 0.5, r: 0.2 }, back = sphereBack(0, 0, 0);
  nearPt(sphereToSource(ball, ball, back, 0.5, 0.5), [0.5, 0.5]);
  // half a radius to the right is 30° of longitude round: π/6 of the radius along the flat picture
  nearPt(sphereToSource(ball, ball, back, 0.6, 0.5), [0.5 + Math.PI / 6 * 0.2, 0.5]);
  // half a radius up is 30° of latitude
  nearPt(sphereToSource(ball, ball, back, 0.5, 0.4), [0.5, 0.5 - Math.PI / 6 * 0.2]);
  assert.equal(sphereToSource(ball, ball, back, 0.75, 0.5), null); // off the ball
  // Turn 30°: the words move right, so the middle of the ball now shows a point 30° to the left of the picture's centre
  nearPt(sphereToSource(ball, ball, sphereBack(30, 0, 0), 0.5, 0.5), [0.5 - Math.PI / 6 * 0.2, 0.5]);
  // Tilt 30°: the top tips towards you, so the middle shows a point 30° above the centre
  nearPt(sphereToSource(ball, ball, sphereBack(0, 30, 0), 0.5, 0.5), [0.5, 0.5 - Math.PI / 6 * 0.2]);
  // facing: 1 in the middle, smaller towards the edge
  near(sphereToSource(ball, ball, back, 0.5, 0.5)[2], 1);
  near(sphereToSource(ball, ball, back, 0.6, 0.5)[2], Math.sqrt(0.75));
});

test('surface: a ball riding on a 3D layer moves and grows with it, and a centre drag undoes the ride', () => {
  const model = { id: 'm', type: 'model', visible: true, x: 0.5, y: 0.3, w: 0.6, h: 0.4, data: {},
    tracks: { dx: { mode: 'ab', from: 0, to: -0.2, start: 0, dur: 10 }, scale: { mode: 'ab', from: 1, to: 2, start: 0, dur: 10 } } };
  const text = { id: 't', type: 'text', visible: true, x: 0.5, y: 0.35, w: 0.3, h: 0.03, data: {},
    surface: { mode: 'sphere', cx: 0.5, cy: 0.3, r: 0.2, follow: 'm' } };
  const r0 = resolveSurface(text, text, [model, text], 0, 10, 30, 1);
  assert.deepEqual(r0.view, { cx: 0.5, cy: 0.3, r: 0.2 });
  const r1 = resolveSurface(text, text, [model, text], 10, 10, 30, 1); // model moved left 0.2 and doubled
  assert.deepEqual(r1.view, { cx: 0.3, cy: 0.3, r: 0.4 });
  assert.deepEqual(r1.rest, { cx: 0.5, cy: 0.3, r: 0.2 });
  // a point on the text's flat picture lands at the same latitude/longitude on the bigger ball
  const back = r1.back;
  nearPt(sphereToSource(r1.view, r1.rest, back, 0.3, 0.3), [0.5, 0.3], 1e-6);
  const f = { raw: model, now: { ...model, x: 0.3, h: 0.8 } };
  const c = sphereCentreFromView(0.4, 0.3, f);
  near(c.cx, 0.55); near(c.cy, 0.3);
  near(sphereView({ ...text.surface, ...c }, 1, f).cx, 0.4);
  assert.ok(onSurface(text, 0.3, 0.3, [model, text], 10, 10, 30, 1));
  assert.ok(!onSurface(text, 0.75, 0.3, [model, text], 10, 10, 30, 1));
});

test('surface: a template keeps a ball riding on its 3D layer (ids change, the link holds)', async () => {
  const { fromTemplate, toTemplate } = await import('../app/js/core/doc.js');
  const tpl = { format: 'reel', layers: [{ type: 'model', name: 'Planet', x: 0.5, y: 0.3, w: 0.6, h: 0.4, data: {} },
    { type: 'text', name: 'Venue', x: 0.5, y: 0.3, w: 0.3, h: 0.03, data: { text: 'x' }, surface: { mode: 'sphere', cx: 0.5, cy: 0.3, r: 0.2, follow: '@0' } }] };
  const doc = fromTemplate(tpl, 'reel');
  assert.equal(doc.layers[1].surface.follow, doc.layers[0].id);
  const again = toTemplate(doc, 'Mine');
  assert.equal(again.layers[1].surface.follow, '@0');
  assert.equal(fromTemplate(again, 'reel').layers[1].surface.follow !== doc.layers[0].id, true); // new ids again, still linked
});

test('surface: ball and pin settings animate like any other setting (∿ tracks)', async () => {
  const { animateLayer } = await import('../app/js/core/anim.js');
  const l = { id: 'a', type: 'text', x: 0.5, y: 0.5, w: 0.3, h: 0.05, data: {},
    surface: { mode: 'sphere', cx: 0.5, cy: 0.5, r: 0.2, turn: 0, tl: { x: 0.1, y: 0.1 } },
    tracks: { 'surface.turn': { mode: 'ab', min: -180, max: 180, from: -90, to: 0, start: 0, dur: 10 },
      'surface.tl.x': { mode: 'ab', min: -0.5, max: 1.5, from: 0, to: 0.2, start: 0, dur: 10 } } };
  assert.equal(animateLayer(l, 0, 10).surface.turn, -90);
  assert.equal(animateLayer(l, 10, 10).surface.turn, 0);
  near(animateLayer(l, 10, 10).surface.tl.x, 0.2);
  assert.equal(l.surface.turn, 0); // the stored layer is untouched
});

test('a ball riding on a 3D layer turns with it: Spin on its axis, tilt and turntable (turnWith, poseMatrix)', async () => {
  const { turnWith, poseMatrix } = await import('../app/js/core/surface.js');
  const near = (m, n) => m.forEach((v, i) => assert.ok(Math.abs(v - n[i]) < 1e-6, `${m} ≈ ${n}`));
  const spinning = (data, track) => ({ id: 'p', type: 'model', visible: true, x: 0.5, y: 0.4, w: 0.5, h: 0.3, data, tracks: track });
  const words = (follow, s = {}) => ({ id: 'w', type: 'text', x: 0.5, y: 0.4, w: 0.4, h: 0.05, data: {}, surface: { mode: 'sphere', cx: 0.5, cy: 0.4, r: 0.2, turn: 0, tilt: 0, lean: 0, follow, ...s } });
  // model spins 0 → 90° on its own (upright) axis: the words turn 90° with it
  const planet = spinning({ axisTurn: 0 }, { 'data.axisTurn': { mode: 'ab', from: 0, to: 90, start: 0, dur: 10, ease: 'steady' } });
  const w = words('p');
  near(resolveSurface(w, w, [planet, w], 10, 30, 30, 0.5625).back, sphereBack(90, 0, 0));
  near(resolveSurface(w, w, [planet, w], 5, 30, 30, 0.5625).back, sphereBack(45, 0, 0));
  // tilted planet (tilt 20) spinning on its axis = ball with the same tilt turning: still on the planet's own axis
  const tilted = spinning({ pitch: 20, axisTurn: 0 }, { 'data.axisTurn': { mode: 'ab', from: 0, to: 90, start: 0, dur: 10 } });
  const wt = words('p', { tilt: 20 });
  near(resolveSurface(wt, wt, [tilted, wt], 10, 30, 30, 0.5625).back, sphereBack(90, 20, 0));
  // a planet that doesn't turn leaves the words exactly as placed; so does a ball that follows nothing
  const still = spinning({ pitch: 20, yaw: 30, axisTurn: 15 });
  assert.deepEqual(resolveSurface(wt, wt, [still, wt], 4, 30, 30, 0.5625).back, sphereBack(0, 20, 0).map(v => +v.toPrecision(7)));
  assert.deepEqual(turnWith(sphereBack(10, 0, 0), null), sphereBack(10, 0, 0));
  // poseMatrix: spin first, then roll, tilt, turn (as the 3D view): the model's up axis after tilt 90 points at you
  near(poseMatrix({ pitch: 90 }).filter((_, i) => i % 3 === 1), [0, 0, 1]);
  near(poseMatrix({ axisTurn: 90 }), [0, 0, 1, 0, 1, 0, -1, 0, 0]);
});
