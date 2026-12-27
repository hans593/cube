// Inngangen på Neon Functions. Miljøvariabler: se README (ingen verdier i repoet).
import { createApp } from './app.js';
const env = process.env;
const list = s => (s || '').split(',').map(x => x.trim()).filter(Boolean);
const b64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
let keys = [], keysAt = 0;
const getKeys = async force => {
  if (!force && keys.length && Date.now() - keysAt < 600000) return keys;
  keys = (await (await fetch(env.NEON_AUTH_JWKS_URL)).json()).keys || []; keysAt = Date.now(); return keys;
};
async function verify(token) {
  try {
    const [h, p, s] = token.split('.');
    const head = JSON.parse(new TextDecoder().decode(b64u(h))), pay = JSON.parse(new TextDecoder().decode(b64u(p)));
    if (head.alg !== 'EdDSA') return null;
    const k = (await getKeys()).find(x => x.kid === head.kid) || (await getKeys(true)).find(x => x.kid === head.kid);
    const key = await crypto.subtle.importKey('jwk', { kty: k.kty, crv: k.crv, x: k.x }, 'Ed25519', false, ['verify']);
    if (!(await crypto.subtle.verify('Ed25519', key, b64u(s), new TextEncoder().encode(h + '.' + p)))) return null;
    if (!pay.exp || pay.exp * 1000 < Date.now()) return null;
    if (pay.iss && new URL(pay.iss).origin !== new URL(env.NEON_AUTH_BASE_URL).origin) return null;
    return pay;
  } catch { return null; }
}
async function sql(query, params = []) {
  const r = await fetch(`https://${new URL(env.DATABASE_URL).host}/sql`, { method: 'POST', headers: { 'Neon-Connection-String': env.DATABASE_URL, 'content-type': 'application/json' }, body: JSON.stringify({ query, params }) });
  if (!r.ok) throw new Error('sql ' + r.status);
  return (await r.json()).rows;
}
// Uten registreringsnøkkel kan hvem som helst melde inn falske huber, så den er påkrevd i drift.
if (!env.ENROLL_KEY) throw new Error('ENROLL_KEY mangler');
export default { fetch: createApp({ sql, verify, adminIds: list(env.ADMIN_IDS), origins: list(env.ALLOWED_ORIGINS), enrollKey: env.ENROLL_KEY, idleSeconds: Number(env.IDLE_SECONDS) || 60 }) };
