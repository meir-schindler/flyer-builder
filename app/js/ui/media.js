// The Library window: one place for images, 3D models, fonts and Looks, built-in and your own together.
// Does: opens as a drawer over the left side (the flyer stays in view), with tabs, search, a Built-in/Mine filter,
//       "Add files…" and drop-to-add. A click uses the item: for a target (the image box, QR logo, font… that opened
//       it) it fills that; otherwise images become a new layer, 3D goes into the selected layer or a new one, fonts go to
//       the selected layers, Looks are added to them (or to the whole flyer).
// Reads: library (built-in manifest + own IndexedDB items), store (selection), actions (useImage, useModel).
// Assumes: index.html has #libDrawer; built-in and own items stay stored apart (only shown together here).
import { modelThumb } from '../render/thumbs.js';
import { h } from './panels.js';
import { EFFECTS, LOOKS } from '../render/effects.js';

const $ = s => document.querySelector(s);
const TABS = [['images', 'Images'], ['models', '3D models'], ['fonts', 'Fonts'], ['looks', 'Looks & effects']];

export class MediaLibrary {
  constructor({ store, library, actions, setStatus }) {
    this.store = store; this.lib = library; this.actions = actions; this.setStatus = setStatus;
    this.tab = 'images'; this.target = null; this.query = ''; this.show = 'all'; this.fontTag = ''; this.urls = new Map();
    this.el = $('#libDrawer');
    this.el.append(
      h('header', {}, h('h2', {}, 'Library'), h('span', { class: 'grow' }), h('button', { class: 'close', title: 'Close (Esc)', onclick: () => this.close() }, '✕')),
      this.tabsEl = h('nav', { class: 'tabs wrap' }),
      h('div', { class: 'libTools' },
        this.searchEl = h('input', { type: 'search', placeholder: 'Search…', oninput: e => { this.query = e.target.value.trim().toLowerCase(); this.render(); } }),
        this.showEl = h('select', { title: 'Show built-in items, your own, or both', onchange: e => { this.show = e.target.value; this.render(); } },
          h('option', { value: 'all' }, 'Built-in + mine'), h('option', { value: 'mine' }, 'Mine only'), h('option', { value: 'built-in' }, 'Built-in only')),
        h('button', { onclick: () => $('#filePick').click(), title: 'Add your own images, fonts or 3D models (STL, GLB, OBJ, PLY, DRC)' }, 'Add files…')),
      this.hintEl = h('p', { class: 'hint' }),
      this.bodyEl = h('div', { class: 'libGrid' }));
    this.el.addEventListener('dragover', e => { e.preventDefault(); this.el.classList.add('dragover'); });
    this.el.addEventListener('dragleave', () => this.el.classList.remove('dragover'));
    this.el.addEventListener('drop', async e => {
      e.preventDefault(); e.stopPropagation(); this.el.classList.remove('dragover');
      const added = await this.lib.addFiles([...e.dataTransfer.files]);
      this.setStatus(added.length ? `Added ${added.length} file${added.length > 1 ? 's' : ''} to your library.` : 'Those files are not images, fonts or 3D models.');
      this.render();
    });
    window.addEventListener('keydown', e => { if (e.key === 'Escape' && this.isOpen && !document.querySelector('dialog[open]')) this.close(); });
    store.on(info => { if (this.isOpen && (info.selection || info.all)) this.render(); });
  }

  get isOpen() { return !this.el.hidden; }

  /** Open on a tab. target = { label, current, apply(value) } fills one control (e.g. "the QR logo"); null = the selection. */
  open(tab = this.tab, target = null) {
    this.tab = tab; this.target = target;
    this.el.hidden = false;
    this.render();
    window.dispatchEvent(new CustomEvent('flyer:did', { detail: 'library-open' }));
  }
  close() { this.el.hidden = true; this.target = null; }
  toggle(tab) { if (this.isOpen && (!tab || tab === this.tab) && !this.target) this.close(); else this.open(tab ?? this.tab); }

