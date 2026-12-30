export async function readPaper(file,{withPages=false}={}) {
  const data = new Uint8Array(await file.arrayBuffer());
  if (/\.docx$/i.test(file.name)) {
    const { unzipSync, strFromU8 } = await import('fflate');
    const doc = unzipSync(data, { filter: f => f.name === 'word/document.xml' && f.originalSize < 10000000 })['word/document.xml'];
    if (!doc) throw new Error('Cannot read Word document');
    const xml = new DOMParser().parseFromString(strFromU8(doc), 'application/xml');
    return Array.from(xml.getElementsByTagNameNS('*', 'p'), p =>
      Array.from(p.getElementsByTagNameNS('*', 't'), t => t.textContent).join('')).join('\n');
  }
  if (!/\.pdf$/i.test(file.name)) throw new Error('Use a text PDF or DOCX');
  const pdf = await import('pdfjs-dist/build/pdf.mjs');
  pdf.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  const task = pdf.getDocument({ data, isEvalSupported: false });
  try {
    const document = await task.promise;
    const lines = [];
    for (let i = 1; i <= document.numPages; i++) {
      const page = await document.getPage(i);
      lines.push(await pdfPageText(page));
      page.cleanup();
    }
    return withPages?lines:lines.join('\n');
  } finally { await task.destroy(); }
}


export async function pdfPageText(page) {
  const lines=[];
  const { items } = await page.getTextContent();
  const rows = [];
  const glyphs = items.filter(item=>item.str?.trim()).map(item=>({
    x:item.transform[4], y:item.transform[5], width:item.width, height:Math.abs(item.height||item.transform[3]), text:item.str.trim()
  }));
  // PDF fonts frequently represent scientific exponents and units as separate
  // smaller glyphs above their baseline. Only attach immediately adjacent
  // numeric glyphs; otherwise retain ordinary original layout.
  const superscript = Object.fromEntries([...'+-−0123456789'].map((c,i)=>[c,[...'⁺⁻⁻⁰¹²³⁴⁵⁶⁷⁸⁹'][i]]));
  for(const glyph of glyphs){
    if(!/^[+\-−]?\d{1,3}$/.test(glyph.text))continue;
    const candidates=glyphs.filter(base=>base!==glyph&&base.height>glyph.height*1.25&&
      glyph.y-base.y>=2&&glyph.y-base.y<=base.height*.65&&Math.abs(glyph.x-base.x-base.width)<=1.5&&/[0-9a-z)]$/i.test(base.text));
    if(candidates.length===1){glyph.y=candidates[0].y;glyph.text=[...glyph.text].map(c=>superscript[c]||c).join('');}
  }
  for (const glyph of glyphs) {
    let row = rows.find(r => Math.abs(r.y - glyph.y) < 3);
    if (!row) { row = { y:glyph.y, items: [] }; rows.push(row); }
    row.items.push({ x:glyph.x, text:glyph.text, width:glyph.width });
  }
  for (const row of rows.sort((a,b) => b.y - a.y)) {
    const parts = row.items.sort((a,b) => a.x - b.x);
    const text = parts.map(({ x, text }, j) =>
      (j && x - parts[j-1].x - parts[j-1].width > 1 ? ' ' : '') + text).join('');
    if (/^\d+$/.test(text) && (row.y < 50 || row.y > page.view[3] - 35)) continue;
    lines.push(text);
  }
  return lines.join('\n');
}
