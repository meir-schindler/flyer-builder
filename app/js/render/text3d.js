// 3D text for 3D layers: opentype.js reads the font (built-in .woff, or the performer's ttf/otf/woff; not woff2),
// each glyph outline becomes three.js shapes (holes found by nesting), extruded with a bevel, laid out by hand
// with kerning and tracking. Lines split on line breaks. Result is centered with radius 1, cached by its settings.
import * as THREE from 'three';
import { fontData, fontError, fontLoading } from './fontdata.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fillSlots } from '../core/slots.js';
import { layoutGlyphs, normalizeInPlace, bendInPlace } from '../core/mesh.js';

const geoms = new Map();

export function textStatus(d) {
  const f = d.font ?? 'Orbitron', w = d.weight ?? 400, err = fontError(f, w);
  return err ? 'Font problem: ' + err : fontLoading(f, w) ? 'Loading font…' : '';
}

/** Geometry for the layer's text (radius 1), or null while the font loads or when there is nothing to show. */
export function textGeometry(d, env) {
  const text = fillSlots(d.text ?? '', env.event).trim();
  if (!text) return null;
  const font = fontData(d.font ?? 'Orbitron', d.weight ?? 400, env.library);
  if (!font) return null;
  const key = JSON.stringify([text, d.font, d.weight, d.depth, d.bevel, d.tracking, d.curve ?? 0]);
  let g;
  if (geoms.has(key)) g = geoms.get(key);
  else {
    if (geoms.size > 20) { const [k, old] = geoms.entries().next().value; old?.dispose(); geoms.delete(k); }
    g = null;
    try { g = build(font, text, d); } catch (e) { console.warn('3D text failed', e); }
    geoms.set(key, g);
  }
  // typewriter reveal: draw only the first letters of the full (already centered) text, so nothing shifts or resizes
  if (g) {
    const ends = g.userData.ends, r = d.reveal ?? 1, k = Math.floor(r * ends.length + 1e-9);
    g.setDrawRange(0, r >= 1 ? Infinity : k > 0 ? ends[k - 1] : 0);
  }
  return g;
}

function glyphShapes(glyph) {
  const sp = new THREE.ShapePath();
  for (const c of glyph.path.commands) {
    if (c.type === 'M') sp.moveTo(c.x, c.y);
    else if (c.type === 'L') sp.lineTo(c.x, c.y);
    else if (c.type === 'Q') sp.quadraticCurveTo(c.x1, c.y1, c.x, c.y);
    else if (c.type === 'C') sp.bezierCurveTo(c.x1, c.y1, c.x2, c.y2, c.x, c.y);
    else if (c.type === 'Z') sp.currentPath?.closePath();
  }
  return sp.toShapes();
}

function build(font, text, d) {
  const upm = font.unitsPerEm, depth = (d.depth ?? 0.25) * upm, bevel = (d.bevel ?? 0.03) * upm;
  const parts = [], ends = []; // ends[i]: vertices drawn once letter i (line breaks not counted) is shown
  let widest = 0, verts = 0;
  const lines = text.split('\n'), curved = Math.abs(d.curve ?? 0) >= 0.005;
  lines.forEach((line, li) => {
    const glyphs = [...line].map(ch => font.charToGlyph(ch)); // letter by letter: some fonts' ligature tables break opentype.js
    const adv = glyphs.map((g, i) => (g.advanceWidth ?? 0) + (i < glyphs.length - 1 ? font.getKerningValue(g, glyphs[i + 1]) : 0));
    const { xs, width } = layoutGlyphs(adv, upm, d.tracking ?? 0);
    widest = Math.max(widest, width);
    const y = (lines.length / 2 - li - 0.5) * upm * 1.15;
    glyphs.forEach((g, i) => {
      const shapes = glyphShapes(g);
      if (!shapes.length) { ends.push(verts); return; }
      const geo = new THREE.ExtrudeGeometry(shapes, { depth, curveSegments: curved ? 14 : 8, bevelEnabled: bevel > 0, bevelThickness: bevel,
        bevelSize: bevel * 0.6, bevelSegments: 3 });
      geo.translate(xs[i] - width / 2, y - upm * 0.35, -depth / 2);
      const part = geo.index ? geo.toNonIndexed() : geo;
      parts.push(part); verts += part.attributes.position.count; ends.push(verts);
    });
  });
  if (!parts.length) return null;
  const g = mergeGeometries(parts, false);
  parts.forEach(p => p.dispose());
  if (curved) { bendInPlace(g.attributes.position.array, d.curve, widest, g.attributes.normal?.array); if (g.attributes.normal) g.attributes.normal.needsUpdate = true; }
  normalizeInPlace(g.attributes.position.array);
  g.attributes.position.needsUpdate = true;
  g.computeBoundingSphere(); g.computeBoundingBox();
  g.userData.ends = ends;
  return g;
}
