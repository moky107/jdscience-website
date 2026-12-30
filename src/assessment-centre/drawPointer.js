// All input uses the same normalised coordinates, independent of zoom.
// Trackpads normally appear to the browser as a mouse, so an optional latch
// lets users draw without physically holding the left button down.
const coord=n=>Math.max(0,Math.min(1000,Math.round(n*1000)));
export function strokePoint(event,rect){
  return [coord((event.clientX-rect.left)/Math.max(1,rect.width)),coord((event.clientY-rect.top)/Math.max(1,rect.height))];
}
export function pointerStyle(event,trackpad){
  return trackpad&&event.pointerType==='mouse'?'latched':'contact';
}
export function beginStroke(event,rect,trackpad){
  if(event.button!==0||event.isPrimary===false)return null;
  return {id:event.pointerId,style:pointerStyle(event,trackpad),d:strokePoint(event,rect)};
}
export function extendStroke(stroke,event,rect){
  if(!stroke||stroke.id!==event.pointerId)return false;
  const samples=event.nativeEvent?.getCoalescedEvents?.()||[],events=samples.length?samples:[event];
  for(const ev of events){
    const [x,y]=strokePoint(ev,rect),d=stroke.d;
    if(Math.hypot(x-d.at(-2),y-d.at(-1))>=2&&d.length<4000)d.push(x,y);
  }
  return true;
}
export function completeStroke(stroke){
  const d=[...stroke.d];
  if(d.length===2)d.push(d[0]+(d[0]<1000?1:-1),d[1]);
  return d;
}
