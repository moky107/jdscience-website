export function scannedCode(raw, origin) {
  let value = raw.trim();
  if (!/^[a-z0-9]{6}$/i.test(value)) {
    let url;
    try { url = new URL(value); } catch { return null; }
    if (url.origin !== origin && !['https://jdscience.co.uk', 'https://www.jdscience.co.uk'].includes(url.origin)) return null;
    if (!/^\/assessment-centre\/join\/?$/.test(url.pathname)) return null;
    value = url.searchParams.get('code') || '';
  }
  return /^[a-z0-9]{6}$/i.test(value) ? value.toUpperCase() : null;
}
