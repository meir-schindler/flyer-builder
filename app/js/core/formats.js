// Formats and safe zones. Pure (no DOM), so node tests can import it.
// Sizes in pixels; safe zones as fractions of the canvas (0–1), so overlays and checks work at any preview scale.

export const FORMATS = {
  'post-4x5': { name: 'Instagram Post 4:5', w: 1080, h: 1350, kind: 'post' },
  'post-4x5-lg': { name: 'Post 4:5 large (1350×1687)', w: 1350, h: 1687, kind: 'post' },
  'post-3x4': { name: 'Instagram Post 3:4', w: 1080, h: 1440, kind: 'post' },
  'reel': { name: 'Instagram Reel 9:16', w: 1080, h: 1920, kind: 'reel' },
  'letter': { name: 'US Letter print', w: 2550, h: 3300, kind: 'print', dpi: 300, inW: 8.5, inH: 11 },
  'custom': { name: 'Custom size', w: 1080, h: 1080, kind: 'custom' },
};

/** Pixel size of a doc format; print adds 0.125" bleed per side when bleed is on. */
export function formatSize(format) {
  const base = FORMATS[format.id] ?? FORMATS.custom;
  let w = format.w ?? base.w, h = format.h ?? base.h;
  const dpi = format.dpi ?? base.dpi ?? 0;
  const bleedPx = base.kind === 'print' && format.bleed ? 0.125 * dpi : 0;
  return { w: Math.round(w + 2 * bleedPx), h: Math.round(h + 2 * bleedPx), bleedPx, dpi, kind: base.kind };
}

/** Safe-zone guides as fraction rects {id,x,y,w,h,label}; id lets the Safe zones menu switch each one on or off. */
export function safeZones(format) {
  const { w, h, bleedPx, dpi, kind } = formatSize(format);
  if (kind === 'reel') {
    // Instagram's Reel overlays (2025–26): account and audio line at the top, caption and buttons along the bottom,
    // like/comment/share column down the right (~14 %); a small margin on the left. Top 7 % and bottom 11 %: half of
    // Instagram's full overlay (14 % / 22 %), as asked in feedback round 3: the overlays fade, so these strips are usable.
    return [{ id: 'reel', x: 0.06, y: 0.07, w: 0.80, h: 0.82, label: 'Reel safe area (outside it, Instagram\'s name, caption and buttons cover the flyer)' }];
  }
  if (kind === 'post') {
    const cropW = (h * 0.75) / w; // the profile grid shows a 3:4 center crop
    const z = [];
    if (cropW < 1) z.push({ id: 'grid', x: (1 - cropW) / 2, y: 0, w: cropW, h: 1, label: 'Profile grid crop (3:4)' });
    z.push({ id: 'margin', x: 0.06, y: 0.06, w: 0.88, h: 0.88, label: '6% margin' });
    return z;
  }
  if (kind === 'print') {
    const inset = bleedPx + 0.25 * dpi; // text stays 0.25" inside the trim
    const z = [];
    if (bleedPx) z.push({ id: 'trim', x: bleedPx / w, y: bleedPx / h, w: 1 - 2 * bleedPx / w, h: 1 - 2 * bleedPx / h, label: 'Trim' });
    z.push({ id: 'text', x: inset / w, y: inset / h, w: 1 - 2 * inset / w, h: 1 - 2 * inset / h, label: 'Keep text inside' });
    return z;
  }
  return [{ id: 'margin', x: 0.06, y: 0.06, w: 0.88, h: 0.88, label: '6% margin' }];
}
