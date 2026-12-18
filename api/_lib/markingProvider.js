// Use one provider per request. Never forward a provider key to another host.
export function markingProvider(env=process.env) {
  const direct=env.OPENAI_API_KEY?.trim();
  if(direct) return {key:direct,gateway:false};
  const oidc=env.VERCEL_ENV==='preview' || env.ASSESSMENT_AI_GATEWAY==='1';
  const key=env.AI_GATEWAY_API_KEY?.trim() || (oidc && env.VERCEL_OIDC_TOKEN?.trim());
  return key ? {key,gateway:true} : null;
}
