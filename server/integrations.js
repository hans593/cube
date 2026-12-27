// Valgfrie integrasjoner: brukeren kobler sin egen konto hos en leverandør til et hjem. Bare lesing.
// Pålogging lagres kryptert (AES-256-GCM) og sendes aldri tilbake til appen.
const ZAPTEC = 'https://api.zaptec.com';
const num = v => (v === undefined || v === null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
async function get(fetchFn, path, token) {
  const r = await fetchFn(ZAPTEC + path, { headers: { authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('Zaptec svarte ' + r.status);
  return r.json();
}
export const PROVIDERS = {
  zaptec: {
    async read({ username, password }, fetchFn) {
      const r = await fetchFn(ZAPTEC + '/oauth/token', { method: 'POST', signal: AbortSignal.timeout(8000), headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'password', username, password }).toString() });
      const token = r.ok ? (await r.json()).access_token : null;
      if (!token) throw Object.assign(new Error(r.status >= 500 ? 'Zaptec svarer ikke akkurat nå' : 'Zaptec godtok ikke e-post og passord'), { denied: r.status < 500 });
      const list = ((await get(fetchFn, '/api/chargers', token)).Data || []).slice(0, 10);
      return Promise.all(list.map(async c => {
        const s = Object.fromEntries((await get(fetchFn, `/api/chargers/${encodeURIComponent(c.Id)}/state`, token)).map(x => [x.StateId, x.ValueAsString]));
        return { id: c.Id, name: c.Name || c.DeviceId || 'Lader', online: num(s[-2]) !== 0, mode: num(s[710]), watt: num(s[513]), kwh: num(s[553]) };
      }));
    },
  },
};

// Nøkkelen utledes av en hemmelighet som bare finnes i servermiljøet, ikke i databasen.
export async function createVault(secret) {
  if (!secret) return null;
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'HKDF', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new TextEncoder().encode('cube-integrasjoner'), info: new Uint8Array() }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const params = (iv, context) => ({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(context) });
  return {
    async seal(context, value) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = new Uint8Array(await crypto.subtle.encrypt(params(iv, context), key, new TextEncoder().encode(JSON.stringify(value))));
      return btoa(String.fromCharCode(...iv, ...data));
    },
    async open(context, sealed) {
      const all = Uint8Array.from(atob(sealed), c => c.charCodeAt(0));
      return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt(params(all.slice(0, 12), context), key, all.slice(12))));
    },
  };
}
