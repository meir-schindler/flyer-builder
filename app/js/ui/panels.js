// Side panels: event form, layers list and inspector (layer settings, motion, effects and Looks).
// Several layers can be selected (⇧-click): the inspector then changes all of them at once. Every slider has a box to
// type the number and an animate button (∿) that makes the setting move in Reels (core/anim.js tracks).
import { missingLetters, loadFontData } from '../render/fontdata.js';
import { lackWarning } from '../core/proof.js';
import { EVENT_FIELDS, SLOT_HELP, GUEST_COLUMNS, slotName } from '../core/slots.js';
import { EFFECTS, LOOKS, BACKGROUNDS } from '../render/effects.js';
import { BLENDS } from '../render/pipeline.js';
import { newLayer, uid } from '../core/doc.js';
import { inspector3d } from './panel3d.js';
import { REVEALS, TRACK_MODES, COLOR_MODES, EASE_CHOICES, trackNotices, motionNotices, DEFAULT_FPS } from '../core/anim.js';
import { presetsFor, presetsOn, applyPreset, removeMotion, resetMotion, RANGES, MOTIONS } from '../core/motion.js';
import { GRADIENTS, ECHO_MODES, ECHO_DEFAULT } from '../core/paint.js';
import { slotValues, fillSlots } from '../core/slots.js';
import { DEFAULT_ROW, CARD_ROW, CARD_MODES, sequenceDuration } from '../core/events.js';

/** Event-list layouts in the panel's Layout menu. */
const EVENT_LAYOUTS = [['list', 'List (rows)'], ['grid', 'Calendar grid (good for Letter)'], ['cards', 'Event cards'], ['timeline', 'Timeline'],
  ['bigdates', 'Big day numbers'], ['sequence', 'One date at a time (Reel), then all']];
import { QR_DOTS, QR_EYES, QR_LEVELS, qrWarnings, qrText } from '../core/qr.js';
import { SET_COLORS, nextSetColor, setOf, setLayerIds } from '../core/sets.js';
import { SURFACE_MODES, PIN_KEYS, PIN_NAMES, defaultPins, defaultSphere } from '../core/surface.js';
import { formatSize } from '../core/formats.js';

const $ = s => document.querySelector(s);
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

const TYPE_ICON = { text: 'T', image: '▣', shape: '◆', background: '▦', model: '⬢', events: '☰', qr: '▩' };
const TYPE_NAME = { text: 'text', image: 'image', shape: 'shape', background: 'background', model: '3D', events: 'event list', qr: 'QR code' };
const PROBE = 98765.4321, PROBE_COLOR = '#0b0e0f'; // values no setting has, to find which setting a slider or color writes

/** A box to type a number; Enter or leaving the box sets it (kept inside min…max, which may reach past the slider's ends).
 *  scale: shown as value × scale (100 shows a 0–1 share as %). */
export function numBox(value, min, max, onSet, scale = 1) {
  const show = v => fmt(v * scale);
  const n = h('input', { type: 'number', class: 'num', value: show(value), step: 'any', min: min * scale, max: max * scale,
    title: scale === 100 ? 'Type a number (%); decimals are fine' : 'Type a number; decimals are fine' });
  n.addEventListener('change', () => {
    let v = parseFloat(n.value) / scale;
    if (!Number.isFinite(v)) { n.value = show(value); return; }
    v = Math.max(min, Math.min(max, v)); value = v; n.value = show(v); onSet(v);
  });
  n.addEventListener('focus', () => n.select());
  return n;
}

/** Copy text to the clipboard and say so for a moment next to `el` ("Copied", or how to copy by hand if the
 *  browser refused). */
export async function copyNote(el, text) {
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch { /* no permission or no clipboard */ }
  if (!ok) { const r = document.createRange(); r.selectNodeContents(el); getSelection().removeAllRanges(); getSelection().addRange(r); }
  const b = el.getBoundingClientRect();
  const note = h('div', { class: 'copied', role: 'status' }, ok ? 'Copied ' + text : 'Press ⌘C to copy');
  note.style.left = Math.round(b.left + b.width / 2) + 'px'; note.style.top = Math.round(b.top - 4) + 'px';
  document.body.append(note);
  setTimeout(() => note.remove(), 1400);
}

/** The one font control (text, event list, 3D text, brand kit): list, ‹ › to step through fonts (the flyer changes
 *  at once) and Aa to open the font gallery. fonts: [[family, name]]; pick(family, stepping); gallery(current, pick) or null;
 *  blank: label of an empty first choice (brand kit: "generator picks"). */
export function fontPickRow(fonts, get, pick, gallery, blank) {
  fonts = [...fonts].sort((a, b) => String(a[1]).localeCompare(String(b[1]), undefined, { sensitivity: 'base' })); // A–Z by name
  const opts = blank ? [['', blank], ...fonts] : fonts;
  const sel = h('select', { onchange: e => pick(e.target.value, false) }, ...opts.map(([v, t]) => h('option', { value: v, selected: v === (get() ?? '') }, t)));
  const step = d => {
    if (!fonts.length) return;
    const i = fonts.findIndex(f => f[0] === sel.value), j = i < 0 ? (d > 0 ? 0 : fonts.length - 1) : (i + d + fonts.length) % fonts.length;
    sel.value = fonts[j][0]; pick(fonts[j][0], true);
  };
  return h('div', { class: 'pick' },
    h('button', { type: 'button', title: 'Previous font', onclick: () => step(-1) }, '‹'), sel, h('button', { type: 'button', title: 'Next font', onclick: () => step(1) }, '›'),
    gallery ? h('button', { type: 'button', title: 'Browse all fonts with previews', onclick: () => gallery(get(), v => { sel.value = v; pick(v, false); }) }, 'Aa') : null);
}

/** The setting a put(layer, value) function writes, as a path like "rotation" or "data.outline.width" (null if none). */
export function settingPath(obj, put, value = PROBE) {
  const probe = structuredClone(obj);
  try { put(probe, value); } catch { return null; }
  const find = (o, pre) => {
    for (const [k, v] of Object.entries(o ?? {})) {
      if (v === value) return pre + k;
      if (v && typeof v === 'object' && !Array.isArray(v)) { const r = find(v, pre + k + '.'); if (r) return r; }
    }
    return null;
  };
  return find(probe, '');
}

export class Panels {
  constructor(store, library, actions) {
    this.store = store; this.lib = library; this.actions = actions;
    this.openTracks = new Set(); // animate panels left open (layer id + setting)
    this.buildEventForm();
    store.on(info => this.update(info));
  }

  update(info) {
    this.renderLayers();
    this.renderEventTabs();
    if (info.rebuild) this.renderInspector();
    if (info.all) this.syncEventForm();
  }

