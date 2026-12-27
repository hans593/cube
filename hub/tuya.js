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

export async function createTuya({ file, log = console.log, TuyAPI }) {
  const list = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
  const live = new Map(); // id -> { api, dps, connected, timer }
  const save = () => fs.writeFileSync(file, JSON.stringify(list, null, 2), { mode: 0o600 });

  async function start(cfg) {
    const Lib = TuyAPI || (await import('tuyapi')).default;
    const entry = { dps: {}, connected: false, stopped: false };
    live.set(cfg.id, entry);
    const api = entry.api = new Lib({ id: cfg.id, key: cfg.key, ip: cfg.ip || undefined, version: cfg.version || '3.3', issueGetOnConnect: true });
    const retry = () => { entry.connected = false; if (!entry.stopped && !entry.timer) entry.timer = setTimeout(() => { entry.timer = null; connect(); }, 30000); };
    const connect = async () => { try { if (!cfg.ip) await api.find(); await api.connect(); } catch (e) { log('Tuya ' + cfg.id + ': ' + e.message); retry(); } };
    const data = d => { if (d?.dps) Object.assign(entry.dps, d.dps); };
    api.on('connected', () => { entry.connected = true; }); api.on('disconnected', retry); api.on('error', e => log('Tuya ' + cfg.id + ': ' + e.message));
    api.on('data', data); api.on('dp-refresh', data);
    connect(); // ikke vent: en frakoblet enhet skal ikke stoppe resten
  }
  const stop = id => { const e = live.get(id); if (!e) return; e.stopped = true; clearTimeout(e.timer); try { e.api.disconnect(); } catch {} live.delete(id); };
  for (const cfg of list) await start(cfg);

  return {
    prefix: 'tuya:',
    handles: c => c.type === 'tuya_add' || c.ieee?.startsWith('tuya:'),
    ready: () => true,
    list: () => list.map(cfg => ({ ieee: 'tuya:' + cfg.id, protocol: 'tuya', vendor: 'Tuya', model: 'Wi-Fi', kind: 'termostat', state: tuyaState(cfg, live.get(cfg.id)?.dps) })),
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
