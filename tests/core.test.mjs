// Sample-input tests for the app's pure modules (app/js/core/): known inputs, known answers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { formatSize, safeZones } from '../app/js/core/formats.js';
import { hitTest, resize, rotation, handles, imageFrame } from '../app/js/core/geom.js';
import { fillSlots, formatTime, slotValues, slotName, cleanEvent, upgradeEvents, withArtist } from '../app/js/core/slots.js';
import { contrastRatio, contrastCheck, luminance, samplePalette, hexToRgb, rgbToHex } from '../app/js/core/color.js';
import { makePdf } from '../app/js/core/pdf.js';
import { History } from '../app/js/core/history.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} ≈ ${b}`);

test('formats: letter with bleed is 2625×3375', () => {
  assert.deepEqual(formatSize({ id: 'letter', bleed: true }).w, 2625);
  assert.deepEqual(formatSize({ id: 'letter', bleed: true }).h, 3375);
  assert.equal(formatSize({ id: 'letter' }).w, 2550);
  assert.equal(formatSize({ id: 'custom', w: 800, h: 600 }).h, 600);
});

test('safe zones: 4:5 grid crop loses ~3.1% per side; reel 14% top / 22% bottom / 14% right', () => {
  const crop = safeZones({ id: 'post-4x5' })[0];
  near(crop.x, 0.03125);
  const reel = safeZones({ id: 'reel' })[0];
  near(reel.y, 0.07); near(1 - reel.y - reel.h, 0.11); near(reel.x, 0.06); near(1 - reel.x - reel.w, 0.14);
  const print = safeZones({ id: 'letter', bleed: true });
  near(print[0].x, 37.5 / 2625); near(print[1].x, 112.5 / 2625);
});

test('geom: hit test respects rotation', () => {
  const l = { x: 0.5, y: 0.5, w: 0.4, h: 0.1, rotation: 90 };
  assert.ok(hitTest(l, 500, 300, 1000, 1000));  // rotated box is tall
  assert.ok(!hitTest(l, 300, 500, 1000, 1000));
});

test('geom: corner resize keeps the opposite corner fixed', () => {
  const l = { x: 0.5, y: 0.5, w: 0.2, h: 0.2, rotation: 0 }; // corners 400..600
  const r = resize(l, 1, 1, 700, 800, 1000, 1000);
  near(r.x - r.w / 2, 0.4); near(r.y - r.h / 2, 0.4); near(r.w, 0.3); near(r.h, 0.4);
  const a = resize(l, 1, 1, 700, 800, 1000, 1000, true);
  near(a.w, a.h);
});

test('geom: rotation and handles', () => {
  const l = { x: 0.5, y: 0.5, w: 0.2, h: 0.2 };
  near(rotation(l, 600, 500, 1000, 1000), 90);
  near(rotation(l, 610, 480, 1000, 1000, true), 75);
  assert.equal(handles(l, 1000, 1000).length, 9);
});

test('slots: times, dates, artist, guests, link', () => {
  assert.equal(formatTime('17:00'), '5 PM');
  assert.equal(formatTime('00:30'), '12:30 AM');
  assert.equal(formatTime('12:00'), '12 PM');
  const ev = { artist: 'Artist Name', series: 'SERIES', date: '2026-08-28', start: '17:00', end: '23:00', link: 'https://x.test/t',
    guests: [{ name: 'Guest Artist 1', city: 'City', genre: 'Techno', time: '21:00' }, { name: ' Guest Artist 2 ', city: '', genre: '', time: '' }, { name: '', city: '', genre: '', time: '' }] };
  assert.equal(fillSlots('{artist} presents {series}', ev), 'Artist Name presents SERIES');
  assert.equal(fillSlots('{date} {time}', ev), 'Aug 28 2026 5 PM / 11 PM');
  assert.equal(slotValues(ev).weekday, 'Friday');
  assert.equal(fillSlots('{month} {dayth}', { date: '2026-10-24' }), 'October 24th');
  assert.equal(fillSlots('{dayth}', { date: '2026-10-11' }), '11th');
  assert.equal(fillSlots('{dayth}', { date: '2026-10-22' }), '22nd');
  assert.equal(fillSlots('{guests_line}', ev), 'Guest Artist 1, Guest Artist 2');
  assert.equal(fillSlots('{guests}', ev), 'Guest Artist 1\nGuest Artist 2');
  assert.equal(fillSlots('{guests_detail}', ev), 'Guest Artist 1 · City · Techno · 9 PM\nGuest Artist 2');
  assert.equal(fillSlots('{link} {link-qr}', ev), 'https://x.test/t https://x.test/t');
  assert.equal(fillSlots('{typo}', ev), '{typo}');
});

