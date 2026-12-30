import React from 'react';

// Usage is account information, not a prominent banner. Keep it accessible
// to the signed-in teacher and out of learner reports and printed output.
export default function MarkitUsage({entitlement}){
  if(!entitlement)return null;
  return <details className="acc-usage no-print">
    <summary>Account usage</summary>
    {entitlement.plan==='basic'
      ? <p>{entitlement.remaining==null?'Single-script allowance':entitlement.remaining+' of '+(entitlement.total||5)+' free scripts remaining'}</p>
      : <p>Premium · Up to {entitlement.maxScripts} scripts per job</p>}
  </details>;
}