  // ---------- event form ----------
  // Fields of the date shown (tabs above), the guests table, custom fields (each with its own {slot}) and the slot list.
  buildEventForm() {
    const form = $('#eventForm');
    const types = { date: 'date', start: 'time', end: 'time', link: 'url' };
    this.evInputs = {};
    const field = key => {
      const label = EVENT_FIELDS.find(f => f[0] === key)[1];
      const input = key === 'notes' ? h('textarea', { spellcheck: 'true' }) : h('input', { type: types[key] ?? 'text', spellcheck: 'true', ...(key === 'link' ? { placeholder: 'https://… ({link} and the QR code)' } : {}) });
      input.addEventListener('input', () => this.store.change(d => { d.events[this.store.eventIndex][key] = input.value; }, 'ev:' + key, false));
      input.addEventListener('change', () => { this.store.seal(); if (key === 'date') this.renderEventTabs(); if (key === 'link' && this.store.selected?.type === 'qr') this.renderInspector(); }); // the QR panel's "Opens:" line
      if (key === 'start') input.addEventListener('pointerdown', () => { if (!input.value) { input.value = '21:00'; input.dispatchEvent(new Event('input')); } }); // an empty start time opens its selector on 9 PM
      this.evInputs[key] = input;
      return h('label', {}, label, input);
    };
    this.guestBox = h('div', { class: 'guests' });
    this.customBox = h('div', { class: 'customFields' });
    // The event series is shared by every date, so it sits above the date tabs and writes to all of them.
    const series = h('input', { type: 'text', spellcheck: 'true', placeholder: 'Series name' });
    series.addEventListener('input', () => this.store.change(d => { for (const v of d.events) v.series = series.value; }, 'ev:series', false));
    series.addEventListener('change', () => this.store.seal());
    this.evInputs.series = series;
    $('#seriesBox').replaceChildren(h('label', {}, 'Event series (every date)', series));
    form.append(field('date'), h('div', { class: 'row' }, field('start'), field('end')), field('venue'), field('address'),
      h('div', { class: 'field' }, 'Guests', this.guestBox), field('link'), field('notes'),
      h('div', { class: 'field' }, 'My own fields', this.customBox));
    this.syncEventForm();
  }
  /** Guests table and custom fields of the date shown (rebuilt when the date, a row or a field is added or removed). */
  renderEventExtras() {
    const ev = this.store.event, i = () => this.store.eventIndex;
    const guests = ev.guests ?? [];
    this.guestBox.replaceChildren(
      ...guests.map((g, r) => h('div', { class: 'guestRow' },
        ...GUEST_COLUMNS.map(([k, l]) => h('input', { type: k === 'time' ? 'time' : 'text', value: g[k] ?? '', 'aria-label': `Guest ${r + 1} ${l}`, placeholder: l, title: l, spellcheck: k === 'time' ? 'false' : 'true',
          oninput: e => this.store.change(d => { d.events[i()].guests[r][k] = e.target.value; }, `guest:${r}:${k}`, false), onchange: () => this.store.seal() })),
        h('button', { type: 'button', title: 'Remove this guest', onclick: () => { this.store.change(d => { d.events[i()].guests.splice(r, 1); }); this.renderEventExtras(); } }, '✕'))),
      h('button', { type: 'button', title: 'Add a guest row ({guests} shows the names)', onclick: () => {
        this.store.change(d => { (d.events[i()].guests ??= []).push(Object.fromEntries(GUEST_COLUMNS.map(([k]) => [k, '']))); });
        this.renderEventExtras(); this.guestBox.querySelector('.guestRow:last-of-type input')?.focus(); } }, '+ Guest'));
    const fields = this.store.doc.fields ?? [];
    const nameIn = h('input', { type: 'text', placeholder: 'Label, e.g. Ticket price', 'aria-label': 'New field label' });
    const addField = () => {
      const label = nameIn.value.trim(); if (!label) { nameIn.focus(); return; }
      const slot = slotName(label, fields.map(f => f.slot));
      this.store.change(d => { (d.fields ??= []).push({ slot, label }); });
      this.renderEventExtras(); this.renderSlotHelp();
    };
    nameIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addField(); } });
    this.customBox.replaceChildren(
      ...fields.map(f => h('label', {}, h('span', {}, f.label, ' ', h('code', { title: 'Click to copy, then paste it into a text', onclick: e => { e.preventDefault(); copyNote(e.currentTarget, `{${f.slot}}`); } }, `{${f.slot}}`)),
        h('div', { class: 'inline' },
          h('input', { type: 'text', value: ev.custom?.[f.slot] ?? '', spellcheck: 'true',
            oninput: e => this.store.change(d => { (d.events[i()].custom ??= {})[f.slot] = e.target.value; }, 'cf:' + f.slot, false), onchange: () => this.store.seal() }),
          h('button', { type: 'button', title: `Remove the field "${f.label}" from this flyer (every date)`, onclick: e => {
            e.preventDefault();
            if (!confirm(`Remove the field "${f.label}"? Texts with {${f.slot}} will show it as typed. (Undo brings it back.)`)) return;
            this.store.change(d => { d.fields = d.fields.filter(x => x.slot !== f.slot); for (const v of d.events) delete v.custom?.[f.slot]; });
            this.renderEventExtras(); this.renderSlotHelp(); } }, '✕')))),
      h('div', { class: 'inline' }, nameIn, h('button', { type: 'button', title: 'Add a field of your own; it gets its own {slot}', onclick: addField }, '+ Field')));
  }
  /** Slot list: click to copy; {link-qr} adds a QR code (or points the selected one at the link). */
  renderSlotHelp() {
    const fields = this.store.doc.fields ?? [];
    const sig = JSON.stringify(fields);
    const box = $('#slotHelp');
    if (box.dataset.sig === sig) return;
    box.dataset.sig = sig;
    box.replaceChildren(...[...SLOT_HELP.split(' '), ...fields.map(f => `{${f.slot}}`)].map(s => s === '{link-qr}'
      ? h('code', { title: 'Click to add a QR code that opens the Link (or point the selected QR code at it)', onclick: e => this.linkQr(e.currentTarget) }, s)
      : h('code', { title: 'Click to copy, then paste it into a text', onclick: e => copyNote(e.currentTarget, s) }, s)));
  }
  linkQr(el) {
    const sel = this.store.selected;
    if (sel?.type === 'qr') this.store.change(d => { for (const l of d.layers) if (l.id === sel.id) l.data.text = '{link}'; });
    else { const l = newLayer('qr', { data: { text: '{link}' } }); this.store.change(d => { d.layers.push(l); }); this.store.select(l.id); }
    copyNote(el, '{link}');
  }
  /** One tab per date (a month flyer has several); + Date opens a calendar to pick the new date. */
  renderEventTabs() {
    const box = $('#eventTabs'), evs = this.store.doc.events, cur = Math.min(this.store.eventIndex, evs.length - 1);
    if (this.store.eventIndex !== cur) this.store.eventIndex = cur;
    const sig = JSON.stringify([cur, evs.map(e => e.date)]);
    if (box.dataset.sig === sig) return;
    box.dataset.sig = sig;
    const picker = h('input', { type: 'date', class: 'datePick', tabindex: '-1', 'aria-hidden': 'true',
      onchange: e => { if (e.target.value) this.actions.addEvent(e.target.value); } });
    const openPicker = () => {
      const last = [...evs].map(e => e.date).filter(Boolean).sort().at(-1);
      if (last) picker.value = last; // the calendar opens on the month of the last date
      try { picker.showPicker(); } catch { this.actions.addEvent(''); } // no calendar in this browser: a week after the last date
    };
    box.replaceChildren(...evs.map((e, i) => {
      const v = slotValues(e);
      return h('button', { type: 'button', class: i === cur ? 'on' : '', title: `Date ${i + 1}: ${v.date_long || 'no date yet'}`,
        onclick: () => { this.store.eventIndex = i; this.syncEventForm(); box.dataset.sig = ''; this.renderEventTabs(); } }, v.date_short || `Date ${i + 1}`);
    }),
    h('span', { class: 'datePickWrap' }, h('button', { type: 'button', title: 'Add a date: pick it on the calendar. It starts empty except the event series. With 2+ dates the flyer shows a list.', onclick: openPicker }, '+ Date'), picker),
    ...(evs.length > 1 ? [h('button', { type: 'button', title: 'Remove the date shown', onclick: () => this.actions.removeEvent(cur) }, '✕')] : []));
  }
  syncEventForm() {
    for (const [k, el] of Object.entries(this.evInputs)) el.value = this.store.event[k] ?? '';
    this.renderEventExtras(); this.renderSlotHelp();
  }

  // ---------- layers ----------
  renderLayers() {
    $('#undo').disabled = !this.store.history.canUndo; $('#redo').disabled = !this.store.history.canRedo;
    if (this.renaming) return; // a name is being typed in the list: don't rebuild it under the person's fingers
    const ul = $('#layers'); ul.replaceChildren();
    const { doc, selId } = this.store, sel = new Set(this.store.selection.map(l => l.id));
    const sets = doc.sets ?? [];
    const isSel = id => { const ids = setLayerIds(doc, id); return ids.length > 0 && ids.length === sel.size && ids.every(x => sel.has(x)); };
    $('#setChips').replaceChildren(...sets.map(st => h('button', { type: 'button', class: 'setChip' + (isSel(st.id) ? ' on' : ''), title: `Select every layer in “${st.name}” to move, resize or change them together`,
      onclick: () => this.actions.selectSet(st.id) }, h('span', { class: 'dot', style: { background: st.color } }), st.name)));
    for (const l of [...doc.layers].reverse()) {
      const st = setOf(doc, l);
      const name = h('span', { class: 'name', title: 'Double-click to rename' }, l.name, l.locked ? ' 🔒' : '');
      name.addEventListener('dblclick', e => { e.stopPropagation(); this.renameInList(name, l); });
      ul.append(h('li', { 'data-id': l.id, class: [sel.has(l.id) ? 'sel' : '', l.id === selId && sel.size > 1 ? 'primary' : '', l.visible ? '' : 'hidden'].join(' '),
        title: '⇧-click or ⌘-click to select several and change them together · double-click the name to rename',
        onclick: e => (e.shiftKey || e.metaKey || e.ctrlKey ? this.store.toggleSelect(l.id) : this.store.select(l.id)) },
        h('span', { class: 'type', title: TYPE_NAME[l.type] }, TYPE_ICON[l.type]),
        st ? h('button', { class: 'dot', style: { background: st.color }, title: `In the set “${st.name}”: click to select the whole set`,
          onclick: e => { e.stopPropagation(); this.actions.selectSet(st.id); } }) : h('span'),
        name,
        h('button', { title: l.visible ? 'Hide' : 'Show', onclick: e => { e.stopPropagation(); this.store.change(d => { const x = d.layers.find(y => y.id === l.id); x.visible = !x.visible; }); } }, l.visible ? '👁' : '–')));
    }
  }
  /** Rename a layer right in the list: Enter keeps the new name, Esc (or an empty name) keeps the old one. */
  renameInList(span, l) {
    this.renaming = l.id;
    const input = h('input', { type: 'text', class: 'rename', value: l.name, spellcheck: 'true', 'aria-label': 'Layer name' });
    let done = false;
    const finish = keep => {
      if (done) return; done = true; this.renaming = null;
      if (keep && input.value.trim() && input.value.trim() !== l.name) this.actions.renameLayer(l.id, input.value);
      else this.renderLayers();
    };
    input.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); finish(false); } });
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('click', e => e.stopPropagation());
    input.addEventListener('dblclick', e => e.stopPropagation());
    span.replaceWith(input); input.focus(); input.select();
  }

  /** Name + color dots for a set (making one, or changing the one selected). */
  setForm(sets, multiIds) {
    const doc = this.store.doc;
    const whole = sets.find(st => { const ids = setLayerIds(doc, st.id); return ids.length === multiIds.length && ids.every(id => multiIds.includes(id)); });
    const swatches = (current, pick) => h('span', { class: 'swatches' }, ...SET_COLORS.map(c => h('button', { type: 'button', class: 'dot' + (c === current ? ' on' : ''), style: { background: c }, title: 'Set color',
      onclick: e => { e.currentTarget.parentElement.querySelectorAll('.dot').forEach(b => b.classList.toggle('on', b === e.currentTarget)); pick(c); } })));
    if (whole) {
      return h('div', { class: 'setForm' },
        h('div', { class: 'inline' }, h('span', { class: 'dot', style: { background: whole.color } }), h('strong', {}, 'Set'),
          h('input', { type: 'text', value: whole.name, style: { flex: 1 }, 'aria-label': 'Set name', onchange: e => this.actions.editSet(whole.id, { name: e.target.value }) })),
        h('div', { class: 'inline' }, swatches(whole.color, c => this.actions.editSet(whole.id, { color: c })),
          h('button', { class: 'linkish', title: 'The layers stay where they are, just no longer tied together', onclick: () => this.actions.removeSet(whole.id) }, 'Take the set apart')));
    }
    let color = nextSetColor(doc);
    const name = h('input', { type: 'text', placeholder: 'Set name (for example “Logo”)', style: { flex: 1 }, 'aria-label': 'New set name',
      onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); this.actions.makeSet(name.value || `Set ${sets.length + 1}`, color); } } });
    return h('details', { class: 'setForm' }, h('summary', { title: 'Tie these layers together under a name and a color dot, so one click selects them all again' }, 'Make a set…'),
      h('div', { class: 'inline' }, name, h('button', { type: 'button', onclick: () => this.actions.makeSet(name.value || `Set ${sets.length + 1}`, color) }, 'Make set')),
      swatches(color, c => { color = c; }));
  }

  // ---------- inspector ----------
  renderInspector() {
    const box = $('#inspector'), scroll = box.closest('aside')?.scrollTop;
    box.replaceChildren();
    const sels = this.store.selection, sel = this.store.selected;
    if (!sel) { this.flyerInspector(box); return; }
    const ids = sels.map(l => l.id), multi = ids.length > 1, same = sels.every(l => l.type === sel.type);
    const set = (fn, key) => this.store.change(d => { for (const id of ids) { const l = d.layers.find(x => x.id === id); if (l) fn(l); } }, key && `${multi ? 'multi' : sel.id}:${key}`, false);
    const seal = () => this.store.seal();
    const rebuild = () => setTimeout(() => this.renderInspector());
    const ofType = this.store.doc.layers.filter(l => l.type === sel.type);
    if (multi) {
      box.append(h('h2', {}, `${ids.length} layers selected`),
        h('p', { class: 'hint' }, same ? `All ${TYPE_NAME[sel.type]} layers: every change below applies to all of them.` : 'Different kinds of layer: the settings they share are below and change all of them. ⇧-click a layer to take it out.'),
        h('div', { class: 'inline' },
          h('button', { title: 'Bring forward', onclick: () => this.actions.move(1) }, '↑'), h('button', { title: 'Send back', onclick: () => this.actions.move(-1) }, '↓'),
          h('button', { title: 'Duplicate all (⌘D)', onclick: () => this.actions.duplicate() }, '⧉'), h('button', { title: 'Delete all', onclick: () => this.actions.remove() }, '✕'),
          h('button', { onclick: () => this.store.select(sel.id) }, 'Just one')),
        this.setForm(this.store.doc.sets ?? [], ids));
    } else {
      const st = setOf(this.store.doc, sel);
      box.append(h('h2', { title: 'Double-click the name in the Layers list to rename it' }, 'Layer ', h('span', { class: 'muted small' }, sel.name)),
        st ? h('p', { class: 'hint inline' }, h('span', { class: 'dot', style: { background: st.color } }), `In the set “${st.name}”.`,
          h('button', { class: 'linkish', onclick: () => this.actions.selectSet(st.id) }, 'Select the whole set'),
          h('button', { class: 'linkish', title: 'Take just this layer out of the set', onclick: () => this.actions.leaveSet() }, 'Take out')) : '',
        h('div', { class: 'inline' },
          h('button', { title: 'Bring forward', onclick: () => this.actions.move(1) }, '↑'), h('button', { title: 'Send back', onclick: () => this.actions.move(-1) }, '↓'),
          h('button', { title: 'Duplicate (⌘D)', onclick: () => this.actions.duplicate() }, '⧉'), h('button', { title: 'Delete', onclick: () => this.actions.remove() }, '✕')));
    }
    if (ofType.length > 1 && !(multi && same && ids.length === ofType.length)) box.append(h('button', { class: 'linkish', title: 'Select every layer of this kind to change them together (⇧-click layers to pick some)',
      onclick: () => this.store.selectMany(ofType.map(l => l.id)) }, `Select all ${ofType.length} ${TYPE_NAME[sel.type]} layers`));
    box.append(h('div', { class: 'inline' },
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !sel.locked, onchange: e => set(l => { l.locked = !e.target.checked; }) }), 'Movable'),
      h('label', { class: 'check' }, 'Blend', h('select', { onchange: e => set(l => { l.blend = e.target.value; }) }, ...BLENDS.map(b => h('option', { selected: b === (sel.blend || 'normal') }, b))))));
    const form = h('div', { class: 'form' });
    const append = form.append.bind(form); // rows switched off are null: skip them (plain append would print "null")
    form.append = (...kids) => append(...kids.filter(k => k != null && k !== false));
    box.append(form);

    // ----- controls; each writes to every selected layer -----
    const trackId = path => `${multi ? 'multi' : sel.id}:${path}`;
    /** opts: still (no ∿), wrap (angles), pct (shown as %), typeMin/typeMax (typing may go past the slider's ends). */
    const range = (label, get, put, min, max, step = 0.001, key = label, opts = {}) => {
      const v0 = get(), k = opts.pct ? 100 : 1;
      const input = h('input', { type: 'range', min, max, step, value: v0 });
      const num = numBox(v0, opts.typeMin ?? min, opts.typeMax ?? max, v => { input.value = v; set(l => put(l, v), key); seal(); }, k);
      input.addEventListener('input', () => { num.value = fmt(+input.value * k); set(l => put(l, +input.value), key); });
      input.addEventListener('change', seal);
      const row = h('div', { class: 'param' }, label, input, num);
      const path = settingPath(sel, put);
      if (!path || opts.still || path.startsWith('anim.')) { row.append(h('span')); return row; } // the reveal's own timing doesn't animate
      const tr = sel.tracks?.[path];
      const wrap = opts.wrap ?? RANGES[path]?.wrap;
      const putTrack = (fn, k) => set(l => {
        const all = { ...(l.tracks ?? {}) }, t = { min, max, ...(wrap ? { wrap: true } : {}), ...(all[path] ?? {}) };
        if (fn === null) delete all[path]; else fn(t, l);
        if (fn !== null) { if (t.mode) all[path] = t; else delete all[path]; }
        if (Object.keys(all).length) l.tracks = all; else delete l.tracks;
      }, k && 'tr:' + path + k);
      return this.animated(row, trackId(path), tr, putTrack, min, max, step, v0, rebuild, { ...opts, path });
    };
    const color = (label, get, put, key = label) => {
      const v0 = toHex(get());
      const row = h('div', { class: 'param' }, label, h('input', { type: 'color', value: v0, oninput: e => set(l => put(l, e.target.value), key), onchange: seal }), h('span'));
      const path = settingPath(sel, put, PROBE_COLOR);
      if (!path) { row.append(h('span')); return row; }
      const putTrack = (fn, k) => set(l => {
        const all = { ...(l.tracks ?? {}) }, t = { kind: 'color', ...(all[path] ?? {}) };
        if (fn === null) delete all[path]; else { fn(t, l); if (t.mode) all[path] = t; else delete all[path]; }
        if (Object.keys(all).length) l.tracks = all; else delete l.tracks;
      }, k && 'tr:' + path + k);
      return this.animatedColor(row, trackId(path), sel.tracks?.[path], putTrack, v0, rebuild, path);
    };
    const select = (label, opts, get, put) => h('div', { class: 'param' }, label,
      h('select', { onchange: e => set(l => put(l, e.target.value)) }, ...opts.map(([v, t]) => h('option', { value: v, selected: String(get()) === String(v) }, t))), h('span'));
    const check = (label, get, put) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!get(), onchange: e => set(l => put(l, e.target.checked)) }), label);
    /** Font list with ‹ › to step through fonts (the flyer changes at once) and Aa to open the font gallery. */
    const weights = f => (f?.faces?.map(x => x.weight) ?? [400]).filter((w, i, a) => a.indexOf(w) === i).map(w => [w, w]);
    const fontFix = () => { const all = this.lib.allFonts(); this.store.change(d => { for (const id of ids) { const l = d.layers.find(x => x.id === id), ws = all.find(f => f.family === l?.data.font)?.faces?.map(x => x.weight); if (ws?.length && !ws.includes(l.data.weight)) l.data.weight = ws[0]; } }, 'fontstep', false); rebuild(); };
    const gallery = (current, apply) => this.actions.openLibrary('fonts', { label: 'this text', tab: 'fonts', current, apply });
    /** Font and Weight rows (same control for text, event list and 3D text); a font change fixes weights it lacks. */
    const fontRows = () => {
      const fonts = this.lib.allFonts();
      return [h('div', { class: 'param' }, 'Font', fontPickRow(fonts.map(f => [f.family, f.name]), () => D.font,
        (v, stepping) => { set(l => { l.data.font = v; }, stepping ? 'fontstep' : undefined); fontFix(); }, gallery), h('span')),
        select('Weight', weights(fonts.find(f => f.family === D.font)), () => D.weight ?? 400, (l, v) => { l.data.weight = +v; }),
        ...lackHint()];
    };
    /** A warning under the font when the text uses letters the font doesn't have (null while the font file loads). */
    const lackHint = () => {
      const is3d = sel.type === 'model', family = D.font ?? (is3d ? 'Orbitron' : null);
      if (multi || !family || !D.text) return [];
      const lack = missingLetters(family, D.weight ?? 400, D.text, this.lib);
      if (lack === null) { loadFontData(family, D.weight ?? 400, this.lib).then(f => { if (f && this.store.selected?.id === sel.id) rebuild(); }); return []; }
      return lack.length ? [h('p', { class: 'hint warn' }, '⚠ ' + lackWarning(family, lack, is3d))] : [];
    };

    form.append(range('Opacity (%)', () => sel.opacity ?? 1, (l, v) => { l.opacity = v; }, 0, 1, 0.01, 'Opacity', { pct: true }),
      range('Rotation', () => sel.rotation || 0, (l, v) => { l.rotation = v; }, 0, 360, 1, 'Rotation', { wrap: true }),
      h('div', { class: 'param' }, 'Turn', h('div', { class: 'turns' }, ...[0, 90, 180, 270].map(a => h('button', { title: `Turn to ${a}°`, class: Math.round(sel.rotation || 0) === a ? 'on' : '',
        onclick: () => { set(l => { l.rotation = a; }); seal(); rebuild(); } }, a + '°'))), h('span')));
    const D = sel.data;
    const redraw = el => { for (const x of el.querySelectorAll('select, input[type=checkbox]')) x.addEventListener('change', () => { seal(); rebuild(); }); return el; };
    /** One shared color-blend control (text, shapes, QR codes): from the first color to a second (and third), in a line at an angle or from the middle. */
    const blend = () => {
      const on = D.gradient === 'linear' || D.gradient === 'radial';
      return [redraw(select('Color blend', GRADIENTS, () => D.gradient ?? 'none', (l, v) => { l.data.gradient = v; })),
        on ? color('Second color', () => D.color2 ?? '#6a63e8', (l, v) => { l.data.color2 = v; }, 'gc2') : null,
        on ? redraw(check('Third color', () => !!D.color3, (l, v) => { l.data.color3 = v ? (l.data.color3 || '#ffffff') : ''; })) : null,
        on && D.color3 ? color('Third color', () => D.color3, (l, v) => { l.data.color3 = v; }, 'gc3') : null,
        on && D.gradient === 'linear' ? range('Blend angle', () => D.gradAngle ?? 45, (l, v) => { l.data.gradAngle = v; }, 0, 360, 1, 'gang', { wrap: true }) : null,
        on ? h('p', { class: 'hint' }, D.gradient === 'linear' ? 'Angle 0 runs left to right, 90 top to bottom. ∿ next to Blend angle spins the blend; ∿ next to a color makes it change.' : 'The first color sits in the middle and blends outwards.') : null];
    };
    const echo = (l, k, v) => { l.data.echo = { ...ECHO_DEFAULT, ...l.data.echo, [k]: v }; };
    const E = { ...ECHO_DEFAULT, ...D.echo };
    if (!same) { /* only the shared settings above */ }
    else if (sel.type === 'text') {
      if (!multi) form.append(h('label', {}, 'Text (slots like {date} fill from the event)', h('textarea', { spellcheck: 'true', oninput: e => set(l => { l.data.text = e.target.value; }, 'text'), onchange: seal }, D.text)));
      form.append(...fontRows(),
        select('Case', [['', 'As typed'], ['upper', 'UPPER'], ['lower', 'lower']], () => D.case ?? '', (l, v) => { l.data.case = v; }),
        select('Fit', [['box', 'Shrink to box'], ['width', 'Fill box width'], ['none', 'Fixed size']], () => D.fit ?? 'none', (l, v) => { l.data.fit = v; }),
        range('Size', () => D.size, (l, v) => { l.data.size = v; }, 0.005, 0.25, 0.001),
        select('Align', [['left', 'Left'], ['center', 'Center'], ['right', 'Right']], () => D.align ?? 'center', (l, v) => { l.data.align = v; }),
        select('Vertical', [['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']], () => D.valign ?? 'middle', (l, v) => { l.data.valign = v; }),
        range('Tracking', () => D.tracking ?? 0, (l, v) => { l.data.tracking = v; }, -0.1, 1, 0.005),
        range('Stretch', () => D.stretch ?? 1, (l, v) => { l.data.stretch = v; }, 0.5, 2, 0.01),
        range('Line height', () => D.lineHeight ?? 1.1, (l, v) => { l.data.lineHeight = v; }, 0.7, 3, 0.01),
        h('h3', {}, 'Direction'),
        range('Curve', () => D.curve ?? 0, (l, v) => { l.data.curve = v; }, -1, 1, 0.01),
        h('p', { class: 'hint' }, 'Curve bends the text round a circle: right arches it up, left bends it down, all the way wraps a full circle. Turn (above) stands it sideways or upside down. To wrap words round a planet or tilt them onto a screen, use Place on surface (further down).'),
        check('Stack letters vertically', () => D.vertical, (l, v) => { l.data.vertical = v; }),
        h('h3', {}, 'Color'),
        check('Fill', () => D.fill !== false, (l, v) => { l.data.fill = v; }),
        color('Color', () => D.color ?? '#ffffff', (l, v) => { l.data.color = v; }),
        ...blend(),
        h('h3', {}, 'Outline'),
        range('Width', () => D.outline?.width ?? 0, (l, v) => { l.data.outline = { color: '#000000', ...l.data.outline, width: v }; }, 0, 0.12, 0.001),
        color('Color', () => D.outline?.color ?? '#000000', (l, v) => { l.data.outline = { width: 0, ...l.data.outline, color: v }; }, 'oc'),
        check('Double line (outline + inline)', () => D.outline?.double, (l, v) => { l.data.outline = { width: 0.02, color: '#ffffff', ...l.data.outline, double: v }; }),
        h('h3', {}, 'Shadow and glow'),
        check('Drop shadow', () => D.shadow?.color, (l, v) => { l.data.shadow = v ? { color: 'rgba(0,0,0,0.85)', blur: 0.08, x: 0.03, y: 0.05 } : null; }),
        range('Glow size', () => D.glow?.blur ?? 0, (l, v) => { l.data.glow = { color: '#a9a4ff', ...l.data.glow, blur: v }; }, 0, 1, 0.01),
        color('Glow color', () => D.glow?.color ?? '#a9a4ff', (l, v) => { l.data.glow = { blur: 0.3, ...l.data.glow, color: v }; }, 'gc'),
        h('h3', {}, 'Echo'),
        redraw(check('Echo copies behind the text', () => D.echo?.color, (l, v) => { l.data.echo = v ? { ...ECHO_DEFAULT, ...l.data.echo, color: l.data.echo?.color || ECHO_DEFAULT.color } : null; })),
        ...(D.echo?.color ? [
          range('Copies', () => E.count, (l, v) => echo(l, 'count', v), 1, 12, 1, 'ecn'),
          range('Spacing →', () => E.x, (l, v) => echo(l, 'x', v), -0.3, 0.3, 0.005, 'ecx'),
          range('Spacing ↓', () => E.y, (l, v) => echo(l, 'y', v), -0.3, 0.3, 0.005, 'ecy'),
          range('Line width', () => E.width, (l, v) => echo(l, 'width', v), 0, 0.12, 0.001, 'ecw'),
          check('Solid copies (not just outlines)', () => E.solid, (l, v) => echo(l, 'solid', v)),
          redraw(select('Colors', ECHO_MODES, () => E.mode, (l, v) => echo(l, 'mode', v))),
          color('Color', () => E.color, (l, v) => echo(l, 'color', v), 'ec'),
          E.mode === 'fade' ? color('Last copy', () => E.color2, (l, v) => echo(l, 'color2', v), 'ec2') : null,
          E.mode === 'hue' ? range('Hue shift (°)', () => E.hue, (l, v) => echo(l, 'hue', v), -360, 360, 1, 'ech') : null,
          range('Fade away', () => E.fade, (l, v) => echo(l, 'fade', v), 0, 1, 0.01, 'ecf'),
          h('p', { class: 'hint' }, 'Each copy sits one more step away. Fade away makes the far copies see-through. Every slider and color here has ∿, so the echo can move in Reels.')] : []));
    } else if (sel.type === 'events') {
      const n = this.store.doc.events.length, blocks = CARD_MODES.includes(D.mode), mode = D.mode ?? 'list';
      form.append(h('p', { class: 'hint' }, `Shows all ${n} events from the event details, sorted by date.`),
        redraw(select('Layout', EVENT_LAYOUTS, () => mode, (l, v) => {
          // the list's default row has only the start time; cards and the like get every detail on its own line (and back)
          if (CARD_MODES.includes(v) && (!l.data.row || l.data.row === DEFAULT_ROW)) l.data.row = CARD_ROW;
          if (!CARD_MODES.includes(v) && l.data.row === CARD_ROW) l.data.row = DEFAULT_ROW;
          l.data.mode = v;
        })),
        D.mode === 'grid'
          ? h('label', {}, 'Each event in its day (slots; one line each)', h('textarea', { spellcheck: 'true', oninput: e => set(l => { l.data.cell = e.target.value; }, 'cell'), onchange: seal }, D.cell ?? '{start}'))
          : h('label', {}, blocks ? 'Each date\'s lines (slots; | starts a new line)' : 'Each row (slots; | splits columns; empty columns drop out)',
            h('input', { type: 'text', value: D.row ?? (blocks ? CARD_ROW : DEFAULT_ROW), oninput: e => set(l => { l.data.row = e.target.value; }, 'row'), onchange: seal })),
        D.mode === 'grid' ? check('Weeks start on Monday', () => D.mondayFirst, (l, v) => { l.data.mondayFirst = v; })
          : mode === 'cards' || mode === 'sequence' ? select('Columns', [['auto', 'Auto'], [1, 'One'], [2, 'Two'], [3, 'Three'], [4, 'Four']], () => D.columns ?? 'auto', (l, v) => { l.data.columns = v === 'auto' ? 'auto' : +v; })
          : mode === 'timeline' ? select('Sides', [['auto', 'Auto'], ['one', 'One side'], ['alt', 'Alternate sides']], () => D.sides ?? 'auto', (l, v) => { l.data.sides = v; })
          : mode === 'bigdates' ? select('Numbers on the', [['left', 'Left'], ['right', 'Right']], () => D.side ?? 'left', (l, v) => { l.data.side = v; })
          : select('Columns', [['auto', 'Auto (2 past 8 events)'], [1, 'One'], [2, 'Two']], () => D.columns ?? 'auto', (l, v) => { l.data.columns = v === 'auto' ? 'auto' : +v; }),
        mode === 'cards' || mode === 'sequence' ? check('Card fill (accent, see-through)', () => D.cardFill > 0, (l, v) => { l.data.cardFill = v ? 0.16 : 0; }) : null,
        mode === 'bigdates' ? check('Numbers as outlines', () => D.bigOutline, (l, v) => { l.data.bigOutline = v; }) : null,
        mode === 'sequence' ? h('p', { class: 'hint' }, `Reels show one date at a time, then all of them; posts and print show them as cards. ${n} dates need about ${sequenceDuration(n)} s (the Reel's length is under the flyer).`) : null,
        ...fontRows(),
        select('Case', [['', 'As typed'], ['upper', 'UPPER'], ['lower', 'lower']], () => D.case ?? '', (l, v) => { l.data.case = v; }),
        range('Max size', () => D.size ?? 0.03, (l, v) => { l.data.size = v; }, 0.008, 0.1, 0.001),
        range('Tracking', () => D.tracking ?? 0, (l, v) => { l.data.tracking = v; }, -0.05, 0.6, 0.005),
        D.mode === 'grid' || blocks ? null : range('Row spacing', () => D.lineHeight ?? 1.7, (l, v) => { l.data.lineHeight = v; }, 1, 3, 0.05),
        color('Text color', () => D.color ?? '#ffffff', (l, v) => { l.data.color = v; }),
        color('Accent (dates)', () => D.accent ?? '#c7aee6', (l, v) => { l.data.accent = v; }, 'acc'),
        D.mode === 'grid' || blocks ? null : check('Lines between rows', () => D.rules, (l, v) => { l.data.rules = v; }),
        check('Shadow (for busy backgrounds)', () => D.shadow, (l, v) => { l.data.shadow = v; }));
    } else if (sel.type === 'image') {
      const name = src => !src ? 'none yet' : src.startsWith('mine:') ? (this.lib.mine.find(a => 'mine:' + a.sha === src)?.name ?? 'your image') : (this.lib.builtIn(src)?.name ?? src);
      const credit = this.lib.builtIn(D.src)?.credit;
      form.append(h('div', { class: 'param' }, 'Picture', h('button', { class: 'chooser', title: 'Pick from the library (or drop an image on the flyer)',
        onclick: () => this.actions.openLibrary('images', { label: multi ? 'the selected images' : 'this image', tab: 'images', current: D.src, apply: v => set(l => { l.data.src = v; }) }) }, multi ? 'Choose…' : name(D.src) + ' — change…'), h('span')),
        credit ? h('p', { class: 'hint' }, 'Credit needed on the flyer: ' + credit) : null,
        // Size: the frame's width, height follows (keeps its shape); handy when a turned picture's handles are off the flyer
        range('Size', () => sel.w, (l, v) => { l.h *= v / (l.w || 1); l.w = v; }, 0.02, 2, 0.001, 'imgsize', { still: true }),
        select('Fit', [['cover', 'Fill (crop)'], ['contain', 'Whole image'], ['stretch', 'Stretch']], () => D.fit ?? 'cover', (l, v) => { l.data.fit = v; }),
        range('Zoom', () => D.zoom ?? 1, (l, v) => { l.data.zoom = v; }, 0.2, 4, 0.01),
        range('Focus ←→', () => D.fx ?? 0.5, (l, v) => { l.data.fx = v; }, 0, 1, 0.01),
        range('Focus ↑↓', () => D.fy ?? 0.5, (l, v) => { l.data.fy = v; }, 0, 1, 0.01),
        check('Mirror (flip left-right)', () => D.flip, (l, v) => { l.data.flip = v; }),
        h('p', { class: 'hint' }, 'Focus slides the picture inside its frame, as you see it on the flyer (also when turned). It only moves where the picture is bigger or smaller than the frame: Zoom in to move it both ways.'));
    } else if (sel.type === 'shape') {
      form.append(select('Shape', [['rect', 'Rectangle'], ['ellipse', 'Ellipse'], ['ring', 'Ring'], ['line', 'Line'], ['star4', 'Sparkle']], () => D.shape, (l, v) => { l.data.shape = v; }),
        color('Fill', () => D.fill ?? '#ffffff', (l, v) => { l.data.fill = v; }),
        redraw(check('No fill', () => !D.fill, (l, v) => { l.data.fill = v ? '' : '#ffffff'; })),
        ...(D.fill ? blend() : []),
        color('Stroke', () => D.stroke ?? '#ffffff', (l, v) => { l.data.stroke = v; }),
        range('Stroke width', () => D.strokeWidth ?? 0, (l, v) => { l.data.strokeWidth = v; }, 0, 0.05, 0.0005),
        range('Corner radius', () => D.radius ?? 0, (l, v) => { l.data.radius = v; }, 0, 1, 0.01),
        range('Ring thickness', () => D.thickness ?? 0.1, (l, v) => { l.data.thickness = v; }, 0.01, 0.5, 0.005),
        range('Glow', () => D.glow ?? 0, (l, v) => { l.data.glow = v; }, 0, 0.08, 0.001));
    } else if (sel.type === 'qr') {
      const text = qrText(D, this.store.doc.events);
      const warn = qrWarnings(D, text);
      form.append(h('label', {}, 'Link or text (slots like {link} fill from the event)', h('input', { type: 'text', value: D.text ?? '{link}', spellcheck: 'false', oninput: e => set(l => { l.data.text = e.target.value; }, 'qrtext'), onchange: () => { seal(); rebuild(); } })),
        h('p', { class: 'hint' }, text ? 'Opens: ' + text : 'Empty: fill in Event details → Link.'),
        ...warn.map(w => h('p', { class: 'hint warn' }, '⚠ ' + w)),
        h('h3', {}, 'Style'),
        select('Dots', QR_DOTS, () => D.dots ?? 'square', (l, v) => { l.data.dots = v; }),
        select('Corners', QR_EYES, () => D.eyes ?? 'square', (l, v) => { l.data.eyes = v; }),
        color('Color', () => D.color ?? '#000000', (l, v) => { l.data.color = v; }),
        ...blend(),
        check('Own color for the corners', () => !!D.eyeColor, (l, v) => { l.data.eyeColor = v ? (l.data.color2 ?? '#6a63e8') : ''; }),
        D.eyeColor ? color('Corner color', () => D.eyeColor, (l, v) => { l.data.eyeColor = v; }, 'qec') : null,
        h('h3', {}, 'Background'),
        check('Background behind the code', () => D.bg !== false, (l, v) => { l.data.bg = v; }),
        D.bg !== false ? color('Background', () => D.bgColor ?? '#ffffff', (l, v) => { l.data.bgColor = v; }, 'qbg') : null,
        D.bg !== false ? range('Round corners', () => D.bgRadius ?? 0, (l, v) => { l.data.bgRadius = v; }, 0, 1, 0.01) : null,
        range('Margin', () => D.margin ?? 2, (l, v) => { l.data.margin = v; }, 0, 6, 0.5),
        h('h3', {}, 'Logo in the middle'),
        h('div', { class: 'param' }, 'Logo', h('div', { class: 'pick' },
          h('button', { class: 'chooser', onclick: () => this.actions.openLibrary('images', { label: 'the QR logo', tab: 'images', current: D.logo, apply: v => { set(l => { l.data.logo = v; }); rebuild(); } }) }, D.logo ? 'Change…' : 'Choose a picture…'),
          D.logo ? h('button', { title: 'No logo', onclick: () => { set(l => { l.data.logo = ''; }); seal(); rebuild(); } }, '✕') : null), h('span')),
        D.logo ? range('Logo size', () => D.logoSize ?? 0.22, (l, v) => { l.data.logoSize = v; }, 0.1, 0.3, 0.01) : null,
        D.logo ? h('p', { class: 'hint' }, 'With a logo the code uses its sturdiest setting so it still scans. Test it with your phone before printing.')
          : select('Sturdiness', QR_LEVELS, () => D.level ?? 'M', (l, v) => { l.data.level = v; }));
      for (const el of form.querySelectorAll('select, input[type=checkbox]')) el.addEventListener('change', () => { seal(); rebuild(); });
    } else if (sel.type === 'model') {
      inspector3d(form, sel, { range, color, select, check, set, seal, fontRows, lib: this.lib, actions: this.actions, rebuild: () => this.renderInspector(), multi });
    } else if (sel.type === 'background') {
      form.append(select('Kind', Object.entries(BACKGROUNDS).map(([k, b]) => [k, b.name]), () => D.kind, (l, v) => { l.data.kind = v; }));
      for (const p of (BACKGROUNDS[D.kind] ?? BACKGROUNDS.solid).params) {
        form.append(p.type === 'color' ? color(p.label, () => D[p.key] ?? p.default, (l, v) => { l.data[p.key] = v; }, p.key)
          : range(p.label, () => D[p.key] ?? p.default, (l, v) => { l.data[p.key] = v; }, p.min, p.max, p.step, p.key));
      }
    }
    // ----- Place on surface: flat corner pins or round a ball (core/surface.js) -----
    if (!multi && sel.type !== 'background') {
      const S = sel.surface ?? {}, mode = S.mode ?? 'off', fs = formatSize(this.store.doc.format), aspect = fs.w / fs.h;
      const models = this.store.doc.layers.filter(l => l.type === 'model' && l.id !== sel.id);
      const sf = (l, k, v) => { l.surface = { ...l.surface, [k]: v }; };
      const pin = (k, axis) => range(`${PIN_NAMES[k]} ${axis === 'x' ? '←→' : '↑↓'}`, () => S[k]?.[axis] ?? 0,
        (l, v) => { l.surface = { ...l.surface, [k]: { x: 0, y: 0, ...l.surface?.[k], [axis]: v } }; }, -0.5, 1.5, 0.001, 'pin' + k + axis);
      const setMode = v => {
        set(l => {
          const old = l.surface ?? {};
          if (v === 'off') { if (l.surface) l.surface = { ...old, mode: 'off' }; return; }
          l.surface = { ...(v === 'flat' && !old.tl ? defaultPins(l, aspect) : {}), ...(v === 'sphere' && old.r == null ? defaultSphere(l) : {}), ...old, mode: v };
        });
        seal(); rebuild();
      };
      form.append(h('h3', {}, 'Place on surface'),
        h('div', { class: 'param' }, 'Surface', h('select', { onchange: e => setMode(e.target.value) },
          ...SURFACE_MODES.map(([v, t]) => h('option', { value: v, selected: v === mode }, t))), h('span')));
      if (mode === 'flat') form.append(
        h('p', { class: 'hint' }, 'The layer, with its effects, is drawn onto a tilted flat surface: drag the four round pins on the flyer to the surface’s corners (a screen, a sign, a wall). Its box stays where it is and sets what is drawn; Move and Size slide it along the surface.'),
        ...PIN_KEYS.flatMap(k => [pin(k, 'x'), pin(k, 'y')]),
        h('button', { class: 'linkish', title: 'Put the four pins back on the corners of the layer’s box (flat again)', onclick: () => { set(l => { l.surface = { ...l.surface, ...defaultPins(l, aspect) }; }); seal(); rebuild(); } }, 'Pins back to the box'));
      if (mode === 'sphere') form.append(
        h('p', { class: 'hint' }, 'The layer, with its effects, is wrapped round a ball, like words painted on a planet. Drag the ball’s middle and its edge dot on the flyer, or use the sliders. Where the layer sits on the flyer sets where it sits on the ball.'),
        models.length ? h('div', { class: 'param' }, 'Ride on', h('select', { onchange: e => {
          const id = e.target.value, m = models.find(x => x.id === id);
          set(l => { l.surface = { ...l.surface, follow: id || undefined, ...(m && !l.surface?.follow ? { cx: m.x, cy: m.y, r: Math.min(m.w, m.h / aspect) * 0.3 } : {}) }; });
          seal(); rebuild();
        } }, h('option', { value: '' }, 'Nothing (stays put)'), ...models.map(m => h('option', { value: m.id, selected: S.follow === m.id }, m.name || '3D layer'))), h('span')) : null,
        S.follow ? h('p', { class: 'hint' }, 'The ball moves and grows with that 3D layer. Line it up with the model at any moment (drag its middle and edge dot): it keeps riding along.') : null,
        range('Ball ←→', () => S.cx ?? 0.5, (l, v) => sf(l, 'cx', v), -0.5, 1.5, 0.001, 'scx'),
        range('Ball ↑↓', () => S.cy ?? 0.5, (l, v) => sf(l, 'cy', v), -0.5, 1.5, 0.001, 'scy'),
        range('Ball size', () => S.r ?? 0.3, (l, v) => sf(l, 'r', v), 0.02, 1.5, 0.001, 'sr'),
        range('Turn (°)', () => S.turn ?? 0, (l, v) => sf(l, 'turn', v), -180, 180, 1, 'sturn', { wrap: true }),
        range('Tilt (°)', () => S.tilt ?? 0, (l, v) => sf(l, 'tilt', v), -90, 90, 1, 'stilt'),
        range('Lean (°)', () => S.lean ?? 0, (l, v) => sf(l, 'lean', v), -180, 180, 1, 'slean', { wrap: true }),
        h('p', { class: 'hint' }, 'Turn spins the ball (the words travel round it; ∿ next to Turn keeps them going), Tilt tips its top towards you, Lean turns it on the flyer to match a tilted planet.'));
    }
    const A = sel.anim ?? {}, anim = (l, k, v) => { l.anim = { in: 'none', delay: 0, dur: 0.8, ...l.anim, [k]: v }; };
    const presets = presetsFor(same ? sel.type : '');
    const on = multi ? [] : presetsOn(sel); // the motions on now
    const moving = this.store.selection.some(l => l.tracks || l.motions || (l.anim?.in && l.anim.in !== 'none') || l.dx || l.dy || (l.scale ?? 1) !== 1 || l.effects?.some(s => s.tracks || s.anim));
    const Dur = this.store.doc.duration ?? 15, fps = this.store.doc.fps ?? DEFAULT_FPS;
    /** One motion that's on: its own Strength, Times per loop and direction (stacked on top of the ∿ settings). */
    const motionCard = m => {
      const def = MOTIONS.find(p => p.id === m.id);
      const putM = (fn, key) => set(l => { const x = l.motions?.find(y => y.id === m.id); if (x) fn(x); }, key && `mo:${m.id}:${key}`);
      const sub = (label, v, lo, hi, st, typeHi, put, key, k = 1) => {
        const input = h('input', { type: 'range', min: lo, max: hi, step: st, value: v });
        const num = numBox(v, 0, typeHi, x => { input.value = x; putM(y => put(y, x), key); seal(); rebuild(); }, k);
        input.addEventListener('input', () => { num.value = fmt(+input.value * k); putM(y => put(y, +input.value), key); });
        input.addEventListener('change', () => { seal(); rebuild(); });
        return h('div', { class: 'param' }, label, input, num, h('span'));
      };
      return h('div', { class: 'track' },
        h('div', { class: 'inline', style: { justifyContent: 'space-between' } }, h('strong', {}, def.name),
          h('button', { class: 'reset', title: 'Take this motion off (⌘Z brings it back)', onclick: () => { set(l => removeMotion(l, m.id)); seal(); rebuild(); } }, '✕')),
        h('p', { class: 'hint' }, def.hint),
        def.kind === 'turn' ? null : sub('Strength (%)', m.strength ?? 1, 0, 3, 0.01, 20, (x, v) => { x.strength = v; }, 's', 100),
        sub(def.kind === 'turn' ? 'Turns per loop' : def.kind === 'flicker' ? 'How often' : 'Times per loop', m.cycles ?? def.cycles, 1, 24, 1, 10000, (x, v) => { x.cycles = v; }, 'c'),
        def.kind === 'flicker' ? null : h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!m.reverse, onchange: e => { putM(x => { x.reverse = e.target.checked; }); seal(); } }),
          def.kind === 'fade' ? 'The other way (starts faded)' : 'The other way'),
        ...motionNotices(m, def, Dur, fps).map(n => h('p', { class: 'hint' + (n.kind === 'loop' ? '' : ' warn') }, (n.kind === 'loop' ? '' : '⚠ ') + n.text)),
        );
    };
    const motion = h('div', { class: 'form' },
      select('Reveal', REVEALS, () => A.in ?? 'none', (l, v) => anim(l, 'in', v)),
      range('Starts at (s)', () => A.delay ?? 0, (l, v) => anim(l, 'delay', v), 0, Math.max(1, Dur - 0.5), 0.05, 'Starts at (s)', { typeMax: Dur }),
      range('Takes (s)', () => A.dur ?? 0.8, (l, v) => anim(l, 'dur', v), 0.1, 4, 0.05, 'Takes (s)', { typeMin: 0.01, typeMax: Dur }),
      check('Hide again at the end (smooth loop)', () => A.out, (l, v) => anim(l, 'out', v)),
      h('h3', {}, 'Keeps moving'),
      h('p', { class: 'hint' }, 'Each motion has its own strength and speed, and adds to any ∿ settings above; several can be on at once.'),
      ...(multi ? [] : (sel.motions ?? []).filter(m => MOTIONS.some(p => p.id === m.id)).map(motionCard)),
      h('div', { class: 'param' }, 'Add a motion', h('select', { title: 'Adds a motion with its own settings; your ∿ settings stay as they are',
        onchange: e => { const id = e.target.value; if (!id) return; set(l => applyPreset(l, id)); seal(); rebuild(); } },
        h('option', { value: '' }, 'Choose…'), ...presets.filter(p => !on.includes(p.id)).map(p => h('option', { value: p.id, title: p.hint }, p.name))), h('span')),
      h('h3', {}, 'Move and size'),
      range('Move ←→', () => sel.dx ?? 0, (l, v) => { l.dx = v; }, RANGES.dx.min, RANGES.dx.max, 0.001, 'Move ←→', { typeMin: -2, typeMax: 2 }),
      range('Move ↑↓', () => sel.dy ?? 0, (l, v) => { l.dy = v; }, RANGES.dy.min, RANGES.dy.max, 0.001, 'Move ↑↓', { typeMin: -2, typeMax: 2 }),
      range('Size (%)', () => sel.scale ?? 1, (l, v) => { l.scale = v; }, RANGES.scale.min, RANGES.scale.max, 0.01, 'Size', { pct: true, typeMin: 0, typeMax: 10 }),
      h('p', { class: 'hint' }, 'Move and Size are there to be animated: leave them at 0 and 100% and click ∿.' + (sel.type === 'image' ? ' For a picture, Zoom and Focus above do the same inside its frame.' : '')),
      h('button', { class: 'linkish', disabled: !moving, title: 'Stop every animation on ' + (multi ? 'these layers' : 'this layer') + ': motions, ∿ settings, reveal, Move and Size, and animated effect settings (⌘Z brings it back)',
        onclick: () => { set(l => resetMotion(l)); seal(); this.openTracks.clear(); rebuild(); } }, '↺ Reset all motion on ' + (multi ? 'these layers' : 'this layer')));
    box.append(h('h2', { style: { marginTop: '14px' } }, 'Motion (Reels)'), h('p', { class: 'hint' }, 'Press ▶ under the flyer to watch. Typewriter and glitch spell text out; other layers fade. Any setting with ∿ next to it can move too: click ∿.'), motion);
    box.append(h('h2', { style: { marginTop: '14px' } }, 'Effects and Looks'));
    if (multi) {
      box.append(h('p', { class: 'hint' }, 'Effects already on each layer are edited one layer at a time. Adding one here adds it to all of them.'), this.addEffectSelect(step => this.actions.addEffect(step)),
        h('button', { class: 'linkish', onclick: () => this.actions.openLibrary('looks') }, 'Browse Looks and effects…'));
    } else this.effectList(box, sel.effects, fn => this.store.change(d => fn(d.layers.find(l => l.id === sel.id).effects), null), (fn, key) => set(l => fn(l.effects), key), sel.id);
    const aside = box.closest('aside');
    if (aside && scroll != null) aside.scrollTop = scroll;
  }

  /** Add the ∿ animate button to a slider row; its settings open underneath. Returns the row (or a group with the panel).
   *  putTrack(fn, key) changes the track; putTrack(null) removes it (Reset). */
  animated(row, id, tr, putTrack, min, max, step, value, rebuild, opts = {}) {
    const span = max - min, k = opts.pct ? 100 : 1, pc = opts.pct ? ' (%)' : '';
    const D = this.store.doc.duration ?? 15;
    const sub = this.trackSlider(putTrack, rebuild);
    const box = this.trackBox(row, id, tr, putTrack, rebuild, TRACK_MODES, mode => putTrack(t => {
      t.mode = mode || undefined;
      if (mode === 'ab' && t.from == null) { t.from = value >= min + span / 2 ? min : max; t.to = value; t.start = 0; t.dur = 1; } // A to B ends where the slider is
      if (mode === 'flicker' && t.amount == null) t.amount = 0.4;
    }));
    if (!box) return row;
    const count = label => sub(label, tr.cycles ?? 1, 1, 24, 1, (t, x) => { t.cycles = x; }, 'c', { typeMin: 0, typeMax: 10000, redraw: true });
    const other = this.trackCheck('The other way', tr?.reverse, putTrack, (t, v) => { t.reverse = v; });
    if (tr?.mode === 'swing' || tr?.mode === 'flicker') box.append(sub('How far (%)', Math.abs(tr.amount ?? (tr.mode === 'flicker' ? 0.4 : 0.25)), 0, 1, 0.01, (t, x) => { t.amount = x; }, 'a', { scale: 100, typeMax: tr.wrap ? 20 : 1 }),
      count(tr.mode === 'flicker' ? 'How often' : 'Times per loop'), other,
      h('p', { class: 'hint' }, tr.mode === 'flicker' ? 'Jumps away from the slider value now and then; “The other way” jumps the other way.'
        : tr.wrap ? 'Swings both ways round the slider value; “The other way” starts the other way.' : 'Swings round the slider value, staying inside the slider’s range; “The other way” starts the other way.'));
    if (tr?.mode === 'go') box.append(count('Times per loop'), other,
      h('p', { class: 'hint' }, 'Goes all the way across and starts again: for Rotation that is full turns.'));
    if (tr?.mode === 'ab') box.append(sub('From' + pc, tr.from ?? value, min, max, step, (t, x) => { t.from = x; }, 'f', { scale: k, typeMin: opts.typeMin, typeMax: opts.typeMax }),
      sub('To' + pc, tr.to ?? value, min, max, step, (t, x) => { t.to = x; }, 't', { scale: k, typeMin: opts.typeMin, typeMax: opts.typeMax }),
      sub('Starts at (s)', tr.start ?? 0, 0, D, 0.05, (t, x) => { t.start = x; }, 's'), sub('Takes (s)', tr.dur ?? 1, 0.1, D, 0.05, (t, x) => { t.dur = x; }, 'd', { typeMin: 0.01 }),
      this.trackEase(tr, putTrack), this.trackCheck('Go back before the loop ends', tr.back, putTrack, (t, v) => { t.back = v; }));
    box.append(...this.notices(trackNotices(tr, opts.path, D, this.store.doc.fps ?? DEFAULT_FPS)));
    return h('div', { class: 'tracked' }, row, box);
  }
  /** "Speed" for Go from A to B: smooth start and end (as before), fast start and slow end, slow start and fast end, or steady. */
  trackEase(tr, putTrack) {
    return h('div', { class: 'param', title: 'How the change speeds up and slows down between A and B' }, 'Speed', h('select', {
      onchange: e => { putTrack(t => { if (e.target.value === 'inout') delete t.ease; else t.ease = e.target.value; }); this.store.seal(); }
    }, ...EASE_CHOICES.map(([v, label]) => h('option', { value: v, selected: (tr.ease ?? 'inout') === v }, label))), h('span'));
  }
  /** Notices under an animation: a plain note for "won't loop cleanly", a ⚠ warning for too fast and flashing. */
  notices(list) {
    return list.map(n => h('p', { class: 'hint' + (n.kind === 'loop' ? '' : ' warn') }, (n.kind === 'loop' ? '' : '⚠ ') + n.text));
  }

  /** ∿ for a color: hue turning round, swinging to another color, or A to B. */
  animatedColor(row, id, tr, putTrack, value, rebuild, path = '') {
    const D = this.store.doc.duration ?? 15;
    const sub = this.trackSlider(putTrack, rebuild);
    const count = () => sub('Times per loop', tr.cycles ?? 1, 1, 24, 1, (t, x) => { t.cycles = x; }, 'c', { typeMin: 0, typeMax: 10000, redraw: true });
    const col = (label, v, put, key) => h('div', { class: 'param' }, label, h('input', { type: 'color', value: toHex(v),
      oninput: e => putTrack(t => put(t, e.target.value), key), onchange: () => this.store.seal() }), h('span'));
    const box = this.trackBox(row, id, tr, putTrack, rebuild, COLOR_MODES, mode => putTrack(t => {
      t.mode = mode || undefined;
      if (mode === 'swing' && !t.to) t.to = '#ffffff';
      if (mode === 'ab' && !t.from) { t.from = value; t.to = t.to ?? '#ffffff'; t.start = 0; t.dur = 1; }
    }));
    if (!box) return row;
    if (tr?.mode === 'hue') box.append(count(),
      this.trackCheck('The other way', tr.reverse, putTrack, (t, v) => { t.reverse = v; }),
      h('p', { class: 'hint' }, 'Goes round the color wheel from the color above (red, yellow, green, blue…) and back to it.'));
    if (tr?.mode === 'swing') box.append(col('Swings to', tr.to ?? '#ffffff', (t, v) => { t.to = v; }, 'to'), count());
    if (tr?.mode === 'ab') box.append(col('From', tr.from ?? value, (t, v) => { t.from = v; }, 'from'), col('To', tr.to ?? value, (t, v) => { t.to = v; }, 'to'),
      sub('Starts at (s)', tr.start ?? 0, 0, D, 0.05, (t, x) => { t.start = x; }, 's'), sub('Takes (s)', tr.dur ?? 1, 0.1, D, 0.05, (t, x) => { t.dur = x; }, 'd', { typeMin: 0.01 }),
      this.trackEase(tr, putTrack), this.trackCheck('Go back before the loop ends', tr.back, putTrack, (t, v) => { t.back = v; }));
    box.append(...this.notices(trackNotices(tr, path, D, this.store.doc.fps ?? DEFAULT_FPS)));
    return h('div', { class: 'tracked' }, row, box);
  }

  /** putTrack for an animated setting of effect step i (key: a param key, or macros.N for a Look's slider). */
  stepTrack(live, i, key, init) {
    return (fn, k) => live(l => {
      const s = l[i], all = { ...(s.tracks ?? {}) }, t = { ...init, ...(all[key] ?? {}) };
      if (fn === null) delete all[key]; else { fn(t); if (t.mode) all[key] = t; else delete all[key]; }
      if (Object.keys(all).length) s.tracks = all; else delete s.tracks;
    }, k && `fx${i}tr${key}${k}`);
  }

  /** The ∿ button on the row, and (when open) the panel with the Animate menu and Reset. Returns the panel or null when closed. */
  trackBox(row, id, tr, putTrack, rebuild, modes, setMode) {
    const open = !!tr?.mode || this.openTracks.has(id);
    row.append(h('button', { class: 'anim' + (tr?.mode ? ' on' : ''), title: tr?.mode ? 'Animated: click to change or stop' : 'Animate this setting (Reels)',
      onclick: () => { if (this.openTracks.has(id)) this.openTracks.delete(id); else this.openTracks.add(id); rebuild(); } }, '∿'));
    if (!open) return null;
    return h('div', { class: 'track' },
      h('div', { class: 'param' }, 'Animate', h('select', { onchange: e => {
        const mode = e.target.value;
        setMode(mode); this.store.seal(); if (!mode) this.openTracks.delete(id); rebuild();
      } }, h('option', { value: '' }, 'Not animated'), ...modes.map(([v, t]) => h('option', { value: v, selected: tr?.mode === v }, t))),
      h('button', { class: 'reset', title: 'Reset: stop this animation and forget its settings', disabled: !tr, onclick: () => { putTrack(null); this.store.seal(); this.openTracks.delete(id); rebuild(); } }, '↺')),
      tr?.mode ? h('p', { class: 'hint' }, 'Press ▶ under the flyer to watch. ↺ resets this animation.') : null);
  }
  /** A slider plus typing box inside an ∿ panel. o: scale (100 = shown as %), typeMin/typeMax (typing past the slider's ends),
   *  redraw (rebuild when let go, so notices under it update). */
  trackSlider(putTrack, rebuild) {
    return (label, v, lo, hi, st, put, key, o = {}) => {
      const k = o.scale ?? 1, done = () => { this.store.seal(); if (o.redraw && rebuild) rebuild(); };
      const input = h('input', { type: 'range', min: lo, max: hi, step: st, value: v });
      const num = numBox(v, o.typeMin ?? lo, o.typeMax ?? hi, x => { input.value = x; putTrack(t => put(t, x), key); done(); }, k);
      input.addEventListener('input', () => { num.value = fmt(+input.value * k); putTrack(t => put(t, +input.value), key); });
      input.addEventListener('change', done);
      return h('div', { class: 'param' }, label, input, num, h('span'));
    };
  }
  trackCheck(label, on, putTrack, put) {
    return h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!on, onchange: e => { putTrack(t => put(t, e.target.checked)); this.store.seal(); } }), label);
  }

  flyerInspector(box) {
    const doc = this.store.doc;
    const set = (fn, key) => this.store.change(fn, key && 'flyer:' + key, false);
    box.append(h('h2', {}, 'Flyer'), h('p', { class: 'hint' }, 'No layer selected. Click the flyer to pick a layer; ⇧-click to pick several.'),
      h('div', { class: 'param' }, 'Background', h('input', { type: 'color', value: toHex(doc.background), oninput: e => set(d => { d.background = e.target.value; }, 'bg'), onchange: () => this.store.seal() }), h('span')),
      h('div', { class: 'param' }, 'Flyer colors', h('span', { class: 'swatches' }, ...(doc.palette ?? []).map((c, i) => {
        const inp = h('input', { type: 'color', value: toHex(c), title: ['dark', 'main', 'accent', 'hot', 'light'][i] ?? '', oninput: e => set(d => { d.palette[i] = e.target.value; }, 'pal' + i), onchange: () => this.store.seal() });
        inp.style.width = '22px'; return inp;
      })), h('span')),
      h('p', { class: 'hint' }, 'Flyer colors: Looks, 3D reflections and new layers take their colors from these five (dark, main, accent, hot, light).'),
      h('h2', { style: { marginTop: '14px' } }, 'Whole-flyer effects'));
    this.effectList(box, doc.globalEffects, fn => this.store.change(d => fn(d.globalEffects)), (fn, key) => set(d => fn(d.globalEffects), key), 'flyer');
  }

  addEffectSelect(onAdd) {
    return h('select', { onchange: e => { const v = e.target.value; if (!v) return; const [k, id] = v.split(':');
      onAdd(k === 'look' ? { look: id, macros: [0.6, 0.5] } : { effect: id, params: {} }); } },
      h('option', { value: '' }, '+ Add effect or Look…'),
      h('optgroup', { label: 'Looks' }, ...Object.entries(LOOKS).map(([id, l]) => h('option', { value: 'look:' + id }, l.name))),
      h('optgroup', { label: 'Effects' }, ...Object.entries(EFFECTS).map(([id, e]) => h('option', { value: 'fx:' + id }, `${e.name} (${e.category})`))));
  }

  /** Effect stack editor. structural(fn) for add/remove/reorder; live(fn,key) for sliders. */
  effectList(box, list, structural, live, owner) {
    const rebuild = () => setTimeout(() => this.renderInspector());
    list.forEach((step, i) => {
      const def = step.look ? LOOKS[step.look] : EFFECTS[step.effect];
      if (!def) return;
      const card = h('div', { class: 'fx' }, h('header', {},
        h('input', { type: 'checkbox', checked: step.enabled !== false, title: 'On/off', onchange: e => structural(l => { l[i].enabled = e.target.checked; }) }),
        h('strong', {}, def.name, step.look ? h('span', { class: 'badge', style: { marginLeft: '6px' } }, 'Look') : ''),
        step.look ? h('button', { title: 'Show every setting (turns the Look into separate effects)', onclick: () => structural(l => {
          l.splice(i, 1, ...LOOKS[step.look].build(step.macros, this.store.doc.palette).map(s => ({ effect: s.effect, params: { ...s.params } }))); }) }, 'Advanced') : '',
        h('button', { title: 'Move up', onclick: () => structural(l => { if (i > 0) [l[i - 1], l[i]] = [l[i], l[i - 1]]; }) }, '↑'),
        h('button', { title: 'Remove', onclick: () => structural(l => { l.splice(i, 1); }) }, '✕')));
      const ctrl = (label, value, min, max, stepv, put, key, trackKey) => {
        const input = h('input', { type: 'range', min, max, step: stepv, value });
        const num = numBox(value, min, max, v => { input.value = v; live(l => put(l[i], v), key); this.store.seal(); });
        input.addEventListener('input', () => { num.value = fmt(+input.value); live(l => put(l[i], +input.value), key); });
        input.addEventListener('change', () => this.store.seal());
        const row = h('div', { class: 'param' }, label, input, num);
        if (!trackKey) { row.append(h('span')); return row; }
        const putTrack = this.stepTrack(live, i, trackKey, { min, max });
        return this.animated(row, `${owner}:fx${i}:${trackKey}`, step.tracks?.[trackKey], putTrack, min, max, stepv, value, rebuild, { path: step.look ? label : trackKey });
      };
      if (step.look) {
        def.macros.forEach((m, j) => card.append(ctrl(m, step.macros?.[j] ?? 0.5, 0, 1, 0.01, (s, v) => { s.macros = [...(s.macros ?? [0.6, 0.5])]; s.macros[j] = v; }, `fx${i}m${j}`, `macros.${j}`)));
      } else {
        for (const p of def.params) {
          const v = step.params?.[p.key] ?? p.default;
          card.append(p.type === 'color'
            ? this.animatedColor(h('div', { class: 'param' }, p.label, h('input', { type: 'color', value: toHex(v), oninput: e => live(l => { l[i].params = { ...l[i].params, [p.key]: e.target.value }; }, `fx${i}${p.key}`), onchange: () => this.store.seal() }), h('span')),
              `${owner}:fx${i}:${p.key}`, step.tracks?.[p.key], this.stepTrack(live, i, p.key, { kind: 'color' }), toHex(v), rebuild, p.key)
            : ctrl(p.label, v, p.min, p.max, p.step, (s, val) => { s.params = { ...s.params, [p.key]: val }; }, `fx${i}${p.key}`, p.key));
        }
        if (step.anim?.key) { // older flyers: the one-setting swing from before ∿ existed
          const p = def.params.find(x => x.key === step.anim.key);
          card.append(h('p', { class: 'hint' }, `${p?.label ?? step.anim.key} swings (older setting). `, h('button', { class: 'linkish', onclick: () => structural(l => { delete l[i].anim; }) }, 'Stop it')));
        }
      }
      box.append(card);
    });
    box.append(this.addEffectSelect(step => structural(l => l.push(step))), h('button', { class: 'linkish', onclick: () => this.actions.openLibrary('looks') }, 'Browse Looks and effects…'));
  }
}

const fmt = v => (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? (+v.toFixed(1)).toString() : Math.abs(v) >= 1 ? (+v.toFixed(2)).toString() : (+v.toFixed(3)).toString());
function toHex(c) {
  if (/^#[0-9a-f]{6}$/i.test(c)) return c;
  if (/^#[0-9a-f]{3}$/i.test(c)) return '#' + [...c.slice(1)].map(x => x + x).join('');
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c ?? '');
  return m ? '#' + [m[1], m[2], m[3]].map(v => (+v).toString(16).padStart(2, '0')).join('') : '#000000';
}
export { newLayer, uid };
