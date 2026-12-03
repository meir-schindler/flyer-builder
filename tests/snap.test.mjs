// Sample-input tests for app/js/core/snap.js (smart guides, shared box) and app/js/core/sets.js (named sets),
// plus sets surviving a template round trip and old files without sets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bbox, unionBox, snapTargets, snapBox, snapValue, resizeBox, scaleInto } from '../app/js/core/snap.js';
import { makeSet, removeSet, editSet, leaveSet, setLayerIds, setOf, pruneSets, nextSetColor, SET_COLORS } from '../app/js/core/sets.js';
import { newDoc, newLayer, toTemplate, fromTemplate, checkTemplate } from '../app/js/core/doc.js';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ≉ ${b}`);
const nearBox = (a, b) => { for (const k of ['l', 'r', 't', 'b']) near(a[k], b[k]); };

test('bbox: upright, and rotated 90° on a non-square canvas', () => {
  nearBox(bbox({ x: 0.5, y: 0.5, w: 0.2, h: 0.1 }), { l: 0.4, r: 0.6, t: 0.45, b: 0.55 });
  // 0.2 × 0.1 of a 1000 × 500 canvas = 200 × 50 px; turned 90° it is 50 × 200 px = 0.05 × 0.4
  nearBox(bbox({ x: 0.5, y: 0.5, w: 0.2, h: 0.1, rotation: 90 }, 1000, 500), { l: 0.475, r: 0.525, t: 0.3, b: 0.7 });
  nearBox(unionBox([{ x: 0.2, y: 0.2, w: 0.2, h: 0.2 }, { x: 0.7, y: 0.6, w: 0.2, h: 0.4 }]), { l: 0.1, r: 0.8, t: 0.1, b: 0.8 });
});

test('snapBox: to the flyer center, its edges, and another layer', () => {
  const t = snapTargets([{ x: 0.3, y: 0.8, w: 0.2, h: 0.1 }]); // other layer: l 0.2, r 0.4, t 0.75, b 0.85
  // a box whose center is 0.503 snaps 0.003 left to the flyer center
  let s = snapBox({ l: 0.453, r: 0.553, t: 0.1, b: 0.2 }, t, 0.01);
  near(s.dx, -0.003); assert.deepEqual(s.guides, [{ axis: 'x', at: 0.5 }]); assert.equal(s.dy, 0);
  // left edge 0.005 from the flyer's left edge
  s = snapBox({ l: 0.005, r: 0.105, t: 0.3, b: 0.32 }, t, 0.01); near(s.dx, -0.005);
  // bottom edge 0.744 lines up with the other layer's top 0.75
  s = snapBox({ l: 0.6, r: 0.7, t: 0.644, b: 0.744 }, t, 0.01); near(s.dy, 0.006); assert.deepEqual(s.guides, [{ axis: 'y', at: 0.75 }]);
  // too far from everything: no snap, no guides
  s = snapBox({ l: 0.62, r: 0.68, t: 0.62, b: 0.66 }, t, 0.01); assert.deepEqual(s, { dx: 0, dy: 0, guides: [] });
  // the closest target wins
  s = snapBox({ l: 0.397, r: 0.507, t: 0.02, b: 0.03 }, t, 0.01); near(s.dx, 0.003); // left 0.397 → 0.4 (0.003) beats right 0.507 → 0.5 (0.007)
});

test('snapValue: a dragged edge', () => {
  assert.deepEqual(snapValue(0.996, [0, 0.5, 1], 0.01, 'x'), { v: 1, guide: { axis: 'x', at: 1 } });
  assert.deepEqual(snapValue(0.7, [0, 0.5, 1], 0.01, 'y'), { v: 0.7, guide: null });
});

test('resizeBox: opposite corner stays, ⇧ keeps proportions', () => {
  const box = { l: 0.2, r: 0.4, t: 0.2, b: 0.3 };
  nearBox(resizeBox(box, 1, 1, 0.6, 0.5), { l: 0.2, t: 0.2, r: 0.6, b: 0.5 });
  nearBox(resizeBox(box, -1, -1, 0.1, 0.1), { l: 0.1, t: 0.1, r: 0.4, b: 0.3 });
  nearBox(resizeBox(box, 1, 1, 0.6, 0.25, true), { l: 0.2, t: 0.2, r: 0.6, b: 0.4 }); // ×2 both ways
});

test('scaleInto: two shapes doubled together from the top-left corner', () => {
  const a = { x: 0.25, y: 0.25, w: 0.1, h: 0.1 }, b = { x: 0.45, y: 0.35, w: 0.1, h: 0.1, rotation: 45 };
  const from = { l: 0.2, t: 0.2, r: 0.5, b: 0.4 }, to = { l: 0.2, t: 0.2, r: 0.8, b: 0.6 };
  const [na, nb] = scaleInto([a, b], from, to);
  near(na.x, 0.3); near(na.y, 0.3); near(na.w, 0.2); near(na.h, 0.2); near(na.scale, 2);
  near(nb.x, 0.7); near(nb.y, 0.5); near(nb.w, 0.2); near(nb.h, 0.2);
  // stretched only sideways: upright layers stretch, a rotated one keeps its shape (scales by the mean)
  const [sa, sb] = scaleInto([a, b], from, { l: 0.2, t: 0.2, r: 0.8, b: 0.4 });
  near(sa.w, 0.2); near(sa.h, 0.1); near(sb.w, 0.1 * Math.SQRT2); near(sb.h, 0.1 * Math.SQRT2);
});

const docWith = n => { const d = newDoc(); d.layers = Array.from({ length: n }, (_, i) => newLayer('shape', { name: 'S' + i })); return d; };

test('sets: make, select, rename, recolor, take apart; order never changes', () => {
  const d = docWith(4), ids = d.layers.map(l => l.id), order = ids.join();
  const s = makeSet(d, [ids[0], ids[2]], '  Logo ');
  assert.equal(s.name, 'Logo'); assert.equal(s.color, SET_COLORS[0]);
  assert.deepEqual(setLayerIds(d, s.id), [ids[0], ids[2]]);
  assert.equal(setOf(d, d.layers[2]).name, 'Logo'); assert.equal(setOf(d, d.layers[1]), null);
  assert.equal(nextSetColor(d), SET_COLORS[1]);
  editSet(d, s.id, { name: 'Brand', color: '#123456' }); assert.equal(d.sets[0].name, 'Brand'); assert.equal(d.sets[0].color, '#123456');
  editSet(d, s.id, { name: '   ' }); assert.equal(d.sets[0].name, 'Brand'); // a blank name keeps the old one
  // a layer moves to a new set; the old set keeps the rest
  const s2 = makeSet(d, [ids[2], ids[3]], 'Stars');
  assert.deepEqual(setLayerIds(d, s.id), [ids[0]]); assert.deepEqual(setLayerIds(d, s2.id), [ids[2], ids[3]]);
  leaveSet(d, [ids[0]]); assert.equal(d.sets.length, 1, 'an empty set disappears');
  removeSet(d, s2.id); assert.equal(d.sets.length, 0); assert.ok(d.layers.every(l => !l.set));
  assert.equal(d.layers.map(l => l.id).join(), order);
});

test('sets: pruning after deleting layers, and old docs without sets', () => {
  const d = docWith(3), ids = d.layers.map(l => l.id);
  makeSet(d, ids.slice(0, 2), 'A');
  d.layers = d.layers.filter(l => !ids.slice(0, 2).includes(l.id)); pruneSets(d);
  assert.deepEqual(d.sets, []);
  const old = { layers: [{ id: 'x', set: 'gone' }] }; pruneSets(old);
  assert.deepEqual(old.sets, []); assert.equal(old.layers[0].set, undefined);
});

test('sets survive Save as template and Open; old templates load with no sets', () => {
  const d = docWith(3), ids = d.layers.map(l => l.id);
  const s = makeSet(d, [ids[1], ids[2]], 'Pair', '#4fd0ff');
  const t = checkTemplate(JSON.parse(JSON.stringify(toTemplate(d, 'Mine')))).template;
  assert.deepEqual(t.sets, [{ id: s.id, name: 'Pair', color: '#4fd0ff' }]);
  const back = fromTemplate(t, 'post-4x5');
  assert.equal(back.sets.length, 1);
  assert.deepEqual(back.layers.map(l => l.set ?? null), [null, s.id, s.id]);
  const plain = fromTemplate({ layers: [{ type: 'shape' }] }, 'post-4x5');
  assert.deepEqual(plain.sets, []);
  assert.equal(toTemplate(plain, 'x').sets, undefined, 'no sets: the file stays as before');
});
