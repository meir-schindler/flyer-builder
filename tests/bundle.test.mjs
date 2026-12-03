// Sample-input tests for core/bundle.js: project and backup zips round-trip, refs found, merges, bad files refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pack, unpack, ownRefs, assetsFor, newAssets, mergeTemplates, slug, PROJECT_KIND } from '../app/js/core/bundle.js';

const sha = c => c.repeat(64);
const img = { sha: sha('a'), kind: 'image', name: 'me.jpg', type: 'image/jpeg', bytes: new Uint8Array([1, 2, 3, 4]) };
const font = { sha: sha('b'), kind: 'font', name: 'My Font.ttf', type: '', family: 'My Font', bytes: new Uint8Array([9, 9]) };
const other = { sha: sha('c'), kind: 'model', name: 'x.glb', type: '', bytes: new Uint8Array([7]) };
const doc = { layers: [
  { type: 'image', data: { src: 'mine:' + sha('a') } },
  { type: 'text', data: { font: 'My Font' } },
  { type: 'image', data: { src: 'lib:bg/nebula.jpg' } },
] };

test('ownRefs finds own images and fonts, not built-in ones', () => {
  const r = ownRefs(doc);
  assert.deepEqual([...r.shas], [sha('a')]);
  assert.deepEqual([...r.fonts], ['My Font']);
  assert.deepEqual(assetsFor(doc, [img, font, other]).map(a => a.name), ['me.jpg', 'My Font.ttf']);
});

test('project round-trips through a zip with its assets', () => {
  const bytes = pack({ kind: PROJECT_KIND, doc }, [img, font]);
  assert.equal(bytes[0], 0x50); // "PK"
  const { manifest, assets, missing } = unpack(bytes);
  assert.equal(manifest.kind, PROJECT_KIND);
  assert.deepEqual(manifest.doc, doc);
  assert.equal(manifest.assets, undefined);
  assert.deepEqual(missing, []);
  assert.deepEqual(assets.map(a => [a.name, [...a.bytes]]), [['me.jpg', [1, 2, 3, 4]], ['My Font.ttf', [9, 9]]]);
  assert.equal(assets[1].family, 'My Font');
});

test('bad files get plain-language errors', () => {
  assert.throws(() => unpack(new TextEncoder().encode('{"layers":[]}')), /not a zip/);
  assert.throws(() => unpack(new Uint8Array([0x50, 0x4b, 1, 2])), /damaged/);
});

test('newAssets skips what is already there (and duplicates)', () => {
  assert.deepEqual(newAssets([sha('a')], [img, font, font]).map(a => a.sha), [sha('b')]);
});

test('mergeTemplates adds new ids and keeps the newer save', () => {
  const cur = [{ id: 'mine:1', layers: [], saved: '2026-11-01' }, { id: 'mine:2', layers: [], saved: '2026-11-20' }];
  const inc = [{ id: 'mine:1', layers: [], saved: '2026-11-10' }, { id: 'mine:2', layers: [], saved: '2026-11-05' }, { id: 'mine:3', layers: [] }, { id: 'bad' }];
  const r = mergeTemplates(cur, inc);
  assert.deepEqual(r.added.map(t => t.id), ['mine:3']);
  assert.deepEqual(r.replaced.map(t => t.id), ['mine:1']);
  assert.equal(r.all.length, 3);
  assert.equal(r.all.find(t => t.id === 'mine:2').saved, '2026-11-20');
});

test('slug makes safe file names', () => {
  assert.equal(slug('Series — Episode #3'), 'series-episode-3');
  assert.equal(slug('???'), 'flyer');
});
