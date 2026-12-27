// Valgfrie integrasjoner: brukeren kobler sin egen konto hos en leverandør til et hjem.
// Bare lesing, unntatt der leverandøren har «control» (Plejd-termostater og Zaptec-lader).
// Pålogging lagres kryptert (AES-256-GCM) og sendes aldri tilbake til appen.
// Hver leverandør gir en liste med { id, name, text }, så appen kan vise alle på samme måte.
import * as plejd from './plejd.js';

const nf = v => Number(v).toLocaleString('nb-NO', { maximumFractionDigits: 1 });
const has = v => v !== undefined && v !== null && v !== '' && !Number.isNaN(Number(v));
// Feil med «show» kan vises til brukeren. «denied» teller som et mislykket innloggingsforsøk.
const fail = (message, denied = false) => Object.assign(new Error(message), { show: true, denied });

async function json(fetchFn, who, url, options = {}) {
  const r = await fetchFn(url, { ...options, signal: AbortSignal.timeout(8000) });
  if (r.status === 429) throw fail(who + ' har fått for mange forespørsler. Prøv igjen senere.');
  if (!r.ok) throw r.status < 500 ? fail(who + ' godtok ikke innloggingen', true) : fail(`${who} svarer ikke akkurat nå (feil ${r.status})`);
  return r.json();
}

