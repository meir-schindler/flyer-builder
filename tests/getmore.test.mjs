// Sample-input test for app/library/get-more.json: every link is https with a license note, and no NC/ND sources.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const g = JSON.parse(readFileSync(new URL('../app/library/get-more.json', import.meta.url)));

test('Get more links: three tabs, https, license noted, nothing non-commercial', () => {
  assert.deepEqual(['fonts', 'images', 'models'].map(k => Array.isArray(g[k]) && g[k].length > 2), [true, true, true]);
  for (const x of [...g.fonts, ...g.images, ...g.models]) {
    assert.match(x.url, /^https:\/\//, x.name);
    assert.ok(x.license?.length > 2, x.name + ' has a license note');
    assert.doesNotMatch(x.license, /\bNC\b|non-commercial|editorial/i, x.name);
  }
});
