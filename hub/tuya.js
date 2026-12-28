// Tuya Wi-Fi-enheter styres lokalt over hjemmenettet. Nøklene ligger bare på huben (/etc/cube/tuya.json).
// IKKE testet mot ekte utstyr. Datapunktene (dps) varierer mellom termostater, derfor kan de endres i fila.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';

export const DEFAULT_DPS = { setpoint: '16', temp: '24', heating: null };

// Viftekonvektorens termostat (FC-032L): 1 = av/på, 2 = modus, 28 = viftetrinn. Sett fra enheten selv, unntatt «wind».
const FAN = {
  av_pa: { dp: 1, name: 'Av/på', map: [[true, 'På'], [false, 'Av']] },
  modus: { dp: 2, name: 'Modus', map: [['hot', 'Varme'], ['cold', 'Kjøling'], ['wind', 'Vifte']] },
  vifte: { dp: 28, name: 'Viftetrinn', map: [['auto', 'Auto'], ...[1, 2, 3, 4, 5].map(i => ['level' + i, String(i)])] },
};
// Bare enheter som har viftetrinn får knappene, så andre termostater ikke får skrevet til ukjente datapunkter.
const isFan = dps => typeof dps[28] === 'string' && /^(auto|level\d)$/.test(dps[28]);
export function fanControls(dps = {}) {
  if (!isFan(dps)) return { controls: [], values: {} };
  const have = Object.entries(FAN).filter(([, f]) => f.dp in dps);
  return {
    controls: have.map(([p, f]) => ({ p, name: f.name, type: 'enum', access: 3, values: f.map.map(m => m[1]) })),
    values: Object.fromEntries(have.map(([p, f]) => [p, f.map.find(m => m[0] === dps[f.dp])?.[1] ?? String(dps[f.dp])])),
  };
}

export function tuyaState(cfg, dps = {}) {
  const map = { ...DEFAULT_DPS, ...cfg.dps }, scale = cfg.scale || 1;
  const val = k => (typeof dps[map[k]] === 'number' ? dps[map[k]] / scale : undefined);
  return { temp: val('temp'), setpoint: val('setpoint'), heating: map.heating && map.heating in dps ? !!dps[map.heating] : undefined,
    raw: Object.keys(dps).length ? JSON.stringify(dps).slice(0, 300) : undefined };
}

const VERSIONS = ['3.3', '3.4', '3.5'];
const PAUSE = { next: 3000, round: 30000, data: 12000, poll: 15000 };
const PORT = 6668; // Tuya-enheter lytter her for lokal styring

