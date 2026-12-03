// Export: PNG/JPEG at full size (2× option for posts) and PDF (one JPEG per page; print gets trim, bleed, crop marks).
import { formatSize } from '../core/formats.js';
import { makePdf } from '../core/pdf.js';
import { fillSlots } from '../core/slots.js';
import { getModel, getOriginal, modelStatus } from '../render/models.js';
import { fontData, fontError } from '../render/fontdata.js';

const toBlob = (canvas, type, q) => new Promise(res => canvas.toBlob(res, type, q));

export function fileBase(doc) {
  const s = fillSlots('{series} {date}', doc.events[0]).trim() || 'flyer';
  return `${s}-${doc.format.id}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/** Wait until every font, image and 3D model file the doc uses is loaded, so the export (and Generate's small
 *  renders) never show a fallback or an empty 3D layer. A model file that failed to load counts as done. */
export async function waitForAssets(doc, library, timeoutMs = 8000) {
  const t0 = performance.now();
  for (;;) {
    let ready = true;
    for (const l of doc.layers) {
      if (!l.visible) continue;
      if ((l.type === 'text' || l.type === 'events') && !library.ensureFont(l.data.font, l.data.weight, l.data.style)) ready = false;
      if (l.type === 'events' && l.data.bigFont && !library.ensureFont(l.data.bigFont, l.data.bigWeight)) ready = false;
      if (l.type === 'image' && l.data.src && !library.getImage(l.data.src)) ready = false;
      if (l.type === 'model' && l.data.source === 'file' && l.data.src) {
        if (l.data.look === 'original') { // done also when it failed; a file without colors of its own is drawn in clay from the smooth model
          const o = getOriginal(l.data.src, library);
          if (!o || (o.plain && !getModel(l.data.src, library) && !modelStatus(l.data.src).startsWith('failed'))) ready = false;
        }
        else if (!getModel(l.data.src, library) && !modelStatus(l.data.src).startsWith('failed')) ready = false;
      }
      if (l.type === 'model' && l.data.source === 'text' && !fontData(l.data.font, l.data.weight ?? 700, library) && !fontError(l.data.font, l.data.weight ?? 700)) ready = false;
    }
    if (ready || performance.now() - t0 > timeoutMs) return ready;
    await new Promise(r => setTimeout(r, 60));
  }
}

/** Render and return {blob, name, w, h}. opts: {kind:'png'|'jpeg'|'pdf', scale:1|2, marks:bool} */
export async function exportFlyer(pipeline, doc, env, library, opts) {
  await waitForAssets(doc, library);
  const size = formatSize(doc.format);
  const scale = opts.kind === 'pdf' ? 1 : (opts.scale || 1);
  const W = Math.round(size.w * scale), H = Math.round(size.h * scale);
  const canvas = pipeline.exportCanvas(doc, W, H, { ...env, placeholders: false });
  const base = fileBase(doc);
  if (opts.kind === 'png') return { blob: await toBlob(canvas, 'image/png'), name: `${base}.png`, w: W, h: H };
  if (opts.kind === 'jpeg') return { blob: await toBlob(canvas, 'image/jpeg', 0.93), name: `${base}.jpg`, w: W, h: H };
  const jpeg = new Uint8Array(await (await toBlob(canvas, 'image/jpeg', 0.95)).arrayBuffer());
  // print: inches at 72 pt; screen formats: 96 px per inch
  const ptPerPx = size.kind === 'print' ? 72 / size.dpi : 0.75;
  const bleed = size.bleedPx * ptPerPx;
  const page = { jpeg, pxW: W, pxH: H, trimW: (W - 2 * size.bleedPx) * ptPerPx, trimH: (H - 2 * size.bleedPx) * ptPerPx, bleed, marks: !!opts.marks && bleed > 0 };
  return { blob: new Blob([makePdf([page])], { type: 'application/pdf' }), name: `${base}.pdf`, w: W, h: H };
}
