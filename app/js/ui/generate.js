// Generate panel: Generate and Variations buttons, the Calm↔Wild and Clean↔Gritty knobs, hero source and locks.
// Each flyer is made in two steps (core/generator.js): candidate backdrops (background, picture, hero, frame) are drawn
// small without text and measured into a brightness/busyness grid, then the text is set where it reads best. The
// finished flyer gets one more contrast check against what is really drawn behind each text (fixContrast).
// Reads: the library (own and built-in models and pictures; each picture's main colors are sampled once at 32×32).
import { backdrops, finish, pickBest, fixContrast, variationPlan, gridFromPixels, gridSize, textRect, COMPOSITION_NAMES } from '../core/generator.js';
import { luminance, dominantColors } from '../core/color.js';
import { formatSize } from '../core/formats.js';
import { coverTime } from '../core/anim.js';
import { waitForAssets } from '../export/export.js';
import { getOriginal } from '../render/models.js';

const $ = s => document.querySelector(s);
const LOCKS = [['font', 'Title font'], ['palette', 'Colors'], ['hero', 'Hero'], ['layout', 'Layout'], ['look', 'Look'], ['background', 'Background']];
const GRID_W = 96; // px wide for measuring a backdrop
const HERO_NAMES = { mine3d: 'your 3D model', minephoto: 'your photo', lib3d: 'built-in 3D', shapes: '3D shape', text3d: '3D artist name', halo: 'chrome halo', none: 'no hero', locked: 'the kept hero' };

export class GeneratePanel {
  constructor({ store, library, pipeline, brand, envFor, setStatus, isSlow, afterRender, showCover }) {
    Object.assign(this, { store, library, pipeline, brand, envFor, setStatus, isSlow, afterRender, showCover });
    this.busy = false;
    this.colors = new Map(); // picture reference -> its 5 main colors
    const locks = $('#genLocks');
    for (const [k, label] of LOCKS) {
      const l = document.createElement('label'); l.className = 'inline';
      l.innerHTML = `<input type="checkbox" data-lock="${k}"> ${label}`;
      locks.append(l);
    }
    $('#genGo').onclick = () => this.generateOne();
    $('#genVar').onclick = () => this.variations();
  }

  /** Own and built-in models and pictures Generate may use (the cockpit is a frame, not a background). */
  assets() {
    const lib = this.library, frame = i => (i.tags ?? []).includes('frame');
    return {
      mineModels: lib.mine.filter(a => a.kind === 'model').map(a => ({ src: 'mine:' + a.sha, name: a.name })),
      mineImages: lib.mine.filter(a => a.kind === 'image').map(a => 'mine:' + a.sha),
      libModels: (lib.models ?? []).map(m => ({ src: 'lib:' + m.file, name: m.name, credit: m.credit, tags: m.tags })),
      libImages: (lib.libImages ?? []).filter(i => !frame(i)).map(i => ({ src: 'lib:' + i.file, credit: i.credit, tags: i.tags })),
      frames: (lib.libImages ?? []).filter(frame).map(i => ({ src: 'lib:' + i.file, credit: i.credit })),
    };
  }

  /** A picture to sample: built-in ones from their small thumbnails, own ones from the library (null if it won't load). */
  picture(src) {
    const item = this.library.builtIn(src);
    if (item?.thumb) return new Promise(res => { const img = new Image(); img.onload = () => res(img); img.onerror = () => res(null); img.src = 'library/' + item.thumb; setTimeout(() => res(null), 4000); });
    return new Promise(res => {
      const t0 = performance.now();
      const poll = () => { const img = this.library.getImage(src); if (img) res(img); else if (performance.now() - t0 > 4000) res(null); else setTimeout(poll, 60); };
      poll();
    });
  }

