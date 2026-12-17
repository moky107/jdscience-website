if(process.env.VERCEL_ENV==='preview' && process.env.VERCEL_GIT_COMMIT_REF==='r2-resource-storage'){
const url='https://xugsznxfvpbifpzpuoek.supabase.co/storage/v1/object/public/resources/btec/applied-science/pearson/mark-schemes/1787318321718-2023-pdf';
try {const r=await fetch(url,{headers:{Range:'bytes=0-7'},redirect:'error',signal:AbortSignal.timeout(10000)});console.log('Public resource availability',r.status,r.headers.get('content-type'));await r.body?.cancel()}catch{console.log('Resource check unavailable')}
}