// Cube-API. Huben kobler seg ut hit (ingen åpne porter hjemme). Appen bruker /api/*, huben bruker /hub/*.
// createApp får database, innlogging og klokke utenfra, så alt kan testes uten Neon.
import { checkHubs } from './varsel.js';
import { PROVIDERS } from './integrations.js';
import { checkValue, mqttCommand } from '../hub/controls.js';
import { learnRate, leadMinutes, minutesOfDay, validPlan, nextPhase } from './plan.js';
export const MIN_SP = 5, MAX_SP = 30;
// Hvilket nett forespørselen kommer fra. For IPv6 sammenlignes bare nettdelen (/64).
function netOf(req) {
  const ip = (req.headers.get('cf-connecting-ip') || (req.headers.get('x-forwarded-for') || '').split(',')[0]).trim().toLowerCase();
  if (!ip.includes(':')) return ip || null;
  const [head, tail] = ip.split('::'), h = head ? head.split(':') : [], t = tail ? tail.split(':') : [];
  const all = tail === undefined ? h : [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t];
  return all.slice(0, 4).map(x => parseInt(x, 16).toString(16)).join(':');
}
const RELEASE_URL = 'https://github.com/hans593/cube/releases/latest/download/manifest.json';
const CLIMATE = ['termostat', 'viftekonvektor'];
const KINDS = ['termostat', 'viftekonvektor', 'repeater', 'styringsenhet', 'annet'];