test('slots: removed slots show nothing; old events lose their removed fields (feedback round 3)', () => {
  const old = { series: 'SERIES', presenter: 'Artist Name', episodeLabel: 'Episode', episodeNumber: 1, platforms: 'Twitch', lineup: 'A\nB', tickets: '$5', date: '2026-08-28', start: '17:00' };
  assert.equal(fillSlots('{presenter}|{episode}|{label}|{number}|{platforms}|{lineup}|{lineup_line}|{tickets}|{series}', old), '||||||||SERIES');
  const c = cleanEvent(old);
  assert.deepEqual(Object.keys(c).sort(), ['address', 'custom', 'date', 'end', 'guests', 'link', 'notes', 'series', 'start', 'venue']);
  assert.deepEqual([c.series, c.date, c.end, c.guests.length], ['SERIES', '2026-08-28', '', 0]);
  const doc = upgradeEvents({ events: [old], fields: [{ slot: 'price', label: 'Price' }, { slot: 'date', label: 'Clash' }, { slot: 'Bad Name' }] });
  assert.deepEqual(doc.fields, [{ slot: 'price', label: 'Price' }]);
  assert.deepEqual(upgradeEvents({}).events.length, 1);
  assert.equal(withArtist([{ series: 'S' }], 'CB')[0].artist, 'CB');
});

test('slots: custom fields get their own slot name', () => {
  assert.equal(slotName('Ticket price'), 'ticket-price');
  assert.equal(slotName('Ticket price', ['ticket-price']), 'ticket-price-2');
  assert.equal(slotName('Date'), 'date-2'); // built-in names stay the app's
  assert.equal(slotName('Presenter'), 'presenter-2'); // removed names too, so old texts stay blank
  assert.equal(slotName('Café  Dress-code!'), 'cafe-dress-code');
  assert.equal(slotName('***'), 'field');
  const ev = { custom: { 'ticket-price': '$10', date: 'not me' }, date: '2026-08-28' };
  assert.equal(fillSlots('{ticket-price} on {date}', ev), '$10 on Aug 28 2026');
});

test('color: contrast ratio known values', () => {
  near(contrastRatio('#000000', '#ffffff'), 21, 1e-9);
  near(contrastRatio('#777777', '#ffffff'), 4.478, 1e-3);
  assert.equal(contrastCheck('#ffffff', [luminance('#777777')], true).ok, true);
  assert.equal(contrastCheck('#ffffff', [luminance('#777777')], false).ok, false);
  assert.deepEqual(hexToRgb('#abc'), [170, 187, 204]);
  assert.equal(rgbToHex([255, 128, 0]), '#ff8000');
});

test('color: palette sampling finds the two colors of a 3:1 image', () => {
  const px = new Uint8Array(400 * 4);
  for (let i = 0; i < 400; i++) px.set(i < 300 ? [0, 0, 0, 255] : [255, 128, 0, 255], i * 4);
  const p = samplePalette(px, 2, { step: 1 });
  assert.equal(p[0].hex, '#000000'); near(p[0].share, 0.75);
  assert.equal(p[1].hex, '#ff8000');
});

