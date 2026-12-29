import React, { useEffect, useState } from 'react';
import { detectParts } from './questionParts.js';
import { readPaper } from './readPaper.js';
import { call } from './api.js';

export default function PartImport({ file, paper, id, onApply, onPending }) {
  const [status, setStatus] = useState('');
  const [source, setSource] = useState('');
  const [rows, setRows] = useState([]);
  const [reading, setReading] = useState(false);
  function preview(text) {
    const found = detectParts(text);
    setRows(found);
    onPending(found.length > 0);
    setStatus(found.length ? 'Check every question and sub-question against the original paper. Add any missed parts before publishing.' :
      'No numbered parts found. The original paper remains accessible, but answer boxes must be added manually. Paste numbered questions below or add parts in section 6.');
  }
  useEffect(() => {
    let stale = false;
    setRows([]); setSource(''); setStatus(''); onPending(false);
    setReading(!!file);
    if (file) {
      onPending(true);
      readPaper(file).then(text => { if (!stale) preview(text); }).catch(() => {
        if (!stale) { preview(''); }
      }).finally(() => { if (!stale) setReading(false); });
    }
    return () => { stale = true; };
  }, [file]);
  async function existing() {
    setReading(true); onPending(true);
    try {
      const { url } = await call('file', { teacher: true, query: { id } });
      const res = await fetch(url);
      if (!res.ok) throw new Error();
      preview(await readPaper(new File([await res.blob()], paper.name)));
    } catch { preview(''); }
    finally { setReading(false); }
  }
  function clear() { setRows([]); setStatus(''); onPending(false); }
  return <div className="acc-import">
    <h3>Editable answer booklet</h3>
    <p>Upload a text PDF or DOCX to detect parts. Diagrams stay in the original paper. Each part gets a separate answer box.</p>
    {paper?.existing && <button type="button" disabled={reading} onClick={existing}>Detect parts from saved paper</button>}
    <p role="status">{reading ? 'Reading the question paper…' : status}</p>
    <details>
      <summary>Paste numbered questions instead</summary>
      <textarea aria-label="Numbered questions" rows={5} value={source} onChange={e => setSource(e.target.value)} placeholder={'1(a)(i) Name the organelle. [1]\n(ii) Explain its function. [2]'} />
      <button type="button" disabled={reading || !source.trim()} onClick={() => preview(source)}>Detect parts</button>
    </details>
    {!!rows.length && <>
      <h4>{rows.length} answer boxes detected</h4>
      <ol>{rows.map((q,i) => <li key={i}><b>{q.question_number}</b><span>{q.prompt || 'Refer to original paper'}</span><b>{q.marks_available === '' ? 'Check marks' : q.marks_available + ' mk'}</b></li>)}</ol>
      <p>Using this draft replaces section 6, including expected answers. Enter any missing marks and marking criteria there.</p>
      <div className="acc-actions">
        <button type="button" className="primary" disabled={rows.length > 300} onClick={() => { onApply(rows); clear(); }}>Use draft and edit</button>
        <button type="button" onClick={clear}>Keep current questions</button>
      </div>
      {rows.length > 300 && <p>Maximum 300 parts. Paste a shorter list.</p>}
    </>}
  </div>;
}

