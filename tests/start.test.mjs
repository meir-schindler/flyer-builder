// First-start flyer: repeatable, 4:5, no 3D or photo, has a title.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { firstStartDoc, firstStartFromTemplate, FIRST_START_TEMPLATE } from '../app/js/core/start.js';

const manifest = JSON.parse(readFileSync(new URL('../app/library/manifest.json', import.meta.url)));
const fonts = JSON.parse(readFileSync(new URL('../app/library/fonts/fonts.json', import.meta.url))).map(f => f.family);
const catalog = { palettes: manifest.palettes, fonts };

test('first start: same flyer every time, 4:5, no model or photo, has a title', () => {
  const a = firstStartDoc(catalog), b = firstStartDoc(catalog);
  const strip = d => JSON.stringify(d, (k, v) => (k === 'id' ? undefined : v)); // layer ids are fresh each time
  assert.equal(strip(a), strip(b));
  assert.equal(a.format.id, 'post-4x5');
  assert.ok(!a.layers.some(l => l.type === 'model' || l.type === 'image'));
  assert.ok(a.layers.some(l => l.type === 'text' && l.name === 'Title' && l.data.text.includes('{series}')));
  assert.equal(a.templateId, undefined);
});

test.skip('[needs the built-in library, not in this copy] first start: opens the built-in Deep Space Console Reel with its own event details (the owner, 2026-12-02)', () => {
  const entry = manifest.templates.find(t => t.id === FIRST_START_TEMPLATE);
  assert.ok(entry, 'the first-start template is in the built-in library');
  assert.equal(manifest.templates[0].id, FIRST_START_TEMPLATE, 'and listed first in the Templates menu');
  const tpl = JSON.parse(readFileSync(new URL(`../app/library/${entry.file}`, import.meta.url)));
  const d = firstStartFromTemplate(tpl);
  assert.equal(d.format.id, 'reel');
  assert.equal(d.templateId, FIRST_START_TEMPLATE);
  assert.equal(d.template, 'Deep Space Console Reel');
  assert.equal(d.layers.length, tpl.layers.length);
  assert.ok(d.events.length >= 1 && d.events[0].series, 'the template\'s event');
});

test('built-in library: every template file is there and every built-in picture or model it uses exists', () => {
  for (const t of manifest.templates) {
    const tpl = JSON.parse(readFileSync(new URL(`../app/library/${t.file}`, import.meta.url)));
    assert.ok(tpl.layers.length, t.id);
    for (const l of tpl.layers) {
      const src = l.data?.src;
      if (typeof src === 'string' && src.startsWith('lib:')) assert.ok(existsSync(new URL(`../app/library/${src.slice(4)}`, import.meta.url)), `${t.id}: ${src}`);
    }
  }
});
