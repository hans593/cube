import { demo } from './demo';
// Ingen hemmeligheter her: bare adresser. Uten dem kjører appen i demo.
const API = process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, ''), AUTH = process.env.EXPO_PUBLIC_AUTH_URL;
export const isDemo = !API || !AUTH;
let auth, token = null;
async function client() {
  if (!auth) { const { createAuthClient } = await import('@neon/auth'); auth = createAuthClient(AUTH); }
  return auth;
}
// Innloggingsbiblioteket gir ikke alltid et JWT med en gang, så vi prøver flere veier (som på smarthus).
async function fetchToken() {
  const a = await client(), jwt = t => (typeof t === 'string' && t.split('.').length === 3 ? t : null);
  for (const get of [
    async () => (await a.getSession())?.data?.session?.token,
    async () => (await a.token?.())?.data?.token,
    () => a.getJWTToken?.(),
    async () => { const r = await fetch(AUTH + '/token', { credentials: 'include' }); return (r.ok ? (await r.json()).token : null) || r.headers.get('set-auth-jwt'); },
  ]) { try { const t = jwt(await get()); if (t) return t; } catch {} }
  return null;
}
export async function signIn(email, password, create) {
  const a = await client();
  const r = create ? await a.signUp.email({ email, password, name: email }) : await a.signIn.email({ email, password });
  if (r?.error) throw new Error(r.error.message || 'Fikk ikke logget inn');
  token = await fetchToken(); if (!token) throw new Error('Innlogget, men fikk ikke nøkkel til serveren');
}
export async function restore() { if (isDemo) return true; try { token = await fetchToken(); } catch {} return !!token; }
export async function signOut() { token = null; if (!isDemo) await (await client()).signOut(); }
export async function api(method, path, body, retried) {
  if (isDemo) return demo(method, path, body);
  const r = await fetch(API + path, { method, headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  if (r.status === 401 && !retried) { token = await fetchToken(); return api(method, path, body, true); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Serveren svarte ' + r.status);
  return data;
}
