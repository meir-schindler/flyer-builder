// Sample-input tests for core/saving.js: Save / Save as / Rename rules, the export file name, and the
// round trip that broke for the owner (delete a layer, save the flyer as a template file, open it again).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { findByName, saveTarget, saveAsPlan, renamePlan, uniqueName, safeFileName, defaultFileName } from '../app/js/core/saving.js';
import { fromTemplate, toTemplate, checkTemplate, newLayer, TEMPLATE_KIND } from '../app/js/core/doc.js';
import { pack, unpack } from '../app/js/core/bundle.js';

const mine = [{ id: 'mine:a', name: 'Series weekly' }, { id: 'mine:b', name: 'Month list' }];

test('saving: Save overwrites the own template being worked on; built-in or none asks for a name', () => {
  assert.equal(saveTarget(mine, 'mine:b').overwrite.id, 'mine:b');
  assert.deepEqual(saveTarget(mine, 'tpl-episode'), { ask: true });
  assert.deepEqual(saveTarget(mine, undefined), { ask: true });
  assert.deepEqual(saveTarget(mine, 'mine:gone'), { ask: true }); // deleted since
});

test('saving: Save as under a name in use replaces that template (same id), a new name gets the new id', () => {
  assert.deepEqual(saveAsPlan(mine, '  series WEEKLY ', 'mine:new'), { id: 'mine:a', replaces: mine[0] });
  assert.deepEqual(saveAsPlan(mine, 'Series weekly 2', 'mine:new'), { id: 'mine:new', replaces: null });
  assert.equal(findByName(mine, 'month list', 'mine:b'), null); // itself doesn't count
});

test('saving: rename finds a clash with another template only', () => {
  assert.deepEqual(renamePlan(mine, 'mine:a', 'Month List'), { ok: true, clash: mine[1] });
  assert.deepEqual(renamePlan(mine, 'mine:a', 'series weekly'), { ok: true, clash: null }); // just a case change
  assert.equal(renamePlan(mine, 'mine:a', '   ').ok, false);
  assert.equal(uniqueName(mine, 'Month list'), 'Month list (2)');
  assert.equal(uniqueName([...mine, { id: 'x', name: 'Month list (2)' }], 'Month list'), 'Month list (3)');
  assert.equal(uniqueName(mine, 'Fresh'), 'Fresh');
});

test('saving: export file name defaults to series + date', () => {
  const ev = (date, series = 'Series') => ({ series, date });
  assert.equal(defaultFileName({ events: [ev('2026-12-05')] }, '2026-11-29'), 'series-2026-12-05');
  assert.equal(defaultFileName({ events: [ev('')] }, '2026-11-29'), 'series-2026-11-29');
  assert.equal(defaultFileName({ events: [ev('2026-12-19'), ev('2026-12-05')] }, '2026-11-29'), 'series-2026-12');
  assert.equal(defaultFileName({ events: [ev('2026-12-26'), ev('2027-01-02')] }, 'x'), 'series-2026-12-26-to-2027-01-02');
  assert.equal(defaultFileName({ events: [ev('2026-12-05', 'Night Shift!')] }, ''), 'night-shift-2026-12-05');
  assert.equal(defaultFileName({ events: [{}] }, '2026-11-29'), 'flyer-2026-11-29');
});

test('saving: typed file names are made safe and get the right extension', () => {
  assert.equal(safeFileName('Series Dec 5', 'png'), 'Series Dec 5.png');
  assert.equal(safeFileName('series.png', 'pdf'), 'series.pdf');
  assert.equal(safeFileName('a/b:c?', 'mp4'), 'a-b-c.mp4');
  assert.equal(safeFileName('   ', 'flyer', 'series-2026-12-05'), 'series-2026-12-05.flyer');
  assert.equal(safeFileName('..hidden', 'png'), 'hidden.png');
});

test('saving: a flyer with a deleted layer saved as a template file opens again with the layer gone', () => {
  const tx = JSON.parse(readFileSync(new URL('./fixtures/episode.json', import.meta.url)));
  const doc = fromTemplate(tx, 'post-4x5');
  const removed = doc.layers.splice(2, 1)[0];
  const template = toTemplate(doc, 'Mine');
  const { manifest } = unpack(pack({ kind: TEMPLATE_KIND, saved: 'now', template }));
  const c = checkTemplate(manifest.template);
  assert.equal(manifest.kind, TEMPLATE_KIND);
  assert.ok(c.ok);
  assert.equal(c.template.layers.length, tx.layers.length - 1);
  assert.ok(!c.template.layers.some(l => l.name === removed.name && l.type === removed.type && l.x === removed.x && l.y === removed.y));
});

test('saving: new event lists have no dividing lines and no episode', () => {
  const l = newLayer('events');
  assert.equal(l.data.rules, false);
  assert.ok(!l.data.row.includes('{episode}'));
  assert.ok(!l.data.cell.includes('{number}'));
});
