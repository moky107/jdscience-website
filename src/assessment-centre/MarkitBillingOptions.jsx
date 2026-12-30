import React from 'react';

// Deliberately informational until prices, metering, terms and billing
// activation have been separately approved. No amount, buy button or redirect.
export default function MarkitBillingOptions(){
  return <section className="acc-card" aria-label="Markit payment options">
    <h2>Payment options</h2>
    <p>Paid options are being prepared. Prices and checkout are not available yet.</p>
    <ul>
      <li><strong>Monthly subscription</strong> – recurring monthly payment.</li>
      <li><strong>Annual subscription</strong> – recurring annual payment.</li>
      <li><strong>Pay per task</strong> – purchase marking credits when needed.</li>
    </ul>
    <p>Your current free allowance and saved reports remain available.</p>
  </section>;
}
