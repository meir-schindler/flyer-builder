// Sample-input tests for app/js/ui/tours.js (the walkthroughs): shape of every step, that the controls they point at
// exist in index.html, that the download sites are on the trusted list, and that no step relies on the removed
// "Do it for me" or automatic done-checks (the person clicks Next), and the round 2 help changes (P5).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TOURS, SOURCES } from '../app/js/ui/tours.js';

const html = readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
const getMore = JSON.parse(readFileSync(new URL('../app/library/get-more.json', import.meta.url), 'utf8'));

test('five walkthroughs (0 Set up … 4 Printed flyer), each with an id, title, summary and steps', () => {
  assert.equal(TOURS.length, 5);
  assert.equal(new Set(TOURS.map(t => t.id)).size, 5);
  assert.deepEqual(TOURS.map(t => t.title.match(/Walkthrough (\d)/)[1]), ['0', '1', '2', '3', '4']);
  for (const t of TOURS) {
    assert.ok(t.title && t.summary, t.id);
    const min = t.id === 'setup' ? 8 : 20;
    assert.ok(t.steps.length >= min, `${t.id} has ${t.steps.length} steps`);
  }
});

test('every step has a title and text; targets are selectors or functions; enter is a function when given', () => {
  for (const t of TOURS) for (const [i, s] of t.steps.entries()) {
    const where = `${t.id} step ${i + 1}`;
    assert.equal(typeof s.title, 'string', where); assert.ok(s.title.length > 0, where);
    assert.equal(typeof s.text, 'string', where); assert.ok(s.text.length > 20, where);
    if (s.enter != null) assert.equal(typeof s.enter, 'function', `${where} enter`);
    assert.ok(s.target == null || typeof s.target === 'string' || typeof s.target === 'function', where);
  }
});

test('no step uses the removed "Do it for me" or done-checks', () => {
  for (const t of TOURS) for (const [i, s] of t.steps.entries()) {
    const where = `${t.id} step ${i + 1}`;
    for (const k of ['done', 'doIt', 'doItHint']) assert.equal(s[k], undefined, `${where} still has ${k}`);
    assert.ok(!/do it for me/i.test(s.text), `${where} mentions Do it for me`);
  }
});

test('every walkthrough\'s first step mentions Minimize', () => {
  for (const t of TOURS) assert.match(t.steps[0].text, /Minimize/, t.id);
});

test('every #id and [data-add] a step points at exists in index.html', () => {
  for (const t of TOURS) for (const s of t.steps) {
    if (typeof s.target !== 'string') continue;
    const id = /^#([\w-]+)/.exec(s.target)?.[1];
    if (id) assert.ok(html.includes(`id="${id}"`), `${t.id}: #${id} missing from index.html`);
    const add = /^\[data-add="(\w+)"\]$/.exec(s.target)?.[1];
    if (add) assert.ok(html.includes(`data-add="${add}"`), `${t.id}: Add button ${add} missing from index.html`);
  }
});

test('the new features are woven in: Library button, QR code, ∿ animate', () => {
  const all = TOURS.flatMap(t => t.steps);
  assert.ok(all.some(s => s.target === '#openLib'), 'a step lights up the Library button');
  const tour = id => TOURS.find(t => t.id === id);
  for (const id of ['single-event', 'print']) assert.ok(tour(id).steps.some(s => s.target === '[data-add="qr"]'), `${id} adds a QR code`);
  assert.ok(tour('month-reel').steps.some(s => s.text.includes('∿')), 'Reel walkthrough uses ∿');
});

test('round 2 help: set up, print, sets, ⇧ proportions; no palettes, no episode count-up, no personal examples', () => {
  const tour = id => TOURS.find(t => t.id === id);
  const text = t => t.steps.map(s => s.title + ' ' + s.text).join(' ');
  assert.match(text(tour('setup')), /brand profile/i);
  assert.match(text(tour('setup')), /{artist}/);
  assert.doesNotMatch(TOURS.map(text).join(' '), /\{presenter\}|\{episode\}|episode number|\+ Event/, 'walkthroughs use the round-3 fields');
  assert.match(text(tour('setup')), /Copied/);
  assert.ok(tour('setup').steps.some(s => /Brand profiles<\/b> to open it.*\+ New profile/.test(s.text)), 'Set up opens the brand profiles and makes one');
  assert.ok(tour('print').steps.some(s => s.target === '#format' && /US Letter/.test(s.title)), 'print walkthrough picks US Letter');
  assert.match(text(tour('print')), /PDF \(print\)/);
  assert.match(text(tour('month-post')), /Walkthrough 0/);
  assert.match(text(tour('month-post')), /Make a set/);
  assert.match(text(tour('month-post')), /3D text/);
  assert.match(text(tour('month-post')), /⇧/);
  assert.match(text(tour('month-reel')), /Dividers/);
  for (const t of TOURS) {
    assert.doesNotMatch(text(t), /palette/i, `${t.id} mentions palettes`);
    assert.doesNotMatch(text(t), /counts the episode/, `${t.id} has a personal example or the old count-up`);
    assert.doesNotMatch(text(t), /colour|Minimis|recognis|centre|licence/i, `${t.id} has a British spelling`);
    assert.doesNotMatch(text(t), /top bar's <b>Add<\/b> group|\(Add group\)/, `${t.id} still points at the old Add group`);
  }
});

test('download sites come from the trusted Get more list', () => {
  for (const [kind, src] of Object.entries(SOURCES)) assert.ok(getMore[kind].some(x => x.url === src.url), `${kind}: ${src.url}`);
});

test('round 3 help (Q5): explore note in W1 only, artist name, shapes, template order, no naming examples', () => {
  const tour = id => TOURS.find(t => t.id === id);
  const text = t => t.steps.map(s => s.title + ' ' + s.text).join(' ');
  assert.match(tour('setup').steps[0].text, /^<p>Each walkthrough step lights/);
  for (const t of TOURS) assert.equal(/Take your time along the way/.test(text(t)), t.id === 'month-post', `${t.id}: explore note`);
  for (const t of TOURS) {
    assert.doesNotMatch(text(t), /your name|Add the year|for example "/i, `${t.id}: old wording`);
    assert.doesNotMatch(text(t), /starry/i, `${t.id}: starry`);
  }
  const w1 = tour('month-post');
  assert.match(text(w1), /3D shape/);
  assert.match(text(w1), /exercise in shapes/);
  assert.match(text(w1), /double-click a name in the Layers list to rename/);
  assert.ok(w1.steps.some(s => /click <code>\{artist\}<\/code> in the slot list to copy it/.test(s.text)), 'W1 copies and pastes single slots');
  // round 4: a step says either "copy and paste" or "type", never both; no assumption that events are at night
  for (const t of TOURS) for (const s of t.steps) assert.ok(!(/to copy it/.test(s.text) && /\btype\b/i.test(s.text) && /<code>\{/.test(s.text)), `${t.id}: "${s.title}" says both type and copy`);
  assert.doesNotMatch(TOURS.map(text).join(' '), /\bnights?\b|stage name|design work/i, 'no night-time or naming assumptions');
  const titles = w1.steps.map(s => s.title);
  const at = t => titles.indexOf(t);
  assert.ok(at('Save the template as a file') < at('Clear the flyer') && at('Clear the flyer') < at('Apply your template')
    && at('Apply your template') < at('Open the template file') && at('Open the template file') < at('Delete the copy'), titles.join(' / '));
  assert.ok(w1.steps.some(s => s.target === '#tplDelete'));
  assert.match(text(tour('month-reel')), /multi-event template/);
  assert.doesNotMatch(text(tour('month-reel')), /month template/);
});
