// Font files read with opentype.js, shared by 3D text (glyph outlines) and the proofread step (which letters a font has).
// Reads: built-in .woff files (library/fonts/…) or the performer's own font blobs. Writes nothing.
// Assumes: built-in fonts are the same subset in .woff and .woff2, so the .woff's letter table matches what the
// flyer draws. woff2 own fonts can't be parsed: their letters are checked by measuring on a canvas instead.
import { parse as parseFont } from 'opentype';

const fonts = new Map(); // "family|weight" -> { font, error, promise }

/** Parsed font, or null while it loads (the library bumps its version when ready) or if it failed (see fontError). */
export function fontData(family, weight, library) {
  return entry(family, weight, library).font;
}

/** The same as a promise (null if it failed). */
export function loadFontData(family, weight, library) {
  return entry(family, weight, library).promise;
}

export function fontError(family, weight) { return fonts.get(`${family}|${weight}`)?.error ?? null; }
export function fontLoading(family, weight) { const e = fonts.get(`${family}|${weight}`); return !!e && !e.font && !e.error; }

function entry(family, weight, library) {
  const key = `${family}|${weight}`;
  let e = fonts.get(key);
  if (e) return e;
  e = { font: null, error: null, promise: null };
  fonts.set(key, e);
  let load;
  const f = library.fonts.find(x => x.family === family);
  if (f) {
    const faces = f.faces.filter(x => x.woff && x.style === 'normal');
    if (!faces.length) { e.error = 'this font has no file 3D text can read'; e.promise = Promise.resolve(null); return e; }
    const face = faces.reduce((b, x) => (Math.abs(x.weight - weight) < Math.abs(b.weight - weight) ? x : b));
    load = fetch('library/' + face.woff).then(r => r.arrayBuffer());
  } else {
    const a = library.mine.find(x => x.kind === 'font' && x.family === family);
    if (!a) { e.error = 'font not found'; e.promise = Promise.resolve(null); return e; }
    if (/\.woff2$/i.test(a.name)) { e.error = 'woff2 fonts cannot be made 3D; add the .ttf, .otf or .woff'; e.woff2 = true; e.promise = Promise.resolve(null); return e; }
    load = a.blob.arrayBuffer();
  }
  e.promise = load.then(buf => { e.font = parseFont(buf); library.bump(); return e.font; })
    .catch(err => { e.error = err.message; console.warn('Font file failed', family, err); library.bump(); return null; });
  return e;
}

/** Letters of `text` the font has no shape for (each once, in order), or null while the font loads.
 *  Spaces and line breaks don't count. Own woff2 fonts are measured on a canvas (the font must be registered). */
export function missingLetters(family, weight, text, library) {
  const e = entry(family, weight, library);
  const chars = [...new Set([...String(text ?? '')].filter(c => !/\s/.test(c) && c.codePointAt(0) >= 32))];
  if (e.font) return chars.filter(c => !e.font.charToGlyphIndex(c));
  if (e.woff2) return chars.filter(c => !drawnByFont(family, c));
  return e.error ? [] : null;
}

let ctx = null;
/** Does the font itself draw this letter? Compares widths against two different stand-in fonts: with its own shape
 *  the stand-in doesn't matter. */
function drawnByFont(family, c) {
  ctx ??= document.createElement('canvas').getContext('2d');
  const w = fb => { ctx.font = `40px "${family}", ${fb}`; return ctx.measureText(c).width; };
  return w('monospace') === w('serif');
}
