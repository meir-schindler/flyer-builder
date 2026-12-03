// Sample-input tests for the image-aware effects (M5): registry is complete and "moves by itself" is detected.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EFFECTS, expandEffects } from '../app/js/render/effects.js';
import { effectsMove, SELF_MOVING } from '../app/js/core/anim.js';

test('every effect with a Cycles control is known to move by itself (and the other way round)', () => {
  const withCycles = Object.entries(EFFECTS).filter(([, e]) => e.params.some(p => p.key === 'cycles')).map(([id]) => id).sort();
  assert.deepEqual(withCycles, Object.keys(SELF_MOVING).sort());
  for (const id of withCycles) assert.match(EFFECTS[id].frag, /phase/, id + ' uses the loop phase');
});

test('image-aware effects move by default, stop at Cycles 0', () => {
  assert.equal(effectsMove([{ effect: 'leds', params: {} }]), true);
  assert.equal(effectsMove([{ effect: 'leds', params: { cycles: 0 } }]), false);
  assert.equal(effectsMove([{ effect: 'leds', params: {}, enabled: false }]), false);
  assert.equal(effectsMove([{ effect: 'duotone', params: {} }]), false);
});

test('defaults fill in for an added effect', () => {
  const [s] = expandEffects([{ effect: 'linegrow', params: { ox: 0.2 } }]);
  assert.equal(s.params.ox, 0.2);
  assert.equal(s.params.progress, 1);
  assert.equal(s.params.cycles, 1);
});

test('paper cut-out: defaults, and the distance search reaches past the widest wobble', async () => {
  const { cutoutReach } = await import('../app/js/render/effects.js');
  const [s] = expandEffects([{ effect: 'cutout', params: {} }]);
  assert.deepEqual(s.params, { width: 14, color: '#ffffff', rough: 0, size: 60, variant: 1 });
  assert.equal(cutoutReach({ width: 10, rough: 0 }), 12); // laser cut: width + 2 px margin
  assert.equal(cutoutReach({ width: 10, rough: 1 }), 25.5); // hand cut: width × (1 + 0.9 × 1.5) + 2
  assert.equal(effectsMove([{ effect: 'cutout', params: {} }]), false); // still unless a slider is animated
});

test('Starfield/Nebula follow Move and Size: a still layer is untouched, a moved one carries its pattern (bgMove)', async () => {
  const { bgMove } = await import('../app/js/render/effects.js');
  assert.deepEqual(bgMove({ x: 0.3, y: 0.6, w: 1, h: 1 }, 0.5625), [1, 0, 0]);
  assert.deepEqual(bgMove({ x: 0.3, y: 0.6, w: 1, h: 1, dx: 0, dy: 0, scale: 1 }, 0.5625), [1, 0, 0]);
  // rest centre (0.5, 0.5); moved by (0.1, 0.2) and grown 2×; aspect 9:16. q is in canvas-height units with y up.
  const aspect = 0.5625, l = { x: 0.6, y: 0.7, w: 2, h: 2, dx: 0.1, dy: 0.2, scale: 2 }, [a, bx, by] = bgMove(l, aspect);
  const pattern = (qx, qy) => [a * qx + bx, a * qy + by];
  const near = (p, q) => assert.ok(Math.abs(p[0] - q[0]) < 1e-12 && Math.abs(p[1] - q[1]) < 1e-12, `${p} ≈ ${q}`);
  near(pattern(0.6 * aspect, 1 - 0.7), [0.5 * aspect, 0.5]); // the box's centre now shows what its centre showed at rest
  near(pattern(0.6 * aspect + 0.2, 0.3 + 0.1), [0.5 * aspect + 0.1, 0.55]); // grown 2×: 0.2 away now = 0.1 away at rest
});