test('pdf: header, xref offsets point at objects, trim box with bleed and marks', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const pdf = makePdf([{ jpeg, pxW: 10, pxH: 10, trimW: 612, trimH: 792, bleed: 9, marks: true }]);
  const s = new TextDecoder('latin1').decode(pdf);
  assert.ok(s.startsWith('%PDF-1.4'));
  assert.ok(s.endsWith('%%EOF\n'));
  const startxref = +/startxref\n(\d+)/.exec(s)[1];
  assert.ok(s.slice(startxref).startsWith('xref'));
  const offs = [...s.slice(startxref).matchAll(/^(\d{10}) 00000 n $/gm)].map(m => +m[1]);
  assert.equal(offs.length, 5);
  offs.forEach((o, i) => assert.ok(s.slice(o).startsWith(`${i + 1} 0 obj`)));
  assert.match(s, /\/MediaBox \[0 0 666 846\]/);
  assert.match(s, /\/TrimBox \[27 27 639 819\]/);
});

test('history: merge by key, undo/redo order', () => {
  const h = new History(3);
  h.commit('a', 'drag'); h.commit('b', 'drag'); h.seal(); h.commit('c');
  assert.equal(h.undo('d'), 'c');
  assert.equal(h.undo('c'), 'a');
  assert.equal(h.redo('a'), 'c');
  for (const s of ['1', '2', '3', '4']) h.commit(s);
  assert.equal(h.undoStack.length, 3);
});

import { fromTemplate, newLayer, toTemplate, checkTemplate, newDoc } from '../app/js/core/doc.js';
import { readFileSync } from 'node:fs';

test('doc: templates load with styles merged, ids, and their example event', () => {
  for (const f of ['episode', 'signal']) {
    const tpl = JSON.parse(readFileSync(new URL(`./fixtures/${f}.json`, import.meta.url)));
    const doc = fromTemplate(tpl, 'post-4x5-lg');
    assert.equal(doc.layers.length, tpl.layers.length);
    assert.equal(new Set(doc.layers.map(l => l.id)).size, doc.layers.length);
    for (const l of doc.layers) {
      assert.ok(l.x >= 0 && l.x <= 1 && l.w > 0 && l.w <= 1, `${f}: ${l.name} geometry`);
      if (l.type === 'text') { assert.ok(l.data.font, `${f}: ${l.name} font`); assert.ok(!('style' in l.data)); }
    }
    assert.equal(toTemplate(doc, 'x').layers.length, tpl.layers.length);
  }
  const sig = fromTemplate(JSON.parse(readFileSync(new URL('./fixtures/signal.json', import.meta.url))), 'reel');
  assert.equal(sig.layers.find(l => l.name === 'Artist').data.font, 'Bebas Neue');
  assert.equal(sig.events[0].address, 'Street Address');
  assert.deepEqual(sig.events[0].guests.map(g => g.name), ['Guest One', 'Guest Two', 'Guest Three']);
  // built-in templates use none of the removed slots or the removed lines (owner: remove them)
  for (const f of ['episode', 'episode-reel', 'signal', 'signal-reel', 'month-list', 'month-grid']) {
    const raw = readFileSync(new URL(`./fixtures/${f}.json`, import.meta.url), 'utf8');
    assert.doesNotMatch(raw, /\{(presenter|episode|label|number|platforms|lineup|lineup_line|tickets)\}/, f);
    assert.doesNotMatch(raw, /"name": "(Streaming on|Episode|Platforms)"/, f);
  }
  assert.equal(newLayer('text').data.fit, 'box');
});

test.skip('[needs the built-in library, not in this copy] library: every template font exists in the font library', () => {
  const fonts = new Set(JSON.parse(readFileSync(new URL('../app/library/fonts/fonts.json', import.meta.url))).map(f => f.family));
  for (const f of ['episode', 'signal']) {
    const doc = fromTemplate(JSON.parse(readFileSync(new URL(`./fixtures/${f}.json`, import.meta.url))), 'post-4x5');
    for (const l of doc.layers) if (l.type === 'text') assert.ok(fonts.has(l.data.font), `${f}: ${l.data.font} missing`);
  }
});

