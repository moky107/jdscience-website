// Coordinates are thousandths of the visible page, independent of zoom.
const prefix = '@JDpaper1:';
export function unpack(value = '') {
  if (typeof value === 'string' && value.startsWith(prefix)) {
    try {
      const {text, items} = JSON.parse(value.slice(prefix.length));
      const coord = n => Number.isInteger(n) && n >= 0 && n <= 1000;
      if (typeof text === 'string' && Array.isArray(items) && items.length <= 500 &&
          items.every(a => Number.isInteger(a.p) && a.p > 0 && a.p <= 10000 &&
            (a.d !== undefined ? (a.s === undefined || a.s === true) && Array.isArray(a.d) && a.d.length >= 4 && a.d.length % 2 === 0 && a.d.every(coord)
              : coord(a.x) && coord(a.y) && typeof a.t === 'string'))) return {text, items};
    } catch { /* ordinary text */ }
  }
  return {text:value || '', items:[]};
}
export function pack(text, items) {
  return items.length || text.startsWith(prefix) ? prefix + JSON.stringify({text, items}) : text;
}
export function hasWork(value) {
  const {text,items} = unpack(value);
  return !!text.trim() || items.some(a => a.d || a.t.trim());
}