const ZAPTEC = 'https://api.zaptec.com';
const MODES = { 1: 'Ledig', 2: 'Venter på bil', 3: 'Lader', 5: 'Ferdig ladet' };
async function zaptecLogin({ username, password }, fetchFn) {
  const { access_token } = await json(fetchFn, 'Zaptec', ZAPTEC + '/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'password', username, password }).toString() });
  return { authorization: 'Bearer ' + access_token };
}
const zaptecState = async (fetchFn, headers, id) => Object.fromEntries((await json(fetchFn, 'Zaptec', `${ZAPTEC}/api/chargers/${encodeURIComponent(id)}/state`, { headers })).map(x => [x.StateId, x.ValueAsString]));
// Godkjenning bruker et endepunkt Zaptec ikke har dokumentert. Det kan slutte å virke uten varsel,
// og tilbys derfor bare admin (ikke vanlige brukere). Mode 2 = bil tilkoblet, venter.
const mayAuthorize = (charger, s, admin) => !!admin && charger.IsAuthorizationRequired === true && Number(s[-2] ?? 1) !== 0 && Number(s[710]) === 2;
const AUTHORIZE = { value: 'authorize', label: 'Godkjenn lading' };

// Pause bare mens den lader, fortsett bare når den er satt på pause (ellers avviser Zaptec kommandoen).
const zaptecAction = s => (Number(s[-2] ?? 1) === 0 ? null : Number(s[710]) === 3 ? { value: 'pause', label: 'Pause lading', command: 506 }
  : Number(s[710]) === 5 && Number(s[718]) === 1 ? { value: 'resume', label: 'Fortsett lading', command: 507 } : null);

async function zaptecControl(fields, fetchFn, opts, id, value) {
  const headers = await zaptecLogin(fields, fetchFn);
  const list = (await json(fetchFn, 'Zaptec', ZAPTEC + '/api/chargers', { headers })).Data || [];
  const charger = list.find(c => c.Id === id);
  if (!charger) throw fail('Fant ikke laderen');
  const state = await zaptecState(fetchFn, headers, id);
  if (value === 'authorize') {
    if (!mayAuthorize(charger, state, opts?.admin)) throw fail('Laderen venter ikke på godkjenning');
    const a = await fetchFn(`${ZAPTEC}/api/chargers/${encodeURIComponent(id)}/authorizecharge`, { method: 'POST', headers, signal: AbortSignal.timeout(8000) });
    if (!a.ok) throw fail(`Zaptec godtok ikke godkjenningen (feil ${a.status})`);
    return;
  }
  const action = zaptecAction(state);
  if (action?.value !== value) throw fail('Laderen har endret status. Se på den og prøv igjen.');
  const r = await fetchFn(`${ZAPTEC}/api/chargers/${encodeURIComponent(id)}/sendCommand/${action.command}`, { method: 'POST', headers, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw fail(r.status === 403 ? 'Kontoen har ikke lov til å styre denne laderen' : `Zaptec godtok ikke kommandoen (feil ${r.status})`);
}

async function zaptec(fields, fetchFn, opts) {
  const headers = await zaptecLogin(fields, fetchFn);
  const list = ((await json(fetchFn, 'Zaptec', ZAPTEC + '/api/chargers', { headers })).Data || []).slice(0, 10);
  return Promise.all(list.map(async c => {
    const s = await zaptecState(fetchFn, headers, c.Id), action = mayAuthorize(c, s, opts?.admin) ? AUTHORIZE : zaptecAction(s);
    const mode = Number(s[710]);
    const text = has(s[-2]) && Number(s[-2]) === 0 ? 'Frakoblet'
      : [MODES[mode] || 'Ukjent status', has(s[513]) && nf(s[513] / 1000) + ' kW', mode === 3 && has(s[553]) && nf(s[553]) + ' kWh'].filter(Boolean).join(' · ');
    return { id: c.Id, name: c.Name || c.DeviceId || 'Lader', text, ...(action && { actions: [{ value: action.value, label: action.label }] }) };
  }));
}

async function tibber({ token }, fetchFn) {
  const query = '{ viewer { homes { id appNickname consumption(resolution: HOURLY, last: 24) { nodes { consumption } } currentSubscription { priceInfo { current { total } } } } } }';
  const r = await json(fetchFn, 'Tibber', 'https://api.tibber.com/v1-beta/gql', { method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify({ query }) });
  if (!r.data?.viewer) throw fail('Tibber godtok ikke tokenet', true);
  return r.data.viewer.homes.slice(0, 10).map((h, i) => {
    const used = (h.consumption?.nodes || []).filter(n => has(n.consumption));
    const price = h.currentSubscription?.priceInfo?.current?.total;
    return { id: h.id, name: h.appNickname || 'Strømmåler ' + (i + 1), text: [
      used.length && nf(used.reduce((a, n) => a + n.consumption, 0)) + ' kWh siste 24 t',
      has(price) && Number(price).toLocaleString('nb-NO', { maximumFractionDigits: 2 }) + ' kr/kWh nå',
    ].filter(Boolean).join(' · ') || 'Ingen målinger' };
  });
}

const GARDENA = 'https://api.smart.gardena.dev/v1';
async function gardena({ clientId, clientSecret }, fetchFn) {
  const { access_token } = await json(fetchFn, 'Gardena', 'https://api.authentication.husqvarnagroup.dev/v1/oauth2/token', { method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret }).toString() });
  const headers = { authorization: 'Bearer ' + access_token, 'x-api-key': clientId, 'authorization-provider': 'husqvarna' };
  const devices = {};
  for (const l of ((await json(fetchFn, 'Gardena', GARDENA + '/locations', { headers })).data || []).slice(0, 3)) {
    for (const x of (await json(fetchFn, 'Gardena', `${GARDENA}/locations/${encodeURIComponent(l.id)}`, { headers })).included || []) {
      const a = Object.fromEntries(Object.entries(x.attributes || {}).map(([k, v]) => [k, v?.value]));
      const d = (devices[x.id] ||= { id: x.id });
      if (x.type === 'COMMON') Object.assign(d, { name: a.name, link: a.rfLinkState });
      if (x.type === 'SENSOR') Object.assign(d, { kind: 'sensor', hum: a.soilHumidity, temp: a.soilTemperature });
      if (x.type === 'VALVE') Object.assign(d, { kind: 'valve', valve: a.name, activity: a.activity });
    }
  }
  return Object.values(devices).filter(d => d.kind).map(d => {
    const base = devices[d.id.split(':')[0]] || {};
    const text = (d.link || base.link) === 'OFFLINE' ? 'Frakoblet'
      : d.kind === 'sensor' ? [has(d.hum) && 'Jordfukt ' + nf(d.hum) + ' %', has(d.temp) && nf(d.temp) + ' °C'].filter(Boolean).join(' · ')
      : d.activity === 'CLOSED' ? 'Lukket' : d.activity ? 'Vanner' : 'Ukjent status';
    return { id: d.id, name: d.name || d.valve || base.name || 'Enhet', text };
  });
}

// ttl: hvor lenge et svar gjenbrukes. Gardena har en streng kvote per konto.
export const PROVIDERS = {
  zaptec: { fields: ['username', 'password'], ttl: 60000, read: zaptec, control: zaptecControl },
  tibber: { fields: ['token'], ttl: 300000, read: tibber },
  gardena: { fields: ['clientId', 'clientSecret'], ttl: 900000, read: gardena },
  plejd: { fields: ['username', 'password'], ttl: 300000, read: plejd.read, control: plejd.setTemperature },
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
