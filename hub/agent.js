// Kjører på huben: henter kommandoer fra serveren og sender dem til Zigbee2MQTT, og melder status tilbake.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { createScheduler } from './local.js';
import { checkValue, controlsOf, mqttCommand, redact, valuesOf } from './controls.js';

export const clampSetpoint = v => (Number.isFinite(v) && v >= 5 && v <= 30 ? v : null);

const features = d => (d.definition?.exposes || []).flatMap(e => (e.type === 'climate' ? e.features || [] : []));
export function classify(d) {
  const f = features(d).map(x => x.name), desc = d.definition?.description || '';
  if (/control box/i.test(desc)) return 'styringsenhet';
  if (f.length) return /fan ?coil|fcu/i.test(desc) || (d.definition.exposes || []).some(e => e.type === 'climate' && (e.features || []).some(x => x.name === 'fan_mode')) ? 'viftekonvektor' : 'termostat';
  if (d.type === 'Router' && (/repeater|range extender/i.test(desc) || !(d.definition?.exposes || []).some(e => e.type === 'switch' || e.type === 'light'))) return 'repeater';
  return 'annet';
}
export const setpointProperty = d => features(d).find(x => /heating_setpoint/.test(x.name))?.property || null;

export function summarize(d, s = {}) {
  const prop = setpointProperty(d), num = v => (typeof v === 'number' ? v : undefined);
  const state = { temp: num(s.local_temperature ?? s.temperature), setpoint: num(prop ? s[prop] : undefined), battery: num(s.battery), link: num(s.linkquality),
    heating: s.running_state !== undefined ? s.running_state === 'heat' : typeof (s.heating_demand ?? s.heating) === 'string' ? (s.heating_demand ?? s.heating) === 'ON' : undefined };
  return { ieee: d.ieee_address, protocol: 'zigbee', vendor: d.definition?.vendor, model: d.definition?.model, kind: classify(d), state: { ...state, values: valuesOf(s), net: network(d, s) }, controls: controlsOf(d.definition?.exposes) };
}

// Tilkoblingsdetaljene Zigbee2MQTT viser for hver enhet.
export const network = (d, s = {}) => ({ type: d.type, address: d.network_address, power: d.power_source, firmware: d.software_build_id, date: d.date_code,
  modelId: d.model_id, maker: d.manufacturer, interview: d.interview_completed, supported: d.supported, lastSeen: typeof s.last_seen === 'string' ? s.last_seen : undefined });

export const links = data => (data?.value?.links || []).slice(0, 300).map(l => ({ from: l.source?.ieeeAddr, to: l.target?.ieeeAddr, lqi: l.linkquality ?? l.lqi }));

export function verifyUpdate(buf, update, publicKeyPem) {
  if (!/^\d+\.\d+\.\d+$/.test(update.version)) return false;
  if (crypto.createHash('sha256').update(buf).digest('hex') !== update.sha256) return false;
  // Signaturen dekker både versjon og innhold, så en gammel pakke ikke kan utgi seg for å være ny.
  return crypto.verify(null, Buffer.from(update.version + '\n' + update.sha256), publicKeyPem, Buffer.from(update.signature, 'base64'));
}

