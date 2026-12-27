// Plejd-termostater (TRM-01) gjennom gatewayen GWY-01. Uoffisielt: Plejd har ikke noe åpent API.
// Protokollen er hentet fra https://github.com/8408323/ha-plejd (MIT, © 2026 Jonathan Haraldsson).
// IKKE testet mot ekte utstyr. Krypteringsnøkkelen i svaret fra Plejd brukes og lagres aldri her.
const PARSE = 'https://cloud.plejd.com/parse/';
const APP_ID = 'zHtVqXt8k4yFyk2QGmgp48D9xZr2G94xWYnF4dak'; // appens faste, offentlige ID
const WS = 'wss://ws-ie.api.plejd.cloud';
const SETPOINT = 0x045c, TEMP = 0x045b, WRITE = 0x00, ACK = 0x01, READ = 0x02, SILENT = 0x10;
const MODES = { 0: 'Av', 2: 'Ferie', 3: 'Boost', 4: 'Frostsikring', 5: 'Nattsenking', 6: 'Dagsenking', 7: 'Normal' };
const nf = v => Number(v).toLocaleString('nb-NO', { maximumFractionDigits: 1 });
const fail = (message, denied = false) => Object.assign(new Error(message), { show: true, denied });
const wait = ms => new Promise(r => setTimeout(r, ms));

