// The library: built-in items (app/library/manifest.json + fonts/fonts.json) and the performer's own ("Mine",
// IndexedDB). Loads fonts on demand with FontFace and images by reference: "lib:<path>" or "mine:<sha256>".
// 3D model files (stl/glb/gltf/obj/ply/drc) are kept the same way; render/models.js reads them through assetInfo().
import { idbAll, idbPut, idbGet, idbDel } from './idb.js';

export const MODEL_EXTS = ['stl', 'glb', 'gltf', 'obj', 'ply', 'drc'];

export class Library {
  constructor(onChange) {
    this.onChange = onChange; // called when a font or image finishes loading (the flyer redraws)
    this.version = 0;
    this.fonts = []; this.palettes = []; this.templates = []; this.mine = []; this.myTemplates = [];
    this.fontLoads = new Map(); this.images = new Map();
  }

  async init() {
    const [manifest, fonts] = await Promise.all(['library/manifest.json', 'library/fonts/fonts.json'].map(u => fetch(u).then(r => r.json())));
    this.palettes = manifest.palettes; this.templates = manifest.templates; this.models = manifest.models ?? []; // built-in 3D models: { id, name, file, license, source, credit? }
    this.libImages = manifest.images ?? []; this.envs = manifest.environments ?? []; // built-in photos and light maps (.hdr)
    this.fonts = fonts.map(f => ({ ...f, origin: 'built-in' }));
    this.getMore = await fetch('library/get-more.json').then(r => r.json()).catch(() => null); // "Get more" links per tab
    try { this.mine = (await idbAll('assets')) ?? []; } catch (e) { console.warn('Own library unavailable', e); this.mine = []; }
    for (const a of this.mine) if (a.kind === 'font') this.registerMineFont(a);
    try { this.myTemplates = (await idbAll('templates')) ?? []; } catch { this.myTemplates = []; }
  }

  /** Save one of the performer's own templates ({ id: "mine:…", name, …template }). */
  async saveTemplate(t) {
    await idbPut('templates', t.id, t);
    this.myTemplates = [...this.myTemplates.filter(x => x.id !== t.id), t];
  }
  async deleteTemplate(id) {
    await idbDel('templates', id);
    this.myTemplates = this.myTemplates.filter(x => x.id !== id);
  }

  /** The built-in item behind a "lib:<path>" reference (image, model or light map), or null. */
  builtIn(src) {
    if (!src?.startsWith('lib:')) return null;
    const file = src.slice(4);
    return [...this.libImages, ...this.models, ...this.envs].find(x => x.file === file) ?? null;
  }

  bump() { this.version++; this.onChange?.(); }

  allFonts() { return [...this.fonts, ...this.mine.filter(a => a.kind === 'font').map(a => ({ family: a.family, name: a.family, tags: ['mine'], origin: 'mine', faces: [] }))]; }

  /** Start loading a font face (nearest weight). Returns true when it is ready to draw now. */
  ensureFont(family, weight = 400, style = 'normal') {
    const f = this.fonts.find(x => x.family === family);
    if (!f) return true; // own fonts are registered up front; unknown names fall back to sans-serif
    const face = f.faces.reduce((b, x) => (Math.abs(x.weight - weight) + (x.style !== style) * 1000 < Math.abs(b.weight - weight) + (b.style !== style) * 1000 ? x : b), f.faces[0]);
    const key = `${family}|${face.weight}|${face.style}`;
    if (this.fontLoads.get(key) === 'ready') return true;
    if (!this.fontLoads.has(key)) {
      this.fontLoads.set(key, 'loading');
      new FontFace(family, `url(library/${face.woff2})`, { weight: String(face.weight), style: face.style }).load()
        .then(ff => { document.fonts.add(ff); this.fontLoads.set(key, 'ready'); this.bump(); })
        .catch(e => { console.warn('Font failed', family, e); this.fontLoads.set(key, 'ready'); });
    }
    return false;
  }

  /** Image for a reference, or null while it loads (a redraw follows). */
  getImage(src) {
    if (!src) return null;
    const hit = this.images.get(src);
    if (hit) return hit.ready ? hit.img : null;
    const img = new Image(), entry = { img, ready: false };
    this.images.set(src, entry);
    img.onload = () => { entry.ready = true; this.bump(); };
    img.onerror = () => console.warn('Image failed', src);
    if (src.startsWith('lib:')) img.src = 'library/' + src.slice(4);
    else if (src.startsWith('mine:')) {
      idbGet('assets', src.slice(5)).then(a => { if (a) img.src = URL.createObjectURL(a.blob); });
    }
    return null;
  }

  registerMineFont(a) {
    a.blob.arrayBuffer().then(buf => new FontFace(a.family, buf).load()).then(ff => { document.fonts.add(ff); this.bump(); })
      .catch(e => console.warn('Own font failed', a.name, e));
  }

  /** Name and a loader for the bytes of a "lib:" or "mine:" reference (3D models, 3D-text fonts). */
  assetInfo(src) {
    if (src?.startsWith('lib:')) return { name: src.slice(4).split('/').pop(), buffer: () => fetch('library/' + src.slice(4)).then(r => { if (!r.ok) throw new Error(r.status + ' ' + src); return r.arrayBuffer(); }) };
    if (src?.startsWith('mine:')) {
      const sha = src.slice(5), item = this.mine.find(a => a.sha === sha);
      return { name: item?.name ?? sha, buffer: () => idbGet('assets', sha).then(a => { if (!a) throw new Error('missing ' + src); return a.blob.arrayBuffer(); }) };
    }
    return null;
  }

  /** Take one of your own files out of the library (built-in items can't be removed). */
  async removeAsset(sha) {
    await idbDel('assets', sha);
    this.mine = this.mine.filter(a => a.sha !== sha);
    this.images.delete('mine:' + sha);
    this.bump();
  }

  /** Add dropped or picked files to "Mine": images, fonts and 3D models, deduplicated by SHA-256. Returns the new items. */
  async addFiles(files) {
    const added = [];
    for (const file of files) {
      const ext = file.name.split('.').pop().toLowerCase();
      const kind = MODEL_EXTS.includes(ext) ? 'model' : file.type.startsWith('image/') ? 'image' : ['ttf', 'otf', 'woff', 'woff2'].includes(ext) ? 'font' : null;
      if (!kind) continue;
      const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))].map(b => b.toString(16).padStart(2, '0')).join('');
      let item = this.mine.find(a => a.sha === sha);
      if (!item) {
        item = { sha, kind, name: file.name, type: file.type, size: file.size, added: new Date().toISOString(), blob: file,
          family: kind === 'font' ? file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ') : undefined };
        await idbPut('assets', sha, item);
        this.mine.push(item);
        if (kind === 'font') this.registerMineFont(item);
      }
      added.push(item);
    }
    this.bump();
    return added;
  }
}