// Søker i hjemmenettet (/24) etter Tuya-enheter. Brukes når enheten ikke sender ut kringkasting som huben hører.
export async function scanLan({ interfaces = os.networkInterfaces(), probe = portOpen } = {}) {
  const own = Object.entries(interfaces).filter(([name]) => !/^(lo|docker|br-|veth|tun|wg|tailscale)/.test(name))
    .flatMap(([, list]) => list || []).find(a => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'))?.address;
  if (!own) return { own: null, hosts: [] };
  const net3 = own.slice(0, own.lastIndexOf('.') + 1), all = Array.from({ length: 254 }, (_, i) => net3 + (i + 1)).filter(ip => ip !== own), hosts = [];
  for (let i = 0; i < all.length; i += 48) await Promise.all(all.slice(i, i + 48).map(async ip => { if (await probe(ip)) hosts.push(ip); }));
  return { own, hosts: hosts.slice(0, 30) };
}
function portOpen(host) {
  return new Promise(done => {
    const s = net.connect({ host, port: PORT }), end = ok => { s.destroy(); done(ok); };
    s.setTimeout(1000, () => end(false)); s.once('connect', () => end(true)); s.once('error', () => end(false));
  });
}

export async function createTuya({ file, log = console.log, TuyAPI, pause = PAUSE, scan = scanLan }) {
  const list = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
  const live = new Map(); // id -> { api, dps, connected, status, timer }
  const save = () => fs.writeFileSync(file, JSON.stringify(list, null, 2), { mode: 0o600 });

  // Prøver protokollene etter tur til enheten svarer med datapunkter, og husker den som virket.
  async function start(cfg) {
    const Lib = TuyAPI || (await import('tuyapi')).default;
    const order = [...new Set([cfg.found, cfg.version, ...VERSIONS].filter(Boolean))];
    const entry = { dps: {}, connected: false, stopped: false, status: 'Kobler til', error: null, version: order[0] };
    live.set(cfg.id, entry);
    // Forsøk i kø: først det som virket sist, så kringkasting, og til slutt enheter funnet ved søk i nettet.
    let queue = [], hosts = null;
    const plan = () => {
      hosts = null;
      if (cfg.ip) return order.map(version => ({ version, ip: cfg.ip }));
      return [...(cfg.foundIp ? [{ version: order[0], ip: cfg.foundIp }] : []), ...order.map(version => ({ version }))];
    };
    const later = ms => { if (!entry.stopped && !entry.timer) entry.timer = setTimeout(() => { entry.timer = null; connect(); }, ms); };
    const drop = () => { const api = entry.api; entry.api = null; entry.connected = false; clearTimeout(entry.wait); clearTimeout(entry.poll); try { api?.disconnect(); } catch {} };
    const note = (status, message) => { entry.status = status; entry.error = message ? String(message).slice(0, 120) : null; log(`Tuya ${cfg.id} (${entry.version}): ${status}${message ? ': ' + message : ''}`); };
    const fail = (status, message) => {
      drop();
      if (hosts?.length && !queue.length) note(`Fant ${hosts.length} Tuya-enheter, ingen svarte på nøkkelen`, message);
      else note(status, message);
      later(queue.length ? pause.next : pause.round);
    };
    const search = async () => {
      note('Søker i nettet', null);
      let found = { own: null, hosts: [] };
      try { found = await scan(); } catch (e) { log('Tuya søk: ' + e.message); }
      if (entry.stopped) return;
      entry.hubIp = found.own; hosts = found.hosts; entry.hosts = hosts.length;
      queue = hosts.flatMap(ip => order.map(version => ({ version, ip })));
    };
    const connect = async () => {
      if (entry.stopped) return;
      if (!queue.length) queue = plan();
      const step = queue.shift(), version = entry.version = step.version, ip = step.ip;
      let got = false, opened = false, last = null;
      let api;
      try { api = entry.api = new Lib({ id: cfg.id, key: cfg.key, ip, version, issueGetOnConnect: true }); }
      catch (e) { return fail('Ugyldige opplysninger', e.message); }
      const mine = () => !entry.stopped && entry.api === api;
      const data = d => {
        if (!mine() || !d?.dps) return;
        Object.assign(entry.dps, d.dps); if (!got) poll(); got = true; clearTimeout(entry.wait);
        entry.status = 'Tilkoblet'; entry.error = null; entry.version = String(api.device?.version || version);
        const foundIp = cfg.ip ? undefined : ip || api.device?.ip;
        queue = [];
        if (cfg.found !== entry.version || (foundIp && cfg.foundIp !== foundIp)) { cfg.found = entry.version; if (foundIp) cfg.foundIp = foundIp; save(); }
      };
      const lost = () => {
        if (!mine()) return;
        if (!got) return fail(opened ? 'Fikk ikke svar, sjekk lokal nøkkel' : 'Får ikke koblet til', last);
        note('Mistet forbindelsen', last); drop(); queue = []; later(pause.round);
      };
      // Enheten melder ikke alltid fra om endringer gjort i Tuya-appen: spør jevnlig. Svarer den ikke, kobles det opp på nytt.
      let misses = 0;
      const poll = () => {
        clearTimeout(entry.poll);
        entry.poll = setTimeout(async () => {
          if (!mine() || typeof api.get !== 'function') return;
          try { const r = await api.get({ schema: true }); if (r?.dps) data(r); misses = 0; }
          catch (e) { log('Tuya ' + cfg.id + ': ' + e.message); misses++; }
          if (!mine()) return;
          if (misses < 3) return poll();
          note('Mistet forbindelsen', 'svarer ikke på spørring'); drop(); queue = []; later(pause.next);
        }, pause.poll ?? PAUSE.poll);
      };
      api.on('connected', () => { if (mine()) entry.connected = opened = true; });
      api.on('disconnected', lost);
      api.on('error', e => { last = e?.message || String(e); log('Tuya ' + cfg.id + ': ' + last); });
      api.on('data', data); api.on('dp-refresh', data);
      if (!ip) {
        try { await api.find(); } catch (e) {
          if (!mine()) return;
          drop(); await search();
          if (!entry.stopped) fail('Finner ikke enheten på nettet', e.message);
          return;
        }
      }
      if (!mine()) return;
      entry.version = String(api.device?.version || version);
      entry.wait = setTimeout(() => { if (!got) lost(); }, pause.data);
      try { await api.connect(); } catch (e) { if (mine()) fail('Får ikke koblet til', e.message); }
    };
    connect(); // ikke vent: en frakoblet enhet skal ikke stoppe resten
  }
  const stop = id => { const e = live.get(id); if (!e) return; e.stopped = true; clearTimeout(e.timer); clearTimeout(e.wait); clearTimeout(e.poll); try { e.api?.disconnect(); } catch {} live.delete(id); };
  const values = e => (e ? { tilkobling: e.status, protokoll: e.version, ...(e.hubIp ? { hubens_ip: e.hubIp, funnet_i_nettet: e.hosts } : {}), ...(e.error ? { feil: e.error } : {}), ...(Object.keys(e.dps).length ? { datapunkter: JSON.stringify(e.dps).slice(0, 300) } : {}) } : undefined);
  for (const cfg of list) await start(cfg);

  return {
    prefix: 'tuya:',
    handles: c => c.type === 'tuya_add' || c.ieee?.startsWith('tuya:'),
    ready: () => true,
    list: () => list.map(cfg => {
      const e = live.get(cfg.id), fan = fanControls(e?.dps), info = values(e);
      return { ieee: 'tuya:' + cfg.id, protocol: 'tuya', vendor: 'Tuya', model: 'Wi-Fi', kind: fan.controls.length ? 'viftekonvektor' : 'termostat',
        state: { ...tuyaState(cfg, e?.dps), values: info && { ...fan.values, ...info } }, controls: fan.controls };
    }),
    async run(c) {
      if (c.type === 'tuya_add') {
        const { id, key, ip, scale, version } = c.payload;
        if (!/^[A-Za-z0-9]{10,32}$/.test(id || '') || typeof key !== 'string' || key.length !== 16) throw new Error('ugyldig enhets-ID eller lokal nøkkel');
        const cfg = { id, key, ip: ip || null, scale: [1, 2, 10].includes(scale) ? scale : 1, version: version || '3.3' };
        const i = list.findIndex(x => x.id === id); if (i >= 0) { stop(id); list[i] = cfg; } else list.push(cfg);
        save(); return start(cfg);
      }
      const id = c.ieee.slice(5), cfg = list.find(x => x.id === id);
      if (!cfg) throw new Error('ukjent enhet');
      if (c.type === 'remove') { stop(id); list.splice(list.indexOf(cfg), 1); return save(); }
      if (c.type === 'setpoint') {
        const v = c.payload.value, e = live.get(id);
        if (!(v >= 5 && v <= 30)) throw new Error('kan ikke sette temperatur');
        if (!e?.connected) throw new Error('enheten er ikke tilkoblet');
        return e.api.set({ dps: Number({ ...DEFAULT_DPS, ...cfg.dps }.setpoint), set: Math.round(v * (cfg.scale || 1)) });
      }
      if (c.type === 'set') {
        const e = live.get(id), f = FAN[c.payload.property], hit = f?.map.find(m => m[1] === c.payload.value);
        if (!hit || !e || !isFan(e.dps) || !(f.dp in e.dps)) throw new Error('ugyldig verdi');
        if (!e.connected) throw new Error('enheten er ikke tilkoblet');
        return e.api.set({ dps: f.dp, set: hit[0] });
      }
      throw new Error('ukjent kommando');
    },
    close() { for (const id of [...live.keys()]) stop(id); },
  };
}
