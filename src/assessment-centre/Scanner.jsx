import React, { useEffect, useRef, useState } from 'react';
import { QrCode } from 'lucide-react';
import { scannedCode } from './scanCode.js';

export default function Scanner({ onCode, disabled }) {
  const [active, setActive] = useState(false);
  const [error, setError] = useState('');
  const video = useRef(null);
  const callback = useRef(onCode);
  useEffect(() => { callback.current = onCode; }, [onCode]);
  useEffect(() => {
    if (!active || disabled) return;
    let stream, timer, cancelled = false;
    const stop = () => stream?.getTracks().forEach(track => track.stop());
    const hide = () => { if (document.hidden) setActive(false); };
    document.addEventListener('visibilitychange', hide);
    async function start() {
      const { default: decode } = await import('jsqr');
      if (cancelled) return;
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } } });
      if (cancelled) return stop();
      const el = video.current;
      el.srcObject = stream;
      await el.play();
      if (cancelled) return;
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      timer = setInterval(() => {
        if (!el.videoWidth || el.readyState < 2) return;
        const w = canvas.width = Math.min(el.videoWidth, 720);
        const h = canvas.height = Math.round(w * el.videoHeight / el.videoWidth);
        ctx.drawImage(el, 0, 0, w, h);
        const qr = decode(ctx.getImageData(0, 0, w, h).data, w, h);
        if (!qr) return;
        const code = scannedCode(qr.data, location.origin);
        if (!code) return setError('Scan a JD Science assessment QR code.');
        clearInterval(timer);
        stop();
        setActive(false);
        setError('');
        callback.current(code);
      }, 220);
    }
    start().catch(() => {
      if (cancelled) return;
      setActive(false);
      setError('Camera unavailable. Allow camera access or type the six-character code above.');
    });
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', hide);
      clearInterval(timer);
      stop();
    };
  }, [active, disabled]);
  return <>
    <button type="button" className="acc-wide-btn" disabled={disabled} onClick={() => { setError(''); setActive(!active); }}>
      <QrCode size={20} />{active ? 'Stop scanning' : 'Scan QR code'}
    </button>
    {active && <><p role="status">Point your camera at the QR code on the teacher’s screen.</p>
      <video ref={video} muted playsInline style={{ width: '100%', maxHeight: '36vh', background: '#082d38', borderRadius: 12 }} /></>}
    {error && <p role="alert">{error}</p>}
  </>;
}
