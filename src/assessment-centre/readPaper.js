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
  for (const item of items) {
    if (!item.str?.trim()) continue;
    const [, , , , x, y] = item.transform;
    let row = rows.find(r => Math.abs(r.y - y) < 3);
    if (!row) { row = { y, items: [] }; rows.push(row); }
    row.items.push({ x, text: item.str.trim(), width: item.width });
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