async function parse(fetchFn, path, body, token) {
  const r = await fetchFn(PARSE + path, { method: 'POST', signal: AbortSignal.timeout(8000),
    headers: { 'X-Parse-Application-Id': APP_ID, 'content-type': 'application/json', ...(token && { 'X-Parse-Session-Token': token }) }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (data.code === 101) throw fail('Plejd godtok ikke innloggingen', true);
  if (!r.ok) throw fail(`Plejd svarer ikke akkurat nå (feil ${r.status})`);
  return data;
}

// Termostatene og det som trengs for å nå gatewayen. Ingenting annet fra anlegget tas med videre.
export function thermostats(site) {
  const gateway = (site.gateways || []).find(g => g?.deviceId);
  const resourceSet = gateway?.resourceSetId?.objectId || gateway?.resourceSetId || (site.resourceSets?.length === 1 ? site.resourceSets[0].objectId : null);
  const hardware = new Map((site.plejdDevices || []).map(d => [d.deviceId, d]));
  const count = new Map(), list = [];
  for (const d of site.devices || []) {
    const output = count.get(d.deviceId) || 0; count.set(d.deviceId, output + 1);
    if (String(d.outputType).toUpperCase() !== 'THERMOSTAT' && Number(hardware.get(d.deviceId)?.hardwareId) !== 100) continue;
    const address = Number(site.outputAddress?.[d.deviceId]?.[output] ?? site.deviceAddress?.[d.deviceId]);
    if (!(address >= 1 && address <= 255)) continue;
    const settings = d.outputSettings?.climateSettings || {}, limits = settings.temperatureLimits || {};
    list.push({ deviceId: d.deviceId, output, address, name: d.title || 'Termostat', pwm: settings.regulationMode === 'PWM',
      min: Math.max(5, Number(limits.minUserInputTemperature) || 5), max: Math.min(30, Number(limits.maxUserInputTemperature) || 30) });
  }
  return { resourceSet: typeof resourceSet === 'string' ? resourceSet : null, list };
}

async function account({ username, password }, fetchFn) {
  const { sessionToken } = await parse(fetchFn, 'login', { username: username.trim().toLowerCase(), password });
  if (!sessionToken) throw fail('Plejd svarer ikke akkurat nå');
  const sites = [];
  for (const item of ((await parse(fetchFn, 'functions/getSiteList', {}, sessionToken)).result || []).slice(0, 3)) {
    const meta = item.site || item;
    const result = (await parse(fetchFn, 'functions/getSiteById', { siteId: meta.siteId }, sessionToken)).result;
    const site = Array.isArray(result) ? result[0] : result;
    if (site) sites.push({ id: meta.siteId, title: meta.title || 'Anlegg', ...thermostats(site) });
  }
  return { token: sessionToken, sites };
}

// Kommando til nettet: [adresse, 01, type, kommando] + data, pakket slik gatewayen vil ha den.
export function publish(address, command, type, data) {
  const packet = new Uint8Array(23);
  packet.set([type, command & 0xff, command >> 8, data.length, ...data]);
  const inner = { raw: btoa(String.fromCharCode(...packet)), index: address };
  return { op: 'publish', ack: true, data: btoa(JSON.stringify(inner)), topic: ['mesh.in'] };
}

// Åpner en forbindelse til gatewayen og samler status og temperaturer i «seen».
async function open(connect, token, site) {
  const seen = { state: null, temps: new Map() };
  const ws = connect(WS, { 'Client-Type': 'app', Authorization: 'Bearer ' + token, 'Site-ID': site.id, 'Resource-Set-ID': site.resourceSet, 'Client-ID': crypto.randomUUID() });
  ws.on('message', raw => {
    try {
      const frame = JSON.parse(String(raw)), inner = JSON.parse(atob(frame.data));
      if (inner.controlType === 'MeshStateReply') seen.state = inner;
      else if (typeof inner.raw === 'string') {
        const p = Uint8Array.from(atob(inner.raw), c => c.charCodeAt(0));
        // Bare svar (ACK) teller; vår egen forespørsel kommer også tilbake, uten det merket.
        if (((p[2] << 8) | p[1]) !== TEMP || !(p[0] & ACK) || p[3] < 3) return;
        const value = p[5] | (p[6] << 8);
        if (!(value & 0x8000)) seen.temps.set(`${Number(inner.index)}/${p[4]}`, value / 10);
      }
    } catch {}
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(fail('Fikk ikke kontakt med Plejd-gatewayen')), 8000);
    ws.on('open', () => { clearTimeout(timer); resolve(); });
    ws.on('error', () => { clearTimeout(timer); reject(fail('Fikk ikke kontakt med Plejd-gatewayen')); });
  });
  const send = m => ws.send(JSON.stringify(m));
  send({ op: 'subscribe', topic: ['control.out'] }); send({ op: 'subscribe', topic: ['mesh.out'] });
  const askState = () => send({ op: 'publish', data: btoa(JSON.stringify({ controlType: 'MeshStateRequest' })), topic: ['control.in'] });
  return { seen, send, askState, close: () => ws.close() };
}

// «på,nivå» → modus, settemperatur og temperaturen termostaten regulerer etter (hele grader).
export function decodeState(value) {
  const [on, level] = String(value ?? '').split(',').map(Number);
  if (!Number.isInteger(level)) return null;
  const word = ((on ? 1 : 0) << 16) | ((level & 0xff) << 8) | (level >> 8);
  return { mode: word & 0x2000 ? null : (word >> 14) & 7, target: ((word >> 6) & 0x7f) - 10, current: (word & 0x3f) - 10 };
}

export async function read(fields, fetchFn, { connect, gap = 1000 } = {}) {
  if (!connect) throw fail('Plejd er ikke satt opp på serveren');
  const { token, sites } = await account(fields, fetchFn);
  const found = sites.filter(s => s.list.length);
  if (found.length && !found.some(s => s.resourceSet)) throw fail('Fant ingen Plejd-gateway (GWY-01) på anlegget');
  const out = [];
  for (const site of found.filter(s => s.resourceSet)) {
    const link = await open(connect, token, site);
    try {
      link.askState();
      // Gatewayen mister svar når spørsmålene kommer tett, så ett om gangen, og ett nytt forsøk.
      let pending = site.list.slice(0, 8).flatMap(t => [0, 1].map(sensor => ({ address: t.address, sensor })));
      for (let attempt = 0; attempt < 2 && pending.length; attempt++) {
        for (const p of pending) { link.send(publish(p.address, TEMP, READ, [p.sensor])); await wait(gap); }
        await wait(gap * 2);
        pending = pending.filter(p => !link.seen.temps.has(`${p.address}/${p.sensor}`));
      }
      for (const t of site.list) {
        const state = decodeState(link.seen.state?.[t.address]);
        const floor = link.seen.temps.get(`${t.address}/0`), room = link.seen.temps.get(`${t.address}/1`);
        const id = `${site.id}/${t.deviceId}/${t.output}`;
        out.push({ id, ...((floor ?? room) !== undefined && { log: { floor: floor ?? null, room: room ?? null, setpoint: state && !t.pwm ? state.target : null } }), name: found.length > 1 ? `${site.title}: ${t.name}` : t.name,
          text: [floor !== undefined && `Gulv ${nf(floor)} °C`, room !== undefined && `Rom ${nf(room)} °C`,
            state && !t.pwm && `Satt til ${state.target} °C`, state && MODES[state.mode], t.pwm && 'Regulerer i prosent'].filter(Boolean).join(' · ') || 'Fikk ikke svar fra termostaten',
          ...(state && !t.pwm && state.mode !== 0 && { set: { value: state.target, min: t.min, max: t.max } }) });
      }
    } finally { link.close(); }
  }
  return out;
}

export async function setTemperature(fields, fetchFn, { connect, gap = 1000 } = {}, id, value) {
  if (!connect) throw fail('Plejd er ikke satt opp på serveren');
  const { token, sites } = await account(fields, fetchFn);
  const [siteId, deviceId, output] = String(id).split('/');
  const site = sites.find(s => s.id === siteId), t = site?.list.find(x => x.deviceId === deviceId && x.output === Number(output));
  if (!t || !site.resourceSet) throw fail('Fant ikke termostaten');
  if (t.pwm) throw fail('Denne termostaten regulerer i prosent og kan ikke stilles her');
  if (!(typeof value === 'number' && value >= t.min && value <= t.max)) throw fail(`Temperaturen må være mellom ${t.min} og ${t.max}`);
  const link = await open(connect, token, site);
  try {
    const raw = Math.round(value * 10);
    link.send(publish(t.address, SETPOINT, SILENT, [raw & 0xff, raw >> 8]));
    await wait(gap * 1.5);
    link.seen.state = null; link.askState(); await wait(gap * 1.5);
    const state = decodeState(link.seen.state?.[t.address]);
    if (!state || Math.abs(state.target - value) > 0.9) throw fail('Termostaten bekreftet ikke endringen. Sjekk i Plejd-appen.');
  } finally { link.close(); }
}
