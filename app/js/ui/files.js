// File menu: save the flyer as a .flyer file, open .flyer files (projects, templates or backups), back up the
// performer's own library to a .zip and restore it. Zip packing is in core/bundle.js; this file talks to the
// browser (IndexedDB through Library and BrandPanel, downloads, confirm boxes).
import { pack, unpack, assetsFor, newAssets, mergeTemplates, slug, PROJECT_KIND, BACKUP_KIND } from '../core/bundle.js';
import { checkTemplate, TEMPLATE_KIND } from '../core/doc.js';
import { download } from '../export/export.js';
import { safeFileName, defaultFileName } from '../core/saving.js';
import { idbGet, idbPut } from '../state/idb.js';
import { normalizeBrands } from '../core/brand.js';

const bytesOf = async items => Promise.all(items.map(async a => ({ ...a, bytes: new Uint8Array(await a.blob.arrayBuffer()) })));
// Sent as plain bytes, not "application/zip": Safari may otherwise add ".zip" to a .flyer name or unzip it on arrival.
const zipBlob = bytes => new Blob([bytes], { type: 'application/octet-stream' });
/** Ask for the file name (suggested one given); null when canceled. */
const askName = (suggested, ext) => { const n = prompt(`File name (it goes to your browser's download folder; .${ext} is added):`, suggested); return n == null ? null : safeFileName(n, ext, suggested); };
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10); // local date

export class FileMenu {
  /** deps: { store, library, brand, setStatus, addTemplate(template) → saved one (asks on a name in use), afterTemplates(id), afterAssets() } */
  constructor(deps) { Object.assign(this, deps); }

  async lastBackup() { try { return await idbGet('settings', 'lastBackup'); } catch { return null; } }

  /** Save the current flyer, with the own pictures, fonts and 3D files it uses, as one .flyer file. */
  async saveProject() {
    const doc = this.store.doc;
    const name = askName(defaultFileName(doc, today()), 'flyer');
    if (!name) return;
    const assets = await bytesOf(assetsFor(doc, this.library.mine));
    download(zipBlob(pack({ kind: PROJECT_KIND, saved: new Date().toISOString(), doc }, assets)), name);
    this.setStatus(`Saved ${name}` + (assets.length ? ` (with ${assets.length} of your own file${assets.length > 1 ? 's' : ''})` : ''));
  }

  /** Save a template as a .flyer file, with the own files it uses (so it works on another computer). ask = false: no name box. */
  async saveTemplate(tpl, ask = true) {
    const { id, saved, ...template } = structuredClone(tpl);
    const name = ask ? askName(slug(template.name, 'template'), 'flyer') : slug(template.name, 'template') + '.flyer';
    if (!name) return;
    const assets = await bytesOf(assetsFor(template, this.library.mine));
    download(zipBlob(pack({ kind: TEMPLATE_KIND, saved: new Date().toISOString(), template }, assets)), name);
    this.setStatus(`Saved ${name}` + (assets.length ? ` (with ${assets.length} of your own file${assets.length > 1 ? 's' : ''})` : ''));
  }

  /** Put files from a zip into "Mine" (skipping ones already there). Returns how many were added. */
  async addAssets(assets) {
    const fresh = newAssets(this.library.mine.map(a => a.sha), assets);
    if (fresh.length) { await this.library.addFiles(fresh.map(a => new File([a.bytes], a.name, { type: a.type }))); this.afterAssets?.(); }
    return fresh.length;
  }

  /** Open a .flyer or backup .zip: a project replaces the flyer, a template is added, a backup is restored. */
  async open(file) {
    let r;
    try { r = unpack(new Uint8Array(await file.arrayBuffer())); } catch (e) { alert(`Couldn't open ${file.name}: ${e.message}`); return; }
    const { manifest, assets, missing } = r;
    const gap = missing.length ? ` ${missing.length} file(s) were missing from it.` : '';
    if (manifest.kind === PROJECT_KIND) {
      if (!manifest.doc || !Array.isArray(manifest.doc.layers)) { alert('This project file has no flyer inside.'); return; }
      if (!confirm(`Open the flyer in ${file.name}? It replaces the flyer you have now (Undo brings it back).`)) return;
      const n = await this.addAssets(assets);
      this.store.replace(manifest.doc);
      this.setStatus(`Opened ${file.name}` + (n ? `; ${n} of its files added to Mine.` : '.') + gap);
    } else if (manifest.kind === TEMPLATE_KIND) {
      const c = checkTemplate(manifest.template);
      if (!c.ok) { alert(c.error); return; }
      const n = await this.addAssets(assets);
      const t = await this.addTemplate(c.template);
      this.setStatus(`Added template "${t.name}"` + (n ? ` and ${n} of its files` : '') + '. Click Apply to use it.' + gap);
    } else if (manifest.kind === BACKUP_KIND) {
      await this.restore(manifest, assets, file.name, gap);
    } else alert(`${file.name} was made by Flyer Builder but holds something this version doesn't know.`);
  }

  /** Back up everything in this browser: own files, own templates, brand kit and the open flyer. */
  async backup() {
    this.setStatus('Making the backup…');
    const assets = await bytesOf(this.library.mine);
    const bytes = pack({ kind: BACKUP_KIND, saved: new Date().toISOString(), templates: this.library.myTemplates, brandKit: this.brand.state, current: this.store.doc }, assets);
    const name = `flyer-builder-backup-${today()}.zip`;
    download(zipBlob(bytes), name);
    try { await idbPut('settings', 'lastBackup', new Date().toISOString()); } catch {}
    this.setStatus(`Saved ${name} (${assets.length} files, ${this.library.myTemplates.length} templates, ${(bytes.length / 1e6).toFixed(1)} MB). Keep it somewhere safe.`);
  }

  /** Merge a backup in: new files and templates are added (the newer copy of a template wins); nothing is deleted. */
  async restore(m, assets, fileName, gap = '') {
    const tpls = mergeTemplates(this.library.myTemplates, Array.isArray(m.templates) ? m.templates : []);
    const fresh = newAssets(this.library.mine.map(a => a.sha), assets);
    if (!confirm(`Restore from ${fileName} (made ${String(m.saved ?? '').slice(0, 10) || 'on an unknown date'})?\n\n` +
      `• ${fresh.length} new file(s) for Mine (${assets.length - fresh.length} already here)\n` +
      `• ${tpls.added.length} new template(s), ${tpls.replaced.length} updated\n\nNothing you have now is deleted.`)) return;
    const n = await this.addAssets(assets);
    for (const t of [...tpls.added, ...tpls.replaced]) await this.library.saveTemplate(t);
    let extra = '';
    if (m.brandKit && JSON.stringify(normalizeBrands(m.brandKit)) !== JSON.stringify(this.brand.state) && confirm('Use the brand profiles from the backup instead of the ones here?')) {
      this.brand.setState(m.brandKit); extra += ' Brand profiles restored.';
    }
    if (m.current?.layers && confirm('Also open the flyer that was open when the backup was made? (Undo brings back the one you have now.)')) {
      this.store.replace(m.current); extra += ' Flyer opened.';
    }
    this.afterTemplates();
    this.setStatus(`Restored: ${n} file(s) and ${tpls.added.length + tpls.replaced.length} template(s).` + extra + gap);
  }
}
