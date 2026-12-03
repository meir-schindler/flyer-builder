// Minimal PDF writer: one JPEG per page, no library. Pure (Uint8Array in, Uint8Array out).
// page = { jpeg: Uint8Array, pxW, pxH, trimW, trimH (points), bleed (points, 0 = none), marks (bool) }
// With bleed, the image covers trim + bleed; with marks, an extra 18 pt slug holds crop marks outside the bleed.

const enc = new TextEncoder();

export function makePdf(pages) {
  const chunks = [];
  let length = 0;
  const offsets = [];
  const push = data => { const b = typeof data === 'string' ? enc.encode(data) : data; chunks.push(b); length += b.length; };
  const obj = (n, body, stream) => {
    offsets[n] = length;
    push(`${n} 0 obj\n${body}\n`);
    if (stream) { push('stream\n'); push(stream); push('\nendstream\n'); }
    push('endobj\n');
  };
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'.replace(/[\x80-\xff]/g, '')); // ascii-safe header
  const n = pages.length;
  const kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${n} >>`);
  pages.forEach((p, i) => {
    const pageN = 3 + i * 3, imgN = pageN + 1, cN = pageN + 2;
    const b = p.bleed || 0, slug = p.marks && b ? 18 : 0;
    const W = p.trimW + 2 * (b + slug), H = p.trimH + 2 * (b + slug);
    const f = v => +v.toFixed(3);
    let ops = `q ${f(p.trimW + 2 * b)} 0 0 ${f(p.trimH + 2 * b)} ${f(slug)} ${f(slug)} cm /Im0 Do Q\n`;
    if (slug) { // crop marks at the trim lines, in the slug only
      const x0 = slug + b, y0 = slug + b, x1 = x0 + p.trimW, y1 = y0 + p.trimH, L = slug - 3;
      ops += '0 0 0 1 K 0.25 w\n';
      for (const x of [x0, x1]) ops += `${f(x)} 0 m ${f(x)} ${f(L)} l S ${f(x)} ${f(H - L)} m ${f(x)} ${f(H)} l S\n`;
      for (const y of [y0, y1]) ops += `0 ${f(y)} m ${f(L)} ${f(y)} l S ${f(W - L)} ${f(y)} m ${f(W)} ${f(y)} l S\n`;
    }
    const trim = `[${f(slug + b)} ${f(slug + b)} ${f(slug + b + p.trimW)} ${f(slug + b + p.trimH)}]`;
    const bleedBox = `[${f(slug)} ${f(slug)} ${f(W - slug)} ${f(H - slug)}]`;
    obj(pageN, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(W)} ${f(H)}] /TrimBox ${trim} /BleedBox ${bleedBox} ` +
      `/Resources << /XObject << /Im0 ${imgN} 0 R >> >> /Contents ${cN} 0 R >>`);
    obj(imgN, `<< /Type /XObject /Subtype /Image /Width ${p.pxW} /Height ${p.pxH} /ColorSpace /DeviceRGB ` +
      `/BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>`, p.jpeg);
    const content = enc.encode(ops);
    obj(cN, `<< /Length ${content.length} >>`, content);
  });
  const xref = length, count = 3 + n * 3;
  let x = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let i = 1; i < count; i++) x += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  push(x + `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(length);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}
