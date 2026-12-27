import './store';
import { demo } from './demo';
// Ingen hemmeligheter her: bare adresser og den publiserbare nøkkelen. Uten dem kjører appen i demo.
const API = process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, ''), AUTH = process.env.EXPO_PUBLIC_AUTH_URL?.replace(/\/+$/, ''), KEY = process.env.EXPO_PUBLIC_AUTH_KEY;
export const isDemo = !API || !AUTH || !KEY;
const STORE = 'cube-innlogging';
let token = null, expires = 0, refresh = null, pending = null;
const remember = s => {
  token = s?.access_token || null; refresh = s?.refresh_token || null; expires = s ? Date.now() + (s.expires_in || 3600) * 1000 : 0;
  try { if (refresh) globalThis.localStorage.setItem(STORE, refresh); else globalThis.localStorage.removeItem(STORE); } catch {}
};
async function auth(path, body, bearer, method = 'POST') {
  const r = await fetch(AUTH + path, { method, headers: { apikey: KEY, 'content-type': 'application/json', ...(bearer && { authorization: 'Bearer ' + bearer }) }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error_description || data.msg || 'Fikk ikke logget inn'), { status: r.status });
  return data;
}
// Fornyer innloggingen. Flere kall samtidig deler samme fornying, siden nøkkelen bare kan brukes én gang.
function renew() {
  pending ||= (async () => {
    try { remember(await auth('/token?grant_type=refresh_token', { refresh_token: refresh })); }
    catch (e) { if (e.status >= 400 && e.status < 500) remember(null); else throw e; }
  })().finally(() => { pending = null; });
  return pending;
}
const here = () => encodeURIComponent(globalThis.location?.href?.split(/[?#]/)[0] || '');
// Lenken i «glemt passord»-e-posten kommer tilbake hit med en engangsinnlogging bak #.
let recovery = null;
try {
  const h = new URLSearchParams((globalThis.location?.hash || '').slice(1));
  if (h.get('type') === 'recovery' && h.get('access_token')) recovery = { access_token: h.get('access_token'), refresh_token: h.get('refresh_token'), expires_in: Number(h.get('expires_in')) || 3600 };
  if (recovery || h.get('error')) globalThis.history.replaceState(null, '', globalThis.location.pathname);
} catch {}
export const isRecovery = () => !!recovery;
export async function forgot(email) {
  if (!isDemo) await auth('/recover?redirect_to=' + here(), { email });
}
export async function setPassword(password) {
  await auth('/user', { password }, recovery.access_token, 'PUT');
  remember(recovery); recovery = null;
}
export async function signIn(email, password, create) {
  const s = await auth(create ? '/signup?redirect_to=' + here() : '/token?grant_type=password', { email, password });
  if (!s.access_token) throw new Error('Sjekk e-posten og trykk på lenken. Logg deretter inn her.');
  remember(s);
}
export async function restore() {
  if (isDemo) return true;
  try { refresh = globalThis.localStorage.getItem(STORE); if (refresh) await renew(); } catch {}
  return !!token;
}
export async function signOut() {
  const t = token; remember(null);
  if (!isDemo && t) await auth('/logout?scope=local', {}, t).catch(() => {});
}
export async function api(method, path, body, retried) {
  if (isDemo) return demo(method, path, body);
  if (refresh && Date.now() > expires - 60000) await renew();
  const r = await fetch(API + path, { method, headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  if (r.status === 401 && !retried) { if (refresh) await renew(); return api(method, path, body, true); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Serveren svarte ' + r.status);
  return data;
}
