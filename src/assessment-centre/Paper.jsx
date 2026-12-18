import React from 'react';
const Writer = React.lazy(()=>import('./PaperWriter.jsx'));
export default function Paper(props) {
  return <React.Suspense fallback={<p>Loading PDF tools…</p>}><Writer {...props}/></React.Suspense>;
}