// ---------- 3D (app/js/core/mesh.js) ----------
import { bounds, normalizer, normalizeInPlace, fitTransform, cameraDistance, targetSize, layoutGlyphs, signedArea, noise3, linear, isAnimated, bendInPlace } from '../app/js/core/mesh.js';

test('mesh: bounds, center and radius-1 scale', () => {
  const pos = [0, 0, 0, 4, 2, 0, 2, 1, 6];
  assert.deepEqual(bounds(pos), { min: [0, 0, 0], max: [4, 2, 6] });
  const n = normalizer(pos);
  assert.deepEqual(n.center, [2, 1, 3]);
  near(n.scale, 1 / Math.sqrt(4 + 1 + 9));
  const out = normalizeInPlace([...pos]);
  near(Math.max(...[0, 1, 2].map(i => Math.hypot(out[i * 3], out[i * 3 + 1], out[i * 3 + 2]))), 1);
  assert.deepEqual(normalizer([]).scale, 1);
});

test('mesh: fitTransform moves a model exactly like normalizeInPlace (Original colors look)', () => {
  const pos = [0, 0, 0, 4, 2, 0, 2, 1, 6];
  const { scale, offset } = fitTransform(normalizer(pos));
  near(scale, 1 / Math.sqrt(14));
  assert.deepEqual(offset.map(v => +(v / scale).toFixed(9)), [-2, -1, -3]);
  const moved = pos.map((v, i) => v * scale + offset[i % 3]), want = normalizeInPlace([...pos]);
  moved.forEach((v, i) => near(v, want[i]));
});

test('mesh: camera distance fits a unit sphere (fov 90, square: sqrt 2)', () => {
  near(cameraDistance(90, 1), Math.SQRT2);
  near(cameraDistance(90, 1, 2), Math.SQRT2 / 2);
  assert.ok(cameraDistance(30, 0.5) > cameraDistance(30, 1)); // narrow boxes need the camera further back
  near(cameraDistance(30, 2), cameraDistance(30, 1)); // wide boxes are limited by the vertical fov
});

test('mesh: target size is the layer box, capped with aspect kept', () => {
  assert.deepEqual(targetSize({ w: 0.5, h: 0.25 }, 1000, 800), { w: 500, h: 200 });
  assert.deepEqual(targetSize({ w: 1, h: 0.5 }, 8000, 8000, 4000), { w: 4000, h: 2000 });
});

test('mesh: glyph layout adds tracking between letters only', () => {
  assert.deepEqual(layoutGlyphs([500, 600, 700], 1000, 0.1), { xs: [0, 600, 1300], width: 2000 });
  assert.deepEqual(layoutGlyphs([], 1000, 0.1), { xs: [], width: 0 });
});

test('mesh: bend wraps text round a circle like 2D Curve', () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' vs ' + b);
  // width 2π, curve 1 → radius 1: the ends (x = ±π) meet at the bottom of the ring
  const p = new Float64Array([0, 0, 0, Math.PI, 0, 0, Math.PI / 2, 0, 5]);
  bendInPlace(p, 1, 2 * Math.PI);
  near(p[0], 0); near(p[1], 0); near(p[3], 0); near(p[4], -2); near(p[6], 1); near(p[7], -1); near(p[8], 5);
  // bending down mirrors it, and a letter's top (y > 0) moves toward the center
  const q = new Float64Array([Math.PI / 2, 0, 0, 0, 0.5, 0]);
  bendInPlace(q, -1, 2 * Math.PI);
  near(q[0], 1); near(q[1], 1); near(q[4], 0.5);
  // the normal of the end letter turns with it; curve 0 changes nothing
  const n = new Float64Array([0, 1, 0]);
  bendInPlace(new Float64Array([Math.PI, 0, 0]), 1, 2 * Math.PI, n);
  near(n[0], 0); near(n[1], -1);
  const z = new Float64Array([1, 2, 3]); bendInPlace(z, 0, 4); assert.deepEqual([...z], [1, 2, 3]);
});

