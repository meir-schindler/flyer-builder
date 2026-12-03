// Sample-input tests for tools/vendor.mjs: which font weights get shipped, and that the license filter holds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pickWeights, FONTS } from '../tools/vendor.mjs';

test('regular and bold when both exist', () => {
  assert.deepEqual(pickWeights([100, 200, 300, 400, 500, 700]), [400, 700]);
});

test('adds 900 for a wide range', () => {
  assert.deepEqual(pickWeights([400, 500, 600, 700, 800, 900]), [400, 700, 900]);
});

test('single-weight display font ships once', () => {
  assert.deepEqual(pickWeights([400]), [400]);
});

test('nearest weights when 400/700 are missing', () => {
  assert.deepEqual(pickWeights([300, 500, 600]), [300, 600]);
});

test('Syncopate (Apache-2.0) stays out of the library', () => {
  assert.ok(!Object.values(FONTS).flat().includes('syncopate'));
});

test('vendor: credit sections after the fonts section are kept', async () => {
  const { otherCredits } = await import('../tools/vendor.mjs');
  const { writeFileSync, mkdtempSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const p = join(mkdtempSync(join(tmpdir(), 'fb-')), 'CREDITS.md');
  writeFileSync(p, '# Credits\n\n## Fonts (x)\n- a\n\n## 3D models\n- hand\n');
  assert.equal(otherCredits(p), '## 3D models\n- hand\n');
  writeFileSync(p, '# Credits\n\n## Fonts (x)\n- a\n');
  assert.equal(otherCredits(p), '');
});