  /** Name, tags and credit match the search box. */
  match(...words) { return !this.query || words.filter(Boolean).join(' ').toLowerCase().includes(this.query); }
  allowed(origin) { return this.show === 'all' || this.show === origin; }
  url(a) { if (!this.urls.has(a.sha)) this.urls.set(a.sha, URL.createObjectURL(a.blob)); return this.urls.get(a.sha); }

  use(kind, value) {
    if (this.target) { this.target.apply(value); this.target.current = value; this.render(); return; }
    if (kind === 'image') this.actions.useImage(value);
    else if (kind === 'model') this.actions.useModel(value);
    else if (kind === 'font') this.actions.setFont(value);
    this.render();
  }

  render() {
    if (!this.isOpen) return;
    this.tabsEl.replaceChildren(...TABS.map(([id, label]) => h('button', { class: id === this.tab ? 'on' : '', onclick: () => { this.tab = id; if (this.target?.tab !== id) this.target = null; this.render(); } }, label)));
    this.showEl.disabled = this.tab === 'looks';
    const sel = this.store.selection, one = this.store.selected;
    const who = sel.length > 1 ? `the ${sel.length} selected layers` : one ? `"${one.name}"` : null;
    const body = this.bodyEl; body.replaceChildren(); body.className = 'libGrid ' + this.tab;
    const t = this.target;
    if (this.tab === 'images') {
      this.hintEl.textContent = t ? `Click a picture to use it for ${t.label}.` : 'Click a picture to add it as a new layer. Space photos need their credit line on the flyer (the proofread step reminds you).';
      const tiles = [];
      if (this.allowed('mine')) for (const a of this.lib.mine.filter(x => x.kind === 'image')) if (this.match(a.name, 'mine')) tiles.push(this.tile('image', 'mine:' + a.sha, a.name, this.url(a), a));
      if (this.allowed('built-in')) for (const im of this.lib.libImages) if (this.match(im.name, im.credit, im.license)) tiles.push(this.tile('image', 'lib:' + im.file, im.name, 'library/' + (im.thumb ?? im.file), null, im.credit));
      body.append(...(tiles.length ? tiles : [this.empty()]), this.getMore('images', 'Get more images…'));
    } else if (this.tab === 'models') {
      this.hintEl.textContent = t ? `Click a model to use it for ${t.label}.` : one?.type === 'model' ? `Click a model to show it in ${who}.` : 'Click a model to add it as a new 3D layer.';
      const tiles = [];
      if (this.allowed('mine')) for (const a of this.lib.mine.filter(x => x.kind === 'model')) if (this.match(a.name, 'mine')) tiles.push(this.tile('model', 'mine:' + a.sha, a.name, null, a));
      if (this.allowed('built-in')) for (const m of this.lib.models ?? []) if (this.match(m.name, m.credit)) tiles.push(this.tile('model', 'lib:' + m.file, m.name, null, null, m.credit));
      body.append(...(tiles.length ? tiles : [this.empty()]), this.getMore('models', 'Get more 3D models…'));
    } else if (this.tab === 'fonts') {
      const texts = sel.filter(l => l.type === 'text' || l.type === 'events' || (l.type === 'model' && l.data.source === 'text'));
      this.hintEl.textContent = t ? `Click a font to use it for ${t.label}. The flyer changes at once, so you can try several.`
        : texts.length ? `Click a font to use it for ${texts.length > 1 ? `the ${texts.length} selected text layers` : `"${texts[0].name}"`}. Try as many as you like; Undo goes back.` : 'Select a text layer first, then click a font.';
      const fonts = this.lib.allFonts();
      const tags = [...new Set(this.lib.fonts.map(f => f.tags[0]))];
      body.append(h('div', { class: 'chips' }, ...['', ...tags].map(tag => h('button', { class: tag === this.fontTag ? 'on' : '', onclick: () => { this.fontTag = tag; this.render(); } }, tag || 'All'))));
      const current = t?.current ?? texts[0]?.data.font;
      let n = 0;
      for (const f of fonts) {
        if (!this.allowed(f.origin) || (this.fontTag && !f.tags.includes(this.fontTag)) || !this.match(f.name, ...f.tags)) continue;
        this.lib.ensureFont(f.family, 400);
        n++;
        body.append(h('button', { class: 'fontTile' + (f.family === current ? ' on' : ''), title: `${f.name} · ${f.license ?? 'your font'}`, onclick: () => this.use('font', f.family) },
          h('span', { class: 'sample', style: { fontFamily: `"${f.family}"` } }, window.flyer?.brand?.profile.artist || 'Your Name'),
          h('small', {}, f.name, f.origin === 'mine' ? h('span', { class: 'badge' }, 'Mine') : ` · ${f.tags[0]}`)));
      }
      if (!n) body.append(this.empty());
      body.append(this.getMore('fonts', 'Get more fonts…'));
    } else {
      this.hintEl.textContent = `Click to add it to ${who ?? 'the whole flyer (nothing is selected)'}. Its settings appear under Effects and Looks on the right.`;
      const add = step => this.actions.addEffect(step);
      body.append(h('h3', {}, 'Looks (several effects in one)'));
      for (const [id, l] of Object.entries(LOOKS)) if (this.match(l.name, 'look')) body.append(h('button', { class: 'item', onclick: () => add({ look: id, macros: [0.6, 0.5] }) }, l.name));
      const cats = {};
      for (const [id, e] of Object.entries(EFFECTS)) if (this.match(e.name, e.category)) (cats[e.category] ??= []).push([id, e]);
      for (const [cat, list] of Object.entries(cats)) {
        body.append(h('h3', {}, cat));
        for (const [id, e] of list) body.append(h('button', { class: 'item', onclick: () => add({ effect: id, params: {} }) }, e.name));
      }
    }
  }