test('mesh: signed area, noise, linear color, animated', () => {
  near(signedArea([[0, 0], [1, 0], [1, 1], [0, 1]]), 1);
  near(signedArea([[0, 0], [0, 1], [1, 1], [1, 0]]), -1);
  assert.equal(noise3(1.3, 2.7, 0.2, 5), noise3(1.3, 2.7, 0.2, 5));
  assert.ok(Math.abs(noise3(0.5, 0.5, 0.5)) <= 1);
  near(noise3(2, 3, 4) - noise3(2, 3, 4, 1), 0);
  assert.deepEqual(linear('#ffffff'), [1, 1, 1]);
  near(linear('#808080')[0], Math.pow(128 / 255, 2.2));
  assert.equal(isAnimated({ spin: 0 }), false);
  assert.equal(isAnimated({ spin: 20 }), false); // Turntable is a Motion preset now (an animated Turn ←→)
  assert.equal(isAnimated({ look: 'hologram' }), true);
});

test('image focus and mirror act as seen on the flyer, whatever the rotation', () => {
  assert.deepEqual(imageFrame(0, 0.2, 0.7, true), { fx: 0.2, fy: 0.7, flipX: true, flipY: false });
  // turned 90° clockwise: the picture's top is on the screen's right, so Focus ←→ = 1 lines up the picture's top (fy 0)
  assert.deepEqual(imageFrame(90, 1, 0.5, true), { fx: 0.5, fy: 0, flipX: false, flipY: true });
  assert.deepEqual(imageFrame(180, 0.2, 0.7), { fx: 0.8, fy: 1 - 0.7, flipX: false, flipY: false });
  assert.deepEqual(imageFrame(270, 1, 0.25), { fx: 0.75, fy: 1, flipX: false, flipY: false });
  assert.deepEqual(imageFrame(-90, 1, 0.25), imageFrame(270, 1, 0.25));
  assert.deepEqual(imageFrame(30, 0.3, 0.6), imageFrame(0, 0.3, 0.6)); // nearest quarter turn
  assert.deepEqual(imageFrame(undefined), { fx: 0.5, fy: 0.5, flipX: false, flipY: false });
});

test('templates keep every event and the custom fields; Apply can keep the details on screen (feedback round 3)', () => {
  const doc = newDoc('post-4x5');
  doc.layers = [newLayer('text', { data: { text: '{series} {price}' } })];
  doc.fields = [{ slot: 'price', label: 'Price' }];
  doc.events = [{ series: 'SERIES', date: '2026-12-04', custom: { price: '$5' }, guests: [] }, { series: 'SERIES', date: '2026-12-11', custom: { price: '$7' }, guests: [] }];
  const tpl = checkTemplate(JSON.parse(JSON.stringify(toTemplate(doc, 'Mine')))).template;
  assert.equal(tpl.events.length, 2); assert.deepEqual(tpl.fields, [{ slot: 'price', label: 'Price' }]);
  const fromTpl = fromTemplate(tpl, 'post-4x5', null);
  assert.deepEqual(fromTpl.events.map(e => e.custom.price), ['$5', '$7']);
  assert.deepEqual(fromTpl.fields, tpl.fields);
  const screen = [{ series: 'OTHER', date: '2027-01-01', custom: { dress: 'Black' } }];
  const kept = fromTemplate(tpl, 'post-4x5', screen, [{ slot: 'dress', label: 'Dress code' }]);
  assert.equal(kept.events.length, 1); assert.equal(kept.events[0].series, 'OTHER');
  assert.deepEqual(kept.fields.map(f => f.slot), ['dress', 'price']); // the template brings its fields along
  // an older template (one "event" with removed fields) still opens
  const old = fromTemplate({ layers: [{ type: 'text', data: { text: '{presenter}' } }], event: { series: 'S', presenter: 'P', episodeNumber: 3 } }, 'post-4x5', null);
  assert.equal(old.events[0].series, 'S'); assert.ok(!('presenter' in old.events[0]));
});