export async function createAgent({ config, mqtt, fetchFn = fetch, log = console.log, installUpdate, adapters = {} }) {
  const extra = Object.values(adapters);
  const devices = new Map(), states = new Map(), heard = new Map();
  let listed = false, watched = false, info = null, map = null, coordinator = null; const messages = [];
  let button = false, results = [], failedVersion = null;
  // Tilbakestilling ved ny eier. Lagres i en fil, så den fortsetter etter en omstart.
  const marker = config.resetFile;
  let resetting = !!marker && fs.existsSync(marker), resetRounds = 0;
  const remember = on => { resetting = on; resetRounds = 0; if (marker) { if (on) fs.writeFileSync(marker, ''); else fs.rmSync(marker, { force: true }); } };
  // Fjerner alle enheter. Z-Wave kan ikke fjernes uten at enheten selv er med, og blir derfor stående.
  async function wipe() {
    for (const d of devices.values()) await mqtt.publishAsync(base + '/bridge/request/device/remove', JSON.stringify({ id: d.ieee_address, force: resetRounds > 1 }));
    for (const a of extra) if (a.prefix === 'tuya:') for (const d of a.list()) await a.run({ type: 'remove', ieee: d.ieee });
    messages.length = 0; resetRounds++; scheduler.clear();
  }
  const empty = () => listed && !devices.size && extra.every(a => a.prefix !== 'tuya:' || !a.list().length);
  const base = config.baseTopic || 'zigbee2mqtt';
  // Egne oversettelser for enheter Zigbee2MQTT ikke kjenner ennå. Sendes inn når Zigbee2MQTT er oppe.
  const convDir = new URL('./converters/', import.meta.url);
  let convSent = false;
  const sendConverters = async () => {
    if (convSent || !fs.existsSync(convDir)) return;
    convSent = true;
    for (const name of fs.readdirSync(convDir).filter(f => f.endsWith('.mjs')))
      await mqtt.publishAsync(base + '/bridge/request/converter/save', JSON.stringify({ name, code: fs.readFileSync(new URL(name, convDir), 'utf8') }));
  };
  mqtt.on('message', (topic, payload) => {
    if (!topic.startsWith(base + '/')) return;
    const rest = topic.slice(base.length + 1);
    let data; try { data = JSON.parse(payload.toString()); } catch { data = undefined; }
    // Siste meldinger til MQTT-vinduet i appen. Sikkerhetskopier tas aldri med.
    if (rest === 'bridge/info' && data) sendConverters().catch(e => log('Oversettelser: ' + e.message));
    if (rest === 'bridge/response/converter/save' && data?.status === 'error') log('Oversettelse: ' + data.error);
    if (rest === 'bridge/info' && data) info = redact({ version: data.version, coordinator: data.coordinator?.type, revision: data.coordinator?.meta?.revision, channel: data.network?.channel, pan: data.network?.pan_id, permit_join: data.permit_join, log_level: data.log_level });
    if (rest === 'bridge/response/networkmap' && data?.status === 'ok') { map = { t: Date.now(), links: links(data.data) }; return; }
    if (!/^bridge\/(devices|info|groups|definitions|converters|extensions)$|backup/.test(rest)) {
      messages.push({ t: Date.now(), topic: rest, payload: (data === undefined ? payload.toString() : JSON.stringify(redact(data))).slice(0, 600) });
      if (messages.length > 60) messages.shift();
    }
    if (data === undefined) return;
    if (rest === 'bridge/devices' && Array.isArray(data)) {
      devices.clear(); for (const d of data) if (d.type !== 'Coordinator') devices.set(d.ieee_address, d); else coordinator = d.ieee_address; listed = true;
    } else if (!rest.startsWith('bridge/') && !/\/(set|get|availability)$/.test(rest)) { states.set(rest, data); heard.set(rest, Date.now()); }
  });
  await mqtt.subscribeAsync(base + '/#');

  const headers = { 'content-type': 'application/json', 'x-hub-id': config.hubId, authorization: 'Bearer ' + config.secret };
  const post = async (p, body, extra) => {
    const r = await fetchFn(config.server + p, { method: 'POST', headers: { ...headers, ...extra }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(p + ' svarte ' + r.status);
    return r.json();
  };

  async function run(c) {
    const adapter = extra.find(a => a.handles(c));
    if (adapter) return adapter.run(c);
    if (/^(tuya|zwave)/.test(c.type)) throw new Error('ikke slått på i huben');
    if (c.type === 'permit_join') return mqtt.publishAsync(base + '/bridge/request/permit_join', JSON.stringify({ time: Math.min(Number(c.payload.seconds) || 254, 254) }));
    if (c.type === 'mqtt') {
      const m = mqttCommand(c.payload.topic, c.payload.payload, base); if (!m) throw new Error('ikke tillatt');
      return mqtt.publishAsync(`${base}/${m.topic}`, m.payload);
    }
    const d = devices.get(c.ieee); if (!d) throw new Error('ukjent enhet');
    if (c.type === 'set') {
      const ctl = controlsOf(d.definition?.exposes).find(x => x.p === c.payload.property), v = checkValue(ctl, c.payload.value);
      if (v === undefined) throw new Error('ugyldig verdi');
      return mqtt.publishAsync(`${base}/${d.friendly_name}/set`, JSON.stringify({ [ctl.p]: v }));
    }
    if (c.type === 'remove') return mqtt.publishAsync(base + '/bridge/request/device/remove', JSON.stringify({ id: c.ieee }));
    if (c.type === 'setpoint') {
      const v = clampSetpoint(c.payload.value), prop = setpointProperty(d);
      if (v === null || !prop) throw new Error('kan ikke sette temperatur');
      return mqtt.publishAsync(`${base}/${d.friendly_name}/set`, JSON.stringify({ [prop]: v }));
    }
    throw new Error('ukjent kommando');
  }

  const scheduler = createScheduler({ file: config.planFile, log, now: config.now, ...config.clock,
    apply: (ieee, value) => run({ type: 'setpoint', ieee, payload: { value } }) });
  // Alle enheter slik de er akkurat nå.
  const snapshot = () => {
    const list = [...devices.values()].map(d => {
      const item = summarize(d, states.get(d.friendly_name)), t = heard.get(d.friendly_name);
      if (t) item.state.age = Math.round((Date.now() - t) / 1000); // sekunder siden enheten sist sa noe
      return item;
    });
    for (const a of extra) list.push(...a.list());
    return list;
  };

  return {
    tick: () => scheduler.tick(snapshot()),
    pressButton() { button = true; log('Knappen er trykket: huben kan legges til i 10 minutter'); },
    register: () => post('/hub/register', {}, config.enrollKey ? { 'x-enroll-key': config.enrollKey } : {}),
    async sync() {
      const sent = results, pressed = button, done = resetting && empty();
      const list = snapshot();
      const res = await post('/hub/sync', { version: config.version, button: pressed, results: sent, devices: list, complete: listed && extra.every(a => a.ready()), features: ['mqtt', 'reset', 'plans', ...Object.keys(adapters)], ...(done ? { resetDone: true } : {}), ...(watched ? { console: { info: info && { ...info, ieee: coordinator }, messages, map } } : {}) });
      watched = !!res.console;
      if (done) { remember(false); log('Huben er tilbakestilt'); }
      else if (res.reset) { if (!resetting) remember(true); await wipe(); }
      results = results.slice(sent.length); if (pressed) button = false;
      if (Array.isArray(res.plans)) scheduler.update(res.plans, res.outdoor);
      for (const c of res.commands || []) {
        try { await run(c); results.push({ id: c.id, ok: true }); }
        catch (e) { results.push({ id: c.id, ok: false, error: e.message }); }
      }
      if (res.update && res.update.version !== failedVersion && installUpdate) {
        try { await installUpdate(res.update); } catch (e) { failedVersion = res.update.version; log('Oppdatering avvist: ' + e.message); }
      }
      return res;
    },
  };
}

async function main() {
  const dir = '/etc/cube', root = '/opt/cube';
  const config = JSON.parse(fs.readFileSync(path.join(dir, 'agent.json'), 'utf8'));
  config.resetFile = path.join(root, 'state/reset');
  config.planFile = path.join(root, 'state/plans.json');
  config.version = fs.readFileSync(new URL('./VERSION', import.meta.url), 'utf8').trim();
  const { default: mqttLib } = await import('mqtt');
  const mqtt = await mqttLib.connectAsync(config.mqtt || 'mqtt://localhost');

  const installUpdate = async u => {
    if (!u.url.startsWith('https://')) throw new Error('krever https');
    const buf = Buffer.from(await (await fetch(u.url, { signal: AbortSignal.timeout(120000) })).arrayBuffer());
    if (!verifyUpdate(buf, u, fs.readFileSync(path.join(dir, 'release.pub')))) throw new Error('signaturen stemmer ikke');
    const target = path.join(root, 'releases', u.version);
    fs.rmSync(target, { recursive: true, force: true }); fs.mkdirSync(target, { recursive: true });
    execFileSync('tar', ['-xzf', '-', '-C', target], { input: buf });
    execFileSync('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'], { cwd: target });
    fs.writeFileSync(path.join(root, 'state/previous'), fs.realpathSync(path.join(root, 'current')));
    fs.writeFileSync(path.join(root, 'state/attempts'), '0');
    const tmp = path.join(root, 'current.tmp'); fs.rmSync(tmp, { force: true }); fs.symlinkSync(target, tmp); fs.renameSync(tmp, path.join(root, 'current'));
    console.log('Oppdatert til ' + u.version + ', starter på nytt'); process.exit(0);
  };

  // Tilleggene skal aldri kunne stoppe Zigbee-styringen.
  const adapters = {};
  try { const { createTuya } = await import('./tuya.js'); adapters.tuya = await createTuya({ file: path.join(dir, 'tuya.json') }); } catch (e) { console.log('Tuya: ' + e.message); }
  try { (await import('./zwave.js')).prepareZwave({ dir }); } catch (e) { console.log('Z-Wave: ' + e.message); }
  const zw = path.join(dir, 'zwave.json');
  if (fs.existsSync(zw)) try { const { createZwave } = await import('./zwave.js'); adapters.zwave = await createZwave({ config: JSON.parse(fs.readFileSync(zw, 'utf8')) }); } catch (e) { console.log('Z-Wave: ' + e.message); }
  const agent = await createAgent({ config, mqtt, installUpdate, adapters });
  // Funksjonsknappen: GPIO3_A0, aktiv lav. Virker den ikke, kan «cube-claim» kjøres i stedet.
  const gpio = spawn('gpiomon', ['-c', 'gpiochip3', '-e', 'falling', '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
  gpio.stdout.on('data', () => agent.pressButton());
  gpio.on('error', e => console.log('Knappen kan ikke leses: ' + e.message));
  const flag = path.join(root, 'state/claim');

  let registered = false, wait = 5;
  for (;;) {
    if (fs.existsSync(flag)) { fs.rmSync(flag); agent.pressButton(); }
    try {
      if (!registered) { await agent.register(); registered = true; }
      const res = await agent.sync();
      wait = Math.min(Math.max(res.nextSeconds || 60, 3), 900);
      fs.rmSync(path.join(root, 'state/previous'), { force: true }); // ny versjon er bekreftet
    } catch (e) { console.log(e.message); wait = Math.min(wait * 2, 120); }
    await agent.tick().catch(e => console.log('Tidsplan: ' + e.message)); // også uten internett
    // Sov i korte steg, så knappetrykk sendes med en gang.
    const until = Date.now() + wait * 1000; let pressed = false;
    const stop = () => { pressed = true; };
    gpio.stdout.once('data', stop);
    while (Date.now() < until && !pressed && !fs.existsSync(flag)) await new Promise(r => setTimeout(r, 500));
    gpio.stdout.off('data', stop);
  }
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === new URL(import.meta.url).pathname) main().catch(e => { console.error(e); process.exit(1); });
