import React, { useEffect, useRef, useState } from 'react';
import { call } from './api.js';

export default function PaperFields({ source, id, questions, place, answers, change, disabled }) {
  const [doc, setDoc] = useState(null);
  const [page, setPage] = useState(1);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(0);
  const [box, setBox] = useState(null);
  const start = useRef(null);
  const canvas = useRef(null);
  const index = Math.min(selected, questions.length - 1);
  useEffect(() => {
    let cancelled = false, task;
    setDoc(null); setPage(1); setError(''); setReady(false);
    async function open() {
      const pdf = await import('pdfjs-dist/build/pdf.mjs');
      pdf.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
      const input = source instanceof File ? { data: new Uint8Array(await source.arrayBuffer()) } :
        { url: source || (await call('file', { teacher: true, query: { id } })).url };
      if (cancelled) return;
      task = pdf.getDocument({ ...input, isEvalSupported: false });
      const result = await task.promise;
      if (!cancelled) setDoc(result);
    }
    open().catch(() => { if (!cancelled) setError('Cannot display the editable PDF. Use the original paper and answer booklet.'); });
    return () => { cancelled = true; task?.destroy(); };
  }, [source, id]);
  useEffect(() => {
    if (!doc) return;
    let cancelled = false, render;
    setReady(false);
    async function draw() {
      const p = await doc.getPage(page);
      if (cancelled) return;
      const base = p.getViewport({ scale: 1 });
      const viewport = p.getViewport({ scale: 1800 / Math.max(base.width, base.height) });
      const el = canvas.current;
      el.width = viewport.width; el.height = viewport.height;
      render = p.render({ canvasContext: el.getContext('2d'), viewport });
      await render.promise;
      if (!cancelled) setReady(true);
    }
    draw().catch(() => { if (!cancelled) setError('Page could not be rendered. Use the answer booklet.'); });
    return () => { cancelled = true; render?.cancel(); };
  }, [doc, page]);
  function point(e) {
    const r = e.currentTarget.getBoundingClientRect();
    const clamp = x => Math.min(1, Math.max(0, x));
    return [clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height)];
  }
  function rectangle(e) {
    const [x,y] = point(e), [a,b] = start.current;
    return { page, x: Math.min(x,a), y: Math.min(y,b), w: Math.abs(x-a), h: Math.abs(y-b) };
  }
  const style = b => ({ left: b.x*100+'%', top: b.y*100+'%', width: b.w*100+'%', height: b.h*100+'%' });
  const handlers = !place || !ready ? {} : {
    onPointerDown(e) {
      if (!e.isPrimary) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      start.current = point(e);
    },
    onPointerMove(e) { if (start.current) setBox(rectangle(e)); },
    onPointerCancel() { start.current = null; setBox(null); },
    onPointerUp(e) {
      if (!start.current) return;
      const b = rectangle(e);
      if (b.w >= .06 && b.h >= .025) place(index, b);
      start.current = null; setBox(null);
    },
  };
  if (error) return <p role="alert">{error}</p>;
  return <section className="acc-map">
    <div className="acc-actions">
      <button type="button" disabled={!ready || page <= 1} onClick={() => setPage(page-1)}>Previous page</button>
      <b>{doc ? 'Page ' + page + ' of ' + doc.numPages : 'Opening PDF…'}</b>
      <button type="button" disabled={!ready || page >= doc?.numPages} onClick={() => setPage(page+1)}>Next page</button>
      {place && <>
        <select aria-label="Place answer for" value={index} onChange={e => setSelected(Number(e.target.value))}>
          {questions.map((q,i) => <option key={i} value={i}>Q{q.question_number}{q.area ? ' · page ' + q.area.page : ''}</option>)}
        </select>
        <button type="button" disabled={!questions[index].area} onClick={() => place(index,null)}>Clear box</button>
      </>}
    </div>
    {place && <p>Select a part, then drag across its answer space. Draw again to move it. Leave parts without boxes in the booklet.</p>}
    <div className="acc-sheet" style={{ visibility: ready ? 'visible' : 'hidden', touchAction: place ? 'none' : 'auto', cursor: place ? 'crosshair' : 'auto' }} {...handlers}>
      <canvas ref={canvas} aria-label={'Original question paper page ' + page} />
      {questions.map((q,i) => q.area?.page !== page ? null : place ?
        <span key={i} style={style(q.area)}>Q{q.question_number}</span> :
        <textarea key={q.id} style={style(q.area)} disabled={disabled} aria-label={'On paper answer ' + q.question_number}
          placeholder={'Q' + q.question_number} value={answers[q.id] || ''} maxLength={q.question_type === 'numerical' ? 200 : q.question_type === 'mcq' ? 40 : 20000}
          onChange={e => change(q.id, e.target.value)} />)}
      {box && <span style={style(box)} />}
    </div>
  </section>;
}
