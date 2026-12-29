// Use one provider per request. Never forward a provider key to another host.
// Vercel Functions receive the current OIDC token on x-vercel-oidc-token.
// Production and preview both use that deployment identity unless AI Gateway is switched off.

function headerValue(headers, name) {
  if (!headers) return '';
  const raw = typeof headers.get === 'function' ? headers.get(name) : headers[name] ?? headers[name.toLowerCase()];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === 'string' ? value.trim() : '';
}

function oidcAllowed(env) {
  if (env.ASSESSMENT_AI_GATEWAY === '0') return false;
  return env.ASSESSMENT_AI_GATEWAY === '1' || env.VERCEL_ENV === 'preview' || env.VERCEL_ENV === 'production';
}

function oidcToken(env, req) {
  const deployed = env.VERCEL === '1' || env.VERCEL_ENV === 'preview' || env.VERCEL_ENV === 'production';
  return (deployed ? headerValue(req?.headers, 'x-vercel-oidc-token') : '') || env.VERCEL_OIDC_TOKEN?.trim() || '';
}

export function markingProvider(env = process.env, req) {
  const direct = env.OPENAI_API_KEY?.trim();
  if (direct) return { key: direct, gateway: false };
  const gateway = env.AI_GATEWAY_API_KEY?.trim();
  if (gateway) return { key: gateway, gateway: true };
  if (!oidcAllowed(env)) return null;
  const key = oidcToken(env, req);
  return key ? { key, gateway: true } : null;
}
