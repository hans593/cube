// Tuya Wi-Fi-enheter styres lokalt over hjemmenettet. Nøklene ligger bare på huben (/etc/cube/tuya.json).
// IKKE testet mot ekte utstyr. Datapunktene (dps) varierer mellom termostater, derfor kan de endres i fila.
import fs from 'node:fs';

export const DEFAULT_DPS = { setpoint: '16', temp: '24', heating: null };

export function tuyaState(cfg, dps = {}) {
  const map = { ...DEFAULT_DPS, ...cfg.dps }, scale = cfg.scale || 1;
  const val = k => (typeof dps[map[k]] === 'number' ? dps[map[k]] / scale : undefined);
  return { temp: val('temp'), setpoint: val('setpoint'), heating: map.heating && map.heating in dps ? !!dps[map.heating] : undefined,
    raw: Object.keys(dps).length ? JSON.stringify(dps).slice(0, 300) : undefined };
}

const VERSIONS = ['3.3', '3.4', '3.5'];
const PAUSE = { next: 3000, round: 30000, data: 12000 };

export async function createTuya({ file, log = console.log, TuyAPI, pause = PAUSE }) {
  const list = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
  const live = new Map(); // id -> { api, dps, connected, status, timer }
  const save = () => fs.writeFileSync(file, JSON.stringify(list, null, 2), { mode: 0o600 });

  // Prøver protokollene etter tur til enheten svarer med datapunkter, og husker den som virket.
  async function start(cfg) {
    const Lib = TuyAPI || (await import('tuyapi')).default;
    const order = [...new Set([cfg.found, cfg.version, ...VERSIONS].filter(Boolean))];
    const entry = { dps: {}, connected: false, stopped: false, status: 'Kobler til', error: null, version: order[0] };
    live.set(cfg.id, entry);
    let n = 0;
    const later = ms => { if (!entry.stopped && !entry.timer) entry.timer = setTimeout(() => { entry.timer = null; connect(); }, ms); };
    const drop = () => { const api = entry.api; entry.api = null; entry.connected = false; clearTimeout(entry.wait); try { api?.disconnect(); } catch {} };
    const note = (status, message) => { entry.status = status; entry.error = message ? String(message).slice(0, 120) : null; log(`Tuya ${cfg.id} (${entry.version}): ${status}${message ? ': ' + message : ''}`); };
    const fail = (status, message) => { note(status, message); drop(); n++; later(n % order.length ? pause.next : pause.round); };
    const connect = async () => {
      if (entry.stopped) return;
      const version = entry.version = order[n % order.length];
      let got = false, opened = false, last = null;
      let api;
      try { api = entry.api = new Lib({ id: cfg.id, key: cfg.key, ip: cfg.ip || undefined, version, issueGetOnConnect: true }); }
      catch (e) { return fail('Ugyldige opplysninger', e.message); }
      const mine = () => !entry.stopped && entry.api === api;
      const data = d => {
        if (!mine() || !d?.dps) return;
        Object.assign(entry.dps, d.dps); got = true; clearTimeout(entry.wait);
        entry.status = 'Tilkoblet'; entry.error = null; entry.version = String(api.device?.version || version);
        if (cfg.found !== entry.version) { cfg.found = entry.version; save(); }
      };
      const lost = () => {
        if (!mine()) return;
        if (!got) return fail(opened ? 'Fikk ikke svar, sjekk lokal nøkkel' : 'Får ikke koblet til', last);
        note('Mistet forbindelsen', last); drop(); later(pause.round);
      };
      api.on('connected', () => { if (mine()) entry.connected = opened = true; });
      api.on('disconnected', lost);
      api.on('error', e => { last = e?.message || String(e); log('Tuya ' + cfg.id + ': ' + last); });
      api.on('data', data); api.on('dp-refresh', data);
      try { if (!cfg.ip) await api.find(); } catch (e) { if (mine()) fail('Finner ikke enheten på nettet', e.message); return; }
      if (!mine()) return;
      entry.version = String(api.device?.version || version);
      entry.wait = setTimeout(() => { if (!got) lost(); }, pause.data);
      try { await api.connect(); } catch (e) { if (mine()) fail('Får ikke koblet til', e.message); }
    };
    connect(); // ikke vent: en frakoblet enhet skal ikke stoppe resten
  }
  const stop = id => { const e = live.get(id); if (!e) return; e.stopped = true; clearTimeout(e.timer); clearTimeout(e.wait); try { e.api?.disconnect(); } catch {} live.delete(id); };
  const values = e => (e ? { tilkobling: e.status, protokoll: e.version, ...(e.error ? { feil: e.error } : {}), ...(Object.keys(e.dps).length ? { datapunkter: JSON.stringify(e.dps).slice(0, 300) } : {}) } : undefined);
  for (const cfg of list) await start(cfg);

  return {
    prefix: 'tuya:',
    handles: c => c.type === 'tuya_add' || c.ieee?.startsWith('tuya:'),
    ready: () => true,
    list: () => list.map(cfg => ({ ieee: 'tuya:' + cfg.id, protocol: 'tuya', vendor: 'Tuya', model: 'Wi-Fi', kind: 'termostat', state: { ...tuyaState(cfg, live.get(cfg.id)?.dps), values: values(live.get(cfg.id)) } })),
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
      throw new Error('ukjent kommando');
    },
    close() { for (const id of [...live.keys()]) stop(id); },
  };
}