export function createApp({ sql, verify, idleSeconds = 60, origins = [], outdoor = fetchOutdoor, now = () => new Date(), review = null, fetchFn = fetch, vault = null, connect = null, background = work => work, mail = null, emailOf = async () => null }) {
  const one = async (q, p) => (await sql(q, p))[0];
  const audit = (actor, action, hub, detail = {}) => sql('insert into audit(actor,action,hub_id,detail) values($1,$2,$3,$4)', [actor, action, hub, JSON.stringify(detail)]);
  const at = (ms = 0) => new Date(now().getTime() + ms).toISOString();

  class Err extends Error { constructor(status, msg) { super(msg); this.status = status; } }
  const need = (c, status, msg) => { if (!c) throw new Err(status, msg); };
  const text = (v, max = 60) => { need(typeof v === 'string' && v.trim() && v.trim().length <= max, 400, 'Mangler eller for langt navn'); return v.trim(); };

  // Eier har alltid tilgang. Admin bare når hjemmet tillater det.
  async function home(user, id) {
    const h = await one('select * from homes where id=$1', [Number(id) || 0]);
    need(h && (h.owner === user.id || (user.admin && h.admin_access)), 404, 'Fant ikke hjemmet');
    return h;
  }
  async function hubFor(user, hubId) {
    const hub = await one('select * from hubs where id=$1', [hubId]);
    need(hub && hub.home_id, 404, 'Fant ikke huben');
    const h = await home(user, hub.home_id);
    if (h.owner !== user.id) await audit(user.id, 'admin-tilgang', hubId);
    return { hub, home: h };
  }
  const queue = (user, hubId, ieee, type, payload = {}) =>
    one('insert into commands(hub_id,ieee,type,payload,actor) values($1,$2,$3,$4,$5) returning id', [hubId, ieee, type, JSON.stringify(payload), user.id]);
  const online = h => !!h.last_seen && now() - new Date(h.last_seen) < Math.max(idleSeconds * 3, 90) * 1000;
  const view = d => ({ ieee: d.ieee, hubId: d.hub_id, protocol: d.protocol, vendor: d.vendor, model: d.model, kind: d.kind || d.auto_kind, autoKind: d.auto_kind, name: d.name || d.model || d.ieee, roomId: d.room_id, state: d.state, controls: d.controls || [], plan: d.plan || { on: false } });

  const progress = c => {
    if (!c) return null;
    if (c.status === 'confirmed') return c.age < 60 ? { state: 'bekreftet', value: c.payload.value } : null;
    const failed = c.status === 'failed' || c.status === 'expired' || c.age > 150;
    return { state: failed ? 'ubekreftet' : 'venter', value: c.payload.value };
  };

  async function homesOf(user, all) {
    const homes = await sql(all ? 'select * from homes where admin_access or owner=$1 order by id' : 'select * from homes where owner=$1 order by id', [user.id]);
    for (const h of homes) {
      h.rooms = await sql('select id,name from rooms where home_id=$1 order by id', [h.id]);
      await sql('update hubs set watched_until=$2 where home_id=$1', [h.id, at(120000)]);
      const hubs = await sql('select * from hubs where home_id=$1 order by created', [h.id]);
      h.devices = [];
      for (const b of hubs) {
        // Siste temperaturendring per enhet: venter den, er den bekreftet av termostaten, eller kom den aldri fram?
        const last = await sql(`select distinct on (ieee) ieee, status, payload, extract(epoch from now() - created)::int age from commands
          where hub_id=$1 and type='setpoint' and created > now() - interval '10 minutes' order by ieee, id desc`, [b.id]);
        h.devices.push(...(await sql('select * from devices where hub_id=$1 order by ieee', [b.id])).map(d => ({ ...view(d), command: progress(last.find(c => c.ieee === d.ieee)) })));
      }
      h.hubs = hubs.map(b => ({ id: b.id, online: online(b), version: b.version, lastSeen: b.last_seen, features: b.features || [] }));
      h.mine = h.owner === user.id; delete h.owner;
    }
    return homes;
  }

  // Integrasjoner hører til hjemmet, og bare eieren ser dem (heller ikke admin).
  const failed = new Map(); // bruker -> tidspunkt for feilede innlogginger, så serveren ikke kan brukes til å gjette passord
  const cache = new Map();
  async function integrations(user, method, homeId, provider, body, extra) {
    const h = await home(user, homeId);
    need(h.owner === user.id, 403, 'Bare eieren kan bruke integrasjoner');
    need(vault, 503, 'Integrasjoner er ikke satt opp på serveren');
    if (method === 'GET' && extra === 'history') {
      const rows = await sql('select device,at,floor,room,setpoint from integration_readings where home_id=$1 and provider=$2 and at>$3 order by at', [h.id, String(provider), at(-48 * 3600000)]);
      return { rows };
    }
    if (method === 'GET') {
      // «Oppdater nå»: hent på nytt selv om svaret ikke er utløpt, men ikke oftere enn hvert 30. sekund.
      const fresh = provider === 'fresh';
      const items = [];
      for (const row of await sql('select provider, secret from integrations where home_id=$1 order by provider', [h.id])) {
        const p = PROVIDERS[row.provider]; if (!p) continue;
        let hit = cache.get(row.secret);
        if (!hit || now() - hit.at > (fresh ? Math.min(p.ttl, 30000) : p.ttl)) {
          try { hit = { at: now(), devices: await p.read(await vault.open(`${h.id}/${row.provider}`, row.secret), fetchFn, { connect }) }; }
          catch (e) { hit = { at: now(), devices: [], error: e.show ? e.message : 'Fikk ikke hentet data' }; }
          cache.set(row.secret, hit);
        }
        const placed = new Map((await sql('select device, room_id, name from integration_places where home_id=$1 and provider=$2', [h.id, row.provider])).map(x => [x.device, x]));
        items.push({ provider: row.provider, devices: hit.devices.map(x => ({ ...x, name: placed.get(x.id)?.name || x.name, roomId: placed.get(x.id)?.room_id ?? null })), error: hit.error || null });
      }
      return { items };
    }
    if (method === 'DELETE') {
      await sql('delete from integrations where home_id=$1 and provider=$2', [h.id, String(provider)]);
      await sql('delete from integration_readings where home_id=$1 and provider=$2', [h.id, String(provider)]);
      await sql('delete from integration_places where home_id=$1 and provider=$2', [h.id, String(provider)]);
      await audit(user.id, 'integrasjon-fjernet', null, { home: h.id, provider }); return { ok: true };
    }
    need(method === 'POST', 404, 'Finnes ikke');
    if (provider && (body.roomId !== undefined || body.name !== undefined)) { // rom og eget navn, lagres bare hos oss
      const device = String(body.device || '').slice(0, 200);
      need(device && await one('select 1 as x from integrations where home_id=$1 and provider=$2', [h.id, provider]), 404, 'Fant ikke enheten');
      const key = [h.id, provider, device];
      if (body.roomId !== undefined) {
        need(body.roomId === null || (Number.isInteger(body.roomId) && await one('select 1 as x from rooms where id=$1 and home_id=$2', [body.roomId, h.id])), 404, 'Fant ikke rommet');
        await sql('insert into integration_places(home_id,provider,device,room_id) values($1,$2,$3,$4) on conflict(home_id,provider,device) do update set room_id=$4', [...key, body.roomId]);
      }
      if (body.name !== undefined) { // tomt navn går tilbake til leverandørens
        const name = String(body.name).trim().slice(0, 60) || null;
        await sql('insert into integration_places(home_id,provider,device,name) values($1,$2,$3,$4) on conflict(home_id,provider,device) do update set name=$4', [...key, name]);
      }
      return { ok: true };
    }
    if (provider) { // styring av en enhet hos en tilkoblet leverandør
      const p = Object.hasOwn(PROVIDERS, provider) && PROVIDERS[provider];
      const row = p?.control && await one('select secret from integrations where home_id=$1 and provider=$2', [h.id, provider]);
      need(row, 404, 'Kan ikke styres');
      try { await p.control(await vault.open(`${h.id}/${provider}`, row.secret), fetchFn, { connect }, String(body.device || ''), body.value); }
      catch (e) { need(false, 400, e.show ? e.message : 'Fikk ikke kontakt med leverandøren'); }
      finally { cache.delete(row.secret); }
      await audit(user.id, 'integrasjon-styrt', null, { home: h.id, provider, value: body.value });
      return { ok: true };
    }
    const id = String(body.provider || '');
    need(Object.hasOwn(PROVIDERS, id), 400, 'Ukjent integrasjon');
    const fields = {};
    for (const key of PROVIDERS[id].fields) {
      const v = body.fields?.[key];
      need(typeof v === 'string' && v.trim() && v.length <= 500, 400, 'Alle feltene må fylles ut');
      fields[key] = key === 'password' ? v : v.trim();
    }
    const recent = (failed.get(user.id) || []).filter(t => now() - t < 600000);
    need(recent.length < 5, 429, 'For mange forsøk. Vent ti minutter.');
    let devices;
    try { devices = await PROVIDERS[id].read(fields, fetchFn, { connect }); }
    catch (e) { if (e.denied) failed.set(user.id, [...recent, now()]); need(false, 400, e.show ? e.message : 'Fikk ikke kontakt med leverandøren'); }
    const secret = await vault.seal(`${h.id}/${id}`, fields);
    await sql('insert into integrations(home_id,provider,secret) values($1,$2,$3) on conflict(home_id,provider) do update set secret=$3', [h.id, id, secret]);
    await audit(user.id, 'integrasjon-lagt-til', null, { home: h.id, provider: id });
    return { ok: true, devices: devices.length };
  }

  // Temperaturer fra integrasjoner lagres hvert kvarter, også når ingen har appen åpen.
  async function logIntegrations() {
    if (!vault) return 0;
    let saved = 0;
    const rows = await sql("select i.home_id, i.provider, i.secret, h.outdoor from integrations i join homes h on h.id=i.home_id where i.provider='plejd' and not exists (select 1 from integration_readings r where r.home_id=i.home_id and r.provider=i.provider and r.at>$1)", [at(-870000)]);
    for (const row of rows) {
      try {
        const devices = await PROVIDERS[row.provider].read(await vault.open(`${row.home_id}/${row.provider}`, row.secret), fetchFn, { connect });
        cache.set(row.secret, { at: now(), devices });
        for (const d of devices.filter(x => x.log)) {
          await sql('insert into integration_readings(home_id,provider,device,at,floor,room,setpoint,outdoor) values($1,$2,$3,$4,$5,$6,$7,$8)', [row.home_id, row.provider, d.id, at(), d.log.floor, d.log.room, d.log.setpoint, row.outdoor]);
          saved++;
        }
      } catch (e) { console.log('Logg ' + row.provider + ' ' + row.home_id + ': ' + e.message); }
    }
    return saved;
  }

  async function api(user, method, path, body) {
    const p = path.split('/').filter(Boolean).map(decodeURIComponent); // ['api', ...]
    const [, a, b, c, d] = p;
    if (a === 'integrations') return integrations(user, method, b, c, body, d);
    if (a === 'me') return { id: user.id, email: user.email, admin: user.admin };
    if (a === 'homes' && method === 'GET') return { homes: await homesOf(user, false) };
    if (a === 'homes' && method === 'POST' && !b) {
      const coord = (v, m) => (typeof v === 'number' && Math.abs(v) <= m ? Math.round(v * 100) / 100 : null);
      return one('insert into homes(owner,name,lat,lon) values($1,$2,$3,$4) returning id', [user.id, text(body.name), coord(body.lat, 90), coord(body.lon, 180)]);
    }
    if (a === 'homes' && method === 'PATCH') {
      const h = await home(user, b);
      need(h.owner === user.id, 403, 'Bare eieren kan endre hjemmet');
      if (body.adminAccess !== undefined) await sql('update homes set admin_access=$2 where id=$1', [h.id, !!body.adminAccess]);
      // Tegningen øverst på Hjem-siden.
      if (body.scene !== undefined) await sql('update homes set scene=$2 where id=$1', [h.id, ['fjell', 'by', 'vann'].includes(body.scene) ? body.scene : null]);
      if (body.lat !== undefined) {
        need(Math.abs(body.lat) <= 90 && Math.abs(body.lon) <= 180, 400, 'Ugyldig posisjon');
        // Avrundet til ca. 1 km: nok til utetemperatur.
        await sql('update homes set lat=$2, lon=$3, outdoor=null, outdoor_at=null where id=$1', [h.id, Math.round(body.lat * 100) / 100, Math.round(body.lon * 100) / 100]);
      }
      return { ok: true };
    }
    if (a === 'homes' && method === 'DELETE') {
      const h = await home(user, b);
      need(h.owner === user.id, 403, 'Bare eieren kan slette hjemmet');
      need(!(await one('select 1 as x from hubs where home_id=$1', [h.id])), 409, 'Fjern huben fra hjemmet først');
      await sql('delete from homes where id=$1', [h.id]);
      await audit(user.id, 'hjem-slettet', null, { home: h.id }); return { ok: true };
    }
    if (a === 'rooms' && method === 'POST') { const h = await home(user, body.homeId); return one('insert into rooms(home_id,name) values($1,$2) returning id', [h.id, text(body.name)]); }
    if (a === 'rooms' && method === 'DELETE') {
      const r = await one('select * from rooms where id=$1', [Number(b) || 0]); need(r, 404, 'Fant ikke rommet');
      await home(user, r.home_id); await sql('delete from rooms where id=$1', [r.id]); return { ok: true };
    }
    // Huber på samme nett som deg der knappen nettopp er trykket.
    if (a === 'nearby' && method === 'GET') return { hubs: user.net ? (await sql('select id from hubs where home_id is null and reset=false and claim_until>$1 and claim_ip=$2 order by id', [at(), user.net])).map(h => h.id) : [] };
    if (a === 'claim' && method === 'POST') {
      const h = await home(user, body.homeId);
      const id = String(body.hubId || '').trim().toUpperCase();
      // Atomisk: virker bare når knappen på huben nylig er trykket og ingen eier den.
      const hit = await one('update hubs set home_id=$1, claim_until=null, claim_ip=null where id=$2 and home_id is null and reset=false and claim_until>$3 returning id', [h.id, id, at()]);
      need(hit, 409, 'Fikk ikke lagt til. Sjekk ID, trykk på knappen på huben og prøv igjen innen 10 minutter.');
      await audit(user.id, 'hub-lagt-til', id); return { ok: true };
    }
    if (a === 'hubs' && method === 'DELETE') {
      const { hub } = await hubFor(user, b);
      await sql('update hubs set home_id=null, claim_until=null, console=null, console_until=null, offline_alerted=null where id=$1', [hub.id]);
      // Huben tømmer seg selv før den kan legges til på nytt (hubversjon 0.6.0 og nyere).
      if ((hub.features || []).includes('reset')) await sql('update hubs set reset=true where id=$1', [hub.id]);
      await sql('delete from devices where hub_id=$1', [hub.id]);
      await sql("update commands set payload='{}' where hub_id=$1", [hub.id]);
      await sql("update commands set status='expired' where hub_id=$1 and status in ('queued','sent')", [hub.id]);
      await sql('delete from readings where hub_id=$1', [hub.id]);
      await audit(user.id, 'hub-fjernet', hub.id); return { ok: true };
    }
    if (a === 'hubs' && c === 'permit-join' && method === 'POST') {
      const { hub } = await hubFor(user, b); await queue(user, hub.id, null, 'permit_join', { seconds: 254 });
      await audit(user.id, 'paring-startet', hub.id); return { ok: true };
    }
    // Samme innsyn som i Zigbee2MQTT: meldingene hentes bare mens noen ser på.
    if (a === 'hubs' && (c === 'console' || c === 'mqtt')) {
      need(user.admin, 403, 'Bare for admin');
      const { hub } = await hubFor(user, b);
      need((hub.features || []).includes('mqtt'), 409, 'Huben må oppdateres først');
      if (method === 'GET') { await sql('update hubs set console_until=$2, watched_until=$2 where id=$1', [hub.id, at(60000)]); return { console: hub.console || null }; }
      const m = mqttCommand(body.topic, body.payload);
      need(m, 400, 'Emnet er ikke tillatt herfra');
      await queue(user, hub.id, null, 'mqtt', m); await audit(user.id, 'mqtt', hub.id, m); return { ok: true };
    }
    if (a === 'hubs' && c === 'zwave' && method === 'POST') {
      const { hub } = await hubFor(user, b);
      need((hub.features || []).includes('zwave'), 409, 'Z-Wave er ikke slått på i huben');
      await queue(user, hub.id, null, body.exclude ? 'zwave_exclude' : 'zwave_include');
      await audit(user.id, body.exclude ? 'zwave-fjerning' : 'zwave-sok', hub.id); return { ok: true };
    }
    if (a === 'hubs' && c === 'tuya' && method === 'POST') {
      const { hub } = await hubFor(user, b);
      need((hub.features || []).includes('tuya'), 409, 'Huben må oppdateres først');
      const id = String(body.deviceId || '').trim(), key = String(body.localKey || '').trim(), ip = String(body.ip || '').trim();
      need(/^[A-Za-z0-9]{10,32}$/.test(id) && key.length === 16, 400, 'Sjekk enhets-ID og lokal nøkkel (16 tegn)');
      need(!ip || /^(\d{1,3}\.){3}\d{1,3}$/.test(ip), 400, 'Ugyldig IP-adresse');
      // Nøkkelen slettes fra serveren så snart huben har hentet den, og vises aldri igjen.
      await queue(user, hub.id, null, 'tuya_add', { id, key, ip, scale: Number(body.scale) || 1 });
      await audit(user.id, 'tuya-lagt-til', hub.id); return { ok: true };
    }
    if (a === 'devices') {
      const { hub, home: h } = await hubFor(user, b);
      const dev = await one('select * from devices where hub_id=$1 and ieee=$2', [hub.id, c]); need(dev, 404, 'Fant ikke enheten');
      if (method === 'PATCH') {
        if (body.name !== undefined) await sql('update devices set name=$3 where hub_id=$1 and ieee=$2', [hub.id, c, text(body.name)]);
        if (body.kind !== undefined) { need(KINDS.includes(body.kind), 400, 'Ukjent type'); await sql('update devices set kind=$3 where hub_id=$1 and ieee=$2', [hub.id, c, body.kind]); }
        if (body.roomId !== undefined) {
          if (body.roomId !== null) need(await one('select 1 from rooms where id=$1 and home_id=$2', [Number(body.roomId) || 0, h.id]), 400, 'Rommet hører ikke til hjemmet');
          await sql('update devices set room_id=$3 where hub_id=$1 and ieee=$2', [hub.id, c, body.roomId]);
        }
        return { ok: true };
      }
      if (d === 'set' && method === 'POST') {
        const ctl = (dev.controls || []).find(x => x.p === body.property), v = checkValue(ctl, body.value);
        need(v !== undefined, 400, 'Ugyldig verdi');
        await queue(user, hub.id, c, 'set', { property: ctl.p, value: v }); await audit(user.id, 'innstilling', hub.id, { ieee: c, property: ctl.p, value: v });
        return { ok: true };
      }
      if (d === 'plan' && method === 'POST') {
        const plan = validPlan(body);
        need(plan, 400, 'Sjekk klokkeslett (07:00) og temperaturer');
        need(CLIMATE.includes(dev.kind || dev.auto_kind), 400, 'Enheten har ikke temperaturstyring');
        await sql('update devices set plan=$3, plan_state=null where hub_id=$1 and ieee=$2', [hub.id, c, JSON.stringify({ ...plan, saved: now().getTime() })]);
        await audit(user.id, 'tidsplan', hub.id, { ieee: c }); return { ok: true };
      }
      if (method === 'DELETE') { await queue(user, hub.id, c, 'remove'); await audit(user.id, 'enhet-fjernet', hub.id, { ieee: c }); return { ok: true }; }
      if (d === 'setpoint' && method === 'POST') {
        const v = Math.round(Number(body.value) * 2) / 2;
        need(v >= MIN_SP && v <= MAX_SP, 400, `Temperaturen må være ${MIN_SP}–${MAX_SP} °C`);
        need(CLIMATE.includes(dev.kind || dev.auto_kind), 400, 'Enheten har ikke temperaturstyring');
        await sql("update commands set status='expired' where hub_id=$1 and ieee=$2 and type='setpoint' and status='queued'", [hub.id, c]);
        await queue(user, hub.id, c, 'setpoint', { value: v }); await audit(user.id, 'settpunkt', hub.id, { ieee: c, value: v });
        return { ok: true };
      }
    }
    if (a === 'suggestions') {
      if (method === 'GET') return { suggestions: await sql("select s.* from suggestions s join hubs b on b.id=s.hub_id join homes h on h.id=b.home_id where h.owner=$1 and s.status='venter' order by s.id", [user.id]) };
      const s = await one("select * from suggestions where id=$1 and status='venter'", [Number(b) || 0]); need(s, 404, 'Fant ikke forslaget');
      await hubFor(user, s.hub_id);
      const approve = body.approve === true;
      if (approve) { need(s.value >= MIN_SP && s.value <= MAX_SP, 400, 'Utenfor grensene'); await queue(user, s.hub_id, s.ieee, 'setpoint', { value: s.value }); }
      await sql('update suggestions set status=$2, decided_by=$3 where id=$1', [s.id, approve ? 'godkjent' : 'avvist', user.id]);
      return { ok: true };
    }
    if (a === 'admin') {
      need(user.admin, 403, 'Bare for admin');
      if (b === 'overview') {
        const hubs = await sql('select h.id,h.version,h.target_version,h.last_seen,h.home_id,m.name home, m.admin_access, (select count(*)::int from devices d where d.hub_id=h.id) devices from hubs h left join homes m on m.id=h.home_id order by h.created');
        const ids = (await homesOf(user, true)).map(h => h.id);
        const last = await one("select at, detail from audit where action='gjennomgang' order by id desc limit 1");
        const waiting = await sql("select s.id,s.value,s.reason,s.source,d.name,d.model,m.name home,(d.state->>'setpoint')::float setpoint from suggestions s join devices d on d.hub_id=s.hub_id and d.ieee=s.ieee join hubs b on b.id=s.hub_id join homes m on m.id=b.home_id where s.status='venter' and (m.admin_access or m.owner=$1) order by s.id", [user.id]);
        return { review: { api: !!review, homes: ids, last: last ? { at: last.at, count: last.detail?.forslag ?? 0 } : null, waiting }, hubs: hubs.map(h => ({ ...h, home: h.admin_access === false ? '(privat)' : h.home, online: online(h) })), releases: await sql('select version,created from releases order by created desc'), homes: await homesOf(user, true), log: await sql('select * from audit order by id desc limit 50') };
      }
      // Ny nøkkel for registrering av huber. Vises bare denne ene gangen; den gamle slutter å virke.
      if (b === 'enroll-key' && method === 'POST') {
        const key = [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, '0')).join('');
        await sql("insert into settings(key,value) values('enroll',$1) on conflict(key) do update set value=$1", [await sha(key)]);
        await audit(user.id, 'ny-registreringsnokkel', null); return { key };
      }
      if (b === 'releases' && c === 'fetch' && method === 'POST') {
        const r = await fetchFn(RELEASE_URL, { signal: AbortSignal.timeout(10000) });
        need(r.ok, 404, 'Fant ingen ny versjon på GitHub');
        const m = await r.json();
        need(/^\d+\.\d+\.\d+$/.test(m.version || '') && String(m.url).startsWith('https://github.com/hans593/cube/') && /^[0-9a-f]{64}$/.test(m.sha256 || '') && /^[A-Za-z0-9+/=]{80,100}$/.test(m.signature || ''), 502, 'Ugyldig versjonsfil');
        await sql('insert into releases(version,url,sha256,signature) values($1,$2,$3,$4) on conflict(version) do nothing', [m.version, m.url, m.sha256, m.signature]);
        await audit(user.id, 'versjon-hentet', null, { version: m.version }); return { version: m.version };
      }
      // Ukentlig gjennomgang med Claude. Av til ANTHROPIC_API_KEY er satt.
      if (b === 'review' && method === 'POST') {
        need(review, 503, 'Claude er ikke koblet til ennå');
        const h = await home(user, body.homeId);
        const rows = await sql(`select d.hub_id, d.ieee, (d.state->>'setpoint')::float setpoint, avg(r.temp)::float temp, avg(r.outdoor)::float outdoor,
          avg(case when r.heating then 1 else 0 end)::float heating from devices d join hubs b on b.id=d.hub_id join readings r on r.hub_id=d.hub_id and r.ieee=d.ieee
          where b.home_id=$1 and r.at > $2 and d.state->>'setpoint' is not null group by d.hub_id, d.ieee, d.state`, [h.id, at(-7 * 86400000)]);
        const list = rows.map((x, i) => ({ nr: i + 1, setpoint: x.setpoint, temp: x.temp, outdoor: x.outdoor, heating: x.heating }));
        const found = list.length ? await review(list) : [];
        for (const s of found) {
          const x = rows[s.nr - 1];
          await sql("update suggestions set status='avvist' where hub_id=$1 and ieee=$2 and status='venter'", [x.hub_id, x.ieee]);
          await sql("insert into suggestions(hub_id,ieee,value,reason,source) values($1,$2,$3,$4,'claude')", [x.hub_id, x.ieee, s.value, s.reason]);
        }
        await audit(user.id, 'gjennomgang', null, { home: h.id, forslag: found.length }); return { count: found.length };
      }
      if (b === 'releases' && method === 'POST') {
        need(/^\d+\.\d+\.\d+$/.test(body.version || ''), 400, 'Versjon skal være på formen 1.2.3');
        need(/^https:\/\//.test(body.url || '') && /^[0-9a-f]{64}$/.test(body.sha256 || '') && /^[A-Za-z0-9+/=]{80,100}$/.test(body.signature || ''), 400, 'Mangler https-adresse, sha256 eller signatur');
        await sql('insert into releases(version,url,sha256,signature) values($1,$2,$3,$4)', [body.version, body.url, body.sha256, body.signature]);
        await audit(user.id, 'versjon-lagt-inn', null, { version: body.version }); return { ok: true };
      }
      if (b === 'rollout' && method === 'POST') {
        need(await one('select 1 from releases where version=$1', [body.version]), 404, 'Ukjent versjon');
        need(Array.isArray(body.hubIds) && body.hubIds.length, 400, 'Velg minst én hub');
        for (const id of body.hubIds) await sql('update hubs set target_version=$2 where id=$1', [id, body.version]);
        await audit(user.id, 'utrulling', null, { version: body.version, hubs: body.hubIds }); return { ok: true };
      }
    }
    throw new Err(404, 'Finnes ikke');
  }

  async function sha(s) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join(''); }
  const validId = id => /^CUBE-[0-9A-F]{4}-[0-9A-F]{4}$/.test(id);

  async function hubApi(req, path, body) {
    const id = req.headers.get('x-hub-id') || '', secret = (req.headers.get('authorization') || '').replace(/^Bearer\s*/, '');
    need(validId(id) && secret.length >= 32, 401, 'Ugyldig hub');
    const hash = await sha(secret);
    if (path === '/hub/register') {
      const have = await one('select secret_hash from hubs where id=$1', [id]);
      if (have) { need(have.secret_hash === hash, 409, 'ID-en er i bruk'); return { ok: true }; }
      const enroll = await one("select value from settings where key='enroll'");
      need(enroll && enroll.value === await sha(req.headers.get('x-enroll-key') || ''), 401, 'Feil registreringsnøkkel');
      await sql('insert into hubs(id,secret_hash) values($1,$2)', [id, hash]); return { ok: true };
    }
    need(path === '/hub/sync', 404, 'Finnes ikke');
    const hub = await one('select * from hubs where id=$1 and secret_hash=$2', [id, hash]); need(hub, 401, 'Ukjent hub');
    await sql('update hubs set last_seen=$2, version=$3, features=$4 where id=$1', [id, at(), String(body.version || '').slice(0, 20),
      JSON.stringify((Array.isArray(body.features) ? body.features : []).filter(f => f === 'tuya' || f === 'zwave' || f === 'mqtt' || f === 'reset' || f === 'plans'))]);
    if (hub.reset) {
      // Ferdig, eller satt tilbake til en hubversjon som ikke kan tømme seg.
      if (body.resetDone === true || !(body.features || []).includes('reset')) await sql('update hubs set reset=false where id=$1', [id]);
      else {
        const next = hub.target_version && hub.target_version !== body.version ? await one('select version,url,sha256,signature from releases where version=$1', [hub.target_version]) : null;
        return { claimed: false, reset: true, commands: [], update: next, console: false, nextSeconds: 10 };
      }
    }
    if (body.button === true && !hub.home_id) await sql('update hubs set claim_until=$2, claim_ip=$3 where id=$1', [id, at(600000), netOf(req)]);
    for (const r of (body.results || []).slice(0, 50)) await sql("update commands set status=$3, error=$4 where id=$1 and hub_id=$2 and status<>'confirmed'", [Number(r.id) || 0, id, r.ok ? 'done' : 'failed', r.error ? String(r.error).slice(0, 200) : null]);

    // Uten eier lagres ingen måledata (personvern).
    let outside = null;
    if (hub.home_id) {
      const h = await one('select * from homes where id=$1', [hub.home_id]);
      outside = h.outdoor;
      if (h.lat != null && h.lon != null && (!h.outdoor_at || now() - new Date(h.outdoor_at) > 3600000)) {
        outside = await outdoor(h.lat, h.lon).catch(() => null) ?? h.outdoor;
        await sql('update homes set outdoor=$2, outdoor_at=$3 where id=$1', [h.id, outside, at()]);
      }
      if (Array.isArray(body.devices)) {
        const seen = [];
        for (const d of body.devices.slice(0, 200)) {
          if (typeof d.ieee !== 'string' || !d.ieee) continue;
          seen.push(d.ieee);
          const state = d.state && typeof d.state === 'object' ? d.state : {};
          if (/SAS936/i.test(d.model || '')) saswellHeating(state);
          await sql(`insert into devices(hub_id,ieee,protocol,vendor,model,auto_kind,state,updated,controls) values($1,$2,$3,$4,$5,$6,$7,$8,$9)
            on conflict(hub_id,ieee) do update set vendor=$4, model=$5, auto_kind=$6, state=$7, updated=$8, controls=$9`,
            [id, d.ieee, ['zwave', 'tuya'].includes(d.protocol) ? d.protocol : 'zigbee', d.vendor || null, d.model || null, KINDS.includes(d.kind) ? d.kind : 'annet', JSON.stringify(state), at(), JSON.stringify(Array.isArray(d.controls) ? d.controls.slice(0, 80) : [])]);
          // Termostaten melder selv ønsket temperatur: da vet vi at endringen kom fram.
          if (typeof state.setpoint === 'number') await sql(`update commands set status='confirmed' where hub_id=$1 and ieee=$2 and type='setpoint'
            and status in ('sent','done') and (payload->>'value')::real = $3::real`, [id, d.ieee, state.setpoint]);
          // En måling fra en enhet som har vært stille i over en time lagres ikke som ny.
          if (typeof state.temp === 'number' && !(state.age > 3600)) {
            const recent = await one('select 1 from readings where hub_id=$1 and ieee=$2 and at>$3', [id, d.ieee, at(-290000)]);
            if (!recent) await sql('insert into readings(hub_id,ieee,at,temp,setpoint,heating,outdoor) values($1,$2,$3,$4,$5,$6,$7)', [id, d.ieee, at(), state.temp, state.setpoint ?? null, state.heating ?? (state.values?.system_mode === 'off' ? false : null), outside]);
          }
        }
        if (body.complete === true) for (const old of await sql('select ieee from devices where hub_id=$1', [id]))
          if (!seen.includes(old.ieee)) await sql('delete from devices where hub_id=$1 and ieee=$2', [id, old.ieee]);
      }
    }
    const console_ = !!hub.home_id && !!hub.console_until && new Date(hub.console_until) > now();
    if (console_ && body.console) await sql('update hubs set console=$2 where id=$1', [id, JSON.stringify(body.console).slice(0, 100000).length < 100000 ? JSON.stringify(body.console) : null]);
    if (!console_ && hub.console) await sql('update hubs set console=null where id=$1', [id]);
    // Nye huber kjører tidsplanene selv; eldre får dem fortsatt utført herfra.
    let plans = [];
    const local = Array.isArray(body.features) && body.features.includes('plans');
    if (hub.home_id && local) plans = await plansFor(id);
    else if (hub.home_id) await runPlans(id, outside);
    // Gamle kommandoer utføres ikke: en hub som har vært borte skal ikke plutselig endre temperaturen.
    await sql("update commands set status='expired', payload='{}' where hub_id=$1 and status='queued' and created < now() - interval '10 minutes'", [id]);
    const commands = hub.home_id ? await sql("update commands set status='sent' where hub_id=$1 and status='queued' returning id,ieee,type,payload", [id]) : [];
    commands.sort((a, b) => a.id - b.id);
    for (const c of commands) if (c.type === 'tuya_add') await sql("update commands set payload='{}' where id=$1", [c.id]);
    const update = hub.target_version && hub.target_version !== body.version ? await one('select version,url,sha256,signature from releases where version=$1', [hub.target_version]) : null;
    const watched = hub.watched_until && new Date(hub.watched_until) > now();
    return { claimed: !!hub.home_id, ...(local ? { plans, outdoor: outside } : {}), commands, update, console: console_, nextSeconds: watched || !hub.home_id ? 5 : idleSeconds };
  }

  const planned = async hubId => (await sql("select * from devices where hub_id=$1 and plan->>'on'='true'", [hubId])).filter(d => CLIMATE.includes(d.kind || d.auto_kind));
  const rateFor = async (hubId, ieee) => learnRate(await sql('select at,temp,setpoint,heating from readings where hub_id=$1 and ieee=$2 and at>$3 order by at', [hubId, ieee, at(-14 * 86400000)]));

  async function plansFor(hubId) {
    const out = [];
    for (const d of await planned(hubId)) out.push({ ieee: d.ieee, plan: d.plan, rate: await rateFor(hubId, d.ieee), state: d.plan_state });
    return out;
  }

  // For eldre huber: tidsplanene sjekkes hver gang huben melder seg. Kommando sendes bare når perioden skifter,
  // så en manuell endring varer til neste skifte.
  async function runPlans(hubId, outside) {
    for (const d of await planned(hubId)) {
      const lead = leadMinutes({ temp: d.state?.temp, comfort: d.plan.comfort, rate: await rateFor(hubId, d.ieee), outdoor: outside });
      const next = nextPhase(d.plan, minutesOfDay(now()), lead, d.plan_state);
      if (next === d.plan_state) continue;
      await sql('update devices set plan_state=$3 where hub_id=$1 and ieee=$2', [hubId, d.ieee, next]);
      await sql("insert into commands(hub_id,ieee,type,payload,actor) values($1,$2,'setpoint',$3,'tidsplan')", [hubId, d.ieee, JSON.stringify({ value: d.plan[next] })]);
    }
  }

  return async function handle(req) {
    const origin = req.headers.get('origin') || '';
    const headers = { 'content-type': 'application/json', 'cache-control': 'no-store', vary: 'Origin', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS' };
    if (origins.includes(origin)) headers['access-control-allow-origin'] = origin;
    const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    try {
      const path = new URL(req.url).pathname;
      const raw = req.method === 'GET' ? '' : await req.text();
      need(raw.length < (path.startsWith('/hub/') ? 2000000 : 100000), 413, 'For stor forespørsel');
      let body = {}; try { body = raw ? JSON.parse(raw) : {}; } catch { need(false, 400, 'Ugyldig JSON'); }
      need(body && typeof body === 'object', 400, 'Ugyldig JSON');
      if (path.startsWith('/hub/')) return reply(await hubApi(req, path, body));
      if (path === '/cron/varsel' && req.method === 'POST') {
        const [key] = await sql("select value from settings where key='cron'");
        need(key && req.headers.get('x-cron-key') === key.value, 401, 'Ikke tillatt');
        const sent = await checkHubs({ sql, send: mail, emailOf, now: now() });
        await background(logIntegrations()); // svaret venter ikke på leverandøren når serveren kan jobbe videre
        return reply({ sent });
      }
      need(path.startsWith('/api/'), 404, 'Finnes ikke');
      const t = await verify((req.headers.get('authorization') || '').replace(/^Bearer\s*/, ''));
      need(t?.sub, 401, 'Logg inn på nytt');
      return reply(await api({ id: t.sub, email: t.email, net: netOf(req), admin: !!(await one('select 1 as x from admins where user_id=$1', [t.sub])) }, req.method, path, body));
    } catch (e) {
      if (e.status) return reply({ error: e.message }, e.status);
      console.error(e.message); return reply({ error: 'Noe gikk galt' }, 500);
    }
  };
}

// Saswell SAS936 har ikke noe dokumentert «varmer»-felt. Datapunkt 113 er observert som 3 når den
// ber om varme og 1 når den ikke gjør det. Andre verdier tolkes ikke.
export function saswellHeating(state) {
  if (typeof state.heating === 'boolean') return;
  let dp; try { dp = JSON.parse(state.values?.raw_dp || '{}')['113']; } catch { return; }
  if (state.values?.system_mode === 'off') state.heating = false;
  else if (dp === 3) state.heating = true;
  else if (dp === 1) state.heating = false;
}

// Utetemperatur fra MET Norge (gratis, krever at vi sier hvem vi er).
export async function fetchOutdoor(lat, lon) {
  const r = await fetch(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat}&lon=${lon}`, { headers: { 'user-agent': 'smartheat-cube/0.1 github.com/hans593/cube' }, signal: AbortSignal.timeout(4000) });
  if (!r.ok) return null;
  return (await r.json()).properties.timeseries[0].data.instant.details.air_temperature ?? null;
}