  empty() { return h('p', { class: 'hint' }, this.query ? 'Nothing matches the search.' : this.show === 'mine' ? 'Nothing of yours yet: click Add files…, or drop files here.' : 'Nothing here yet.'); }

  /** A picture or 3D tile; own items get a Mine badge and a remove button. */
  /** ⬢ until the model's thumbnail is drawn (once per session; render/thumbs.js), then the picture. */
  modelPic(value) {
    const icon = h('span', { class: 'icon' }, '⬢');
    modelThumb(value, this.lib).then(url => { if (url) icon.replaceWith(h('img', { src: url, alt: '' })); });
    return icon;
  }

  tile(kind, value, name, img, own, credit) {
    const on = (this.target ? this.target.current : this.store.selected?.data?.src) === value;
    const t = h('div', { class: 'tile ' + kind + (on ? ' on' : ''), title: name + (credit ? `\nCredit: ${credit}` : own ? '\nYour file' : ''), onclick: () => this.use(kind, value) },
      img ? h('img', { src: img, alt: '', loading: 'lazy' }) : kind === 'model' ? this.modelPic(value) : h('span', { class: 'icon' }, '⬢'),
      h('small', {}, name), own ? h('span', { class: 'badge' }, 'Mine') : credit ? h('span', { class: 'tag' }, 'credit') : null);
    if (own) t.append(h('button', { class: 'rm', title: 'Remove from my library', onclick: async e => {
      e.stopPropagation();
      if (!confirm(`Remove "${name}" from your library? Flyers and templates that use it will show an empty spot. This can't be undone (a backup keeps a copy).`)) return;
      await this.lib.removeAsset(own.sha);
      this.setStatus(`Removed "${name}" from your library.`);
      this.render();
    } }, '✕'));
    return t;
  }

  /** "Get more" links for one kind (fonts, images, models) from library/get-more.json. */
  getMore(kind, label) {
    const g = this.lib.getMore, list = g?.[kind];
    if (!list?.length) return '';
    return h('details', { class: 'getMore' }, h('summary', {}, label), h('p', { class: 'hint' }, g.note),
      ...list.map(x => h('div', { class: 'item' }, h('a', { href: x.url, target: '_blank', rel: 'noopener', title: 'Opens in a new tab' }, x.name), h('span', { class: 'tag' }, x.license))));
  }
}