  /** The 5 main colors of every picture Generate may use as a background (each sampled once). */
  async pictureColors(assets) {
    const srcs = [...assets.mineImages, ...assets.libImages.map(i => i.src)];
    await Promise.all(srcs.filter(s => !this.colors.has(s)).map(async src => {
      const img = await this.picture(src);
      if (!img) return;
      const c = document.createElement('canvas'); c.width = c.height = 32;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, 32, 32);
      this.colors.set(src, dominantColors(ctx.getImageData(0, 0, 32, 32).data, 5));
    }));
    return Object.fromEntries(srcs.filter(s => this.colors.has(s)).map(s => [s, this.colors.get(s)]));
  }

  async input(extra = {}) {
    const doc = this.store.doc;
    const locks = {};
    document.querySelectorAll('[data-lock]').forEach(c => { locks[c.dataset.lock] = c.checked; });
    const assets = this.assets();
    return {
      format: structuredClone(doc.format), events: doc.events.map(e => ({ ...e })), brand: this.brand.profile,
      catalog: { palettes: this.library.palettes, fonts: this.library.fonts.map(f => f.family) },
      knobs: { wild: +$('#genWild').value, gritty: +$('#genGrit').value, hero: $('#genHero').value },
      locks, prev: doc, assets, mineImages: assets.mineImages, imageColors: await this.pictureColors(assets), slow: this.isSlow(),
      ...extra,
    };
  }

  /** Brightness and busyness of a backdrop as it is really drawn (small, no text). */
  measure(doc) {
    const size = formatSize(doc.format), W = GRID_W, H = Math.max(1, Math.round(GRID_W * size.h / size.w));
    const canvas = this.pipeline.exportCanvas(doc, W, H, { ...this.envFor(doc), placeholders: false, time: 0 });
    const { cols, rows } = gridSize(doc.format);
    return gridFromPixels(canvas.getContext('2d').getImageData(0, 0, W, H).data, W, H, cols, rows);
  }

  /** A generated doc: two backdrops measured for real, the text set on each, the better one kept, then its contrast
   *  checked against what is really drawn behind the text. A Reel that shows one date at a time gets the length it needs. */
  async make(seed, extra) {
    const input = await this.input(extra);
    const results = [];
    for (const cand of backdrops(input, seed, 2)) {
      await waitForAssets(cand.doc, this.library, 6000); // model files and pictures first, or the grid would miss them
      for (const l of cand.doc.layers) { // an own model without colors of its own would show as plain clay: chrome instead
        if (l.type === 'model' && l.data.look === 'original' && getOriginal(l.data.src, this.library)?.plain) Object.assign(l.data, { look: 'chrome', envPreset: 'neon', roughness: 0.12, exposure: 1 });
      }
      await waitForAssets(cand.doc, this.library, 6000);
      results.push(finish(cand, this.measure(cand.doc)));
    }
    const doc = pickBest(results, seed);
    doc.duration = Math.max(this.store.doc.duration ?? doc.duration, doc.gen.minDuration ?? 0);
    await this.fixContrast(doc);
    return doc;
  }

  async fixContrast(doc) {
    const size = formatSize(doc.format), W = 180, H = Math.max(1, Math.round(180 * size.h / size.w)), A = size.h / size.w;
    const backdrop = { ...doc, layers: doc.layers.map(l => (l.type === 'text' || l.type === 'events' ? { ...l, visible: false } : l)) };
    await waitForAssets(backdrop, this.library, 4000);
    const env = { ...this.envFor(backdrop), placeholders: false, time: coverTime(doc) };
    const ctx = this.pipeline.exportCanvas(backdrop, W, H, env).getContext('2d');
    const px = ctx.getImageData(0, 0, W, H).data;
    const sample = l => { // a 6×4 grid over where the letters go (curved text: its band, not its whole box)
      const R = textRect(l, A), out = [];
      for (let j = 0; j < 4; j++) for (let i = 0; i < 6; i++) {
        const x = Math.round((R.x0 + (R.x1 - R.x0) * (i + 0.5) / 6) * W), y = Math.round((R.y0 + (R.y1 - R.y0) * (j + 0.5) / 4) * H);
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const k = (y * W + x) * 4;
        out.push(luminance([px[k], px[k + 1], px[k + 2]]));
      }
      return out;
    };
    return fixContrast(doc, sample);
  }

  describe(doc) {
    const g = doc.gen;
    const pal = g.paletteFrom === 'picture' ? 'colors from the picture' : this.library.palettes.find(p => JSON.stringify(p.colors) === JSON.stringify(g.palette))?.name ?? 'brand colors';
    const hero = g.heroKind === 'mine3d' || g.heroKind === 'lib3d' ? `${HERO_NAMES[g.heroKind]} (${g.heroName})` : HERO_NAMES[g.heroKind] ?? 'none';
    return `${COMPOSITION_NAMES[g.layout] ?? g.layout}, hero: ${hero}, ${pal}, ${g.pairing.title[0]} + ${g.pairing.info[0]}, seed ${g.seed}`;
  }

  async guard(fn) {
    if (this.busy) return;
    this.busy = true; $('#genGo').disabled = $('#genVar').disabled = true;
    try { await fn(); } catch (e) { console.error(e); alert('Generate failed: ' + e.message); }
    finally { this.busy = false; $('#genGo').disabled = $('#genVar').disabled = false; this.pipeline.clearCache(); this.afterRender(); }
  }

  generateOne() {
    return this.guard(async () => {
      this.setStatus('Generating…');
      const doc = await this.make(1 + Math.floor(Math.random() * 99999));
      this.store.replace(doc); this.showCover?.();
      this.setStatus(`Generated: ${this.describe(doc)}. Undo goes back.`);
    });
  }

  /** Six small previews to pick from, each a different composition (all the same one when Layout is locked). */
  variations() {
    return this.guard(async () => {
      const dlg = $('#varDialog'), grid = $('#varGrid');
      grid.replaceChildren();
      dlg.showModal();
      const size = formatSize(this.store.doc.format), tw = 200, th = Math.round(200 * size.h / size.w);
      const base = 1 + Math.floor(Math.random() * 99000);
      const plan = variationPlan(await this.input(), base);
      for (let i = 0; i < 6 && dlg.open; i++) {
        const doc = await this.make(base + i * 13, { composition: plan[i] });
        await waitForAssets(doc, this.library, 4000);
        const c = this.pipeline.exportCanvas(doc, tw, th, { ...this.envFor(doc), placeholders: false, time: coverTime(doc) });
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'variation'; btn.title = this.describe(doc);
        btn.append(c);
        btn.onclick = () => { dlg.close(); this.store.replace(doc); this.showCover?.(); this.setStatus(`Picked: ${this.describe(doc)}. Undo goes back.`); };
        grid.append(btn);
      }
    });
  }
}
