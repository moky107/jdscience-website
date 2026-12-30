export function validScanSignature(extension,bytes){
  const b=Buffer.from(bytes||[]);
  if(extension==='pdf')return b.subarray(0,4).toString()==='%PDF';
  if(extension==='png')return b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if(['jpg','jpeg'].includes(extension))return b.subarray(0,3).equals(Buffer.from([255,216,255]));
  if(extension==='webp')return b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP';
  return false;
}
// A validated page count is mandatory before attaching any location metadata.
// A malformed or encrypted PDF is not proof of where a response appeared.
export async function scanPageCount(scan){
  const ext=String(scan?.name||'').split('.').pop().toLowerCase();
  if(!scan?.bytes||!validScanSignature(ext,scan.bytes))return null;
  if(ext!=='pdf')return 1;
  try{const {PDFDocument}=await import('pdf-lib');return (await PDFDocument.load(scan.bytes)).getPageCount()||null;}catch{return null;}
}
