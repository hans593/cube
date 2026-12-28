// Forvarming, Claude-klargjøring, Tuya og Z-Wave (med etterlignede biblioteker).
import { saswellHeating } from '../app.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from '../app.js';
import { leadMinutes, learnRate, phase, validPlan, minutesOfDay } from '../plan.js';
import { createReviewer } from '../claude.js';
import { createTuya } from '../../hub/tuya.js';
import { createZwave } from '../../hub/zwave.js';

const plan = { on: true, from: '07:00', to: '22:00', comfort: 22, eco: 19 };

test('forvarming regner riktig', () => {
  assert.equal(phase(plan, 5 * 60, 0), 'eco');
  assert.equal(phase(plan, 5 * 60, 180), 'comfort');
  assert.equal(phase(plan, 22 * 60, 0), 'eco');
  assert.equal(phase({ ...plan, from: '22:00', to: '06:00' }, 60, 0), 'comfort');
  assert.equal(leadMinutes({ temp: 19, comfort: 22, rate: 60, outdoor: 10 }), 180);
  assert.ok(leadMinutes({ temp: 19, comfort: 22, rate: 60, outdoor: -10 }) > 180);
  assert.equal(learnRate([]), 60);
  assert.equal(validPlan({ ...plan, eco: 25 }), null);
  assert.equal(minutesOfDay(new Date('2026-01-15T05:30:00Z')), 6 * 60 + 30);
  assert.equal(minutesOfDay(new Date('2026-07-15T05:30:00Z')), 7 * 60 + 30);
});

test('tidsplan, Tuya-nøkkel og versjon gjennom serveren', async () => {
  const db = new PGlite(); const schema = fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
  await db.exec(schema); await db.exec(schema); // trygt å kjøre to ganger
  const sql = async (q, p = []) => (await db.query(q, p)).rows;
  let clock = Date.parse('2026-01-15T03:00:00Z'); // 04:00 norsk tid
  const manifest = { version: '0.3.0', url: 'https://github.com/hans593/cube/releases/download/v0.3.0/x.tar.gz', sha256: 'a'.repeat(64), signature: 'A'.repeat(88) };
  const app = createApp({ sql, verify: async t => (t ? { sub: t } : null), now: () => new Date(clock), outdoor: async () => -5, fetchFn: async () => new Response(JSON.stringify(manifest)) });
  const call = async (user, method, p, body, headers) => {
    const r = await app(new Request('https://x' + p, { method, headers: { authorization: 'Bearer ' + user, ...headers }, body: body && JSON.stringify(body) }));
    return { status: r.status, body: await r.json() };
  };
  await db.exec("insert into admins values('sjef')");
  const key = (await call('sjef', 'POST', '/api/admin/enroll-key')).body.key, secret = 's'.repeat(40), id = 'CUBE-12AB-34CD';
  const hub = (p, body) => call(secret, 'POST', p, body, { 'x-hub-id': id, 'x-enroll-key': key });
  const sync = extra => hub('/hub/sync', { version: '0.2.0', features: ['tuya'], complete: true, devices: [{ ieee: 'a', kind: 'termostat', state: { temp: 19, setpoint: 20 } }], ...extra });
  await hub('/hub/register', {}); await sync({ button: true });
  const home = (await call('kari', 'POST', '/api/homes', { name: 'H' })).body.id;
  assert.equal((await call('kari', 'PATCH', '/api/homes/' + home, { lat: 59.91234, lon: 10.7 })).status, 200);
  await call('kari', 'POST', '/api/claim', { homeId: home, hubId: id });
  await sync();
  assert.equal((await call('kari', 'POST', `/api/devices/${id}/a/plan`, { ...plan, eco: 40 })).status, 400);
  assert.equal((await call('kari', 'POST', `/api/devices/${id}/a/plan`, plan)).status, 200);
  // 04:00: 3 grader opp tar over 3 timer når det er -5 ute, så forvarmingen er i gang.
  let cmds = (await sync()).body.commands;
  assert.deepEqual(cmds.map(c => c.payload), [{ value: 22 }]);
  assert.equal((await sync()).body.commands.length, 0, 'sendes bare ved skifte');
  clock = Date.parse('2026-01-15T21:30:00Z'); // 22:30
  assert.deepEqual((await sync()).body.commands.map(c => c.payload), [{ value: 19 }]);

  // Tuya: nøkkelen leveres til huben én gang og blir ikke liggende.
  assert.equal((await call('ola', 'POST', `/api/hubs/${id}/tuya`, {})).status, 404);
  assert.equal((await call('kari', 'POST', `/api/hubs/${id}/tuya`, { deviceId: 'bf1234567890abcdef', localKey: 'kort' })).status, 400);
  assert.equal((await call('kari', 'POST', `/api/hubs/${id}/tuya`, { deviceId: 'bf1234567890abcdef', localKey: '0123456789abcdef' })).status, 200);
  cmds = (await sync()).body.commands;
  assert.equal(cmds[0].payload.key, '0123456789abcdef');
  assert.ok(!JSON.stringify(await sql('select * from commands')).includes('0123456789abcdef'));
  assert.ok(!JSON.stringify((await call('sjef', 'GET', '/api/admin/overview')).body).includes('0123456789abcdef'));
  assert.equal((await call('kari', 'POST', `/api/hubs/${id}/zwave`, {})).status, 409);

  assert.equal((await call('kari', 'POST', '/api/admin/releases/fetch')).status, 403);
  assert.equal((await call('sjef', 'POST', '/api/admin/releases/fetch')).body.version, '0.3.0');
  assert.equal((await call('sjef', 'POST', '/api/admin/review', { homeId: home })).status, 503);
});

test('Claude-svar begrenses til små endringer', async () => {
  assert.equal(createReviewer({}), null);
  const review = createReviewer({ apiKey: 'x', fetchFn: async () => new Response(JSON.stringify({ content: [{ type: 'text', text: '[{"nr":1,"value":21.5,"reason":"ok"},{"nr":1,"value":28,"reason":"nei"},{"nr":9,"value":21}]' }] })) });
  assert.deepEqual(await review([{ nr: 1, setpoint: 22 }]), [{ nr: 1, value: 21.5, reason: 'ok' }]);
});

test('Tuya: legg til, les, styr og fjern', async () => {
  const sent = [];
  class Fake extends EventEmitter { async find() {} async connect() { this.emit('connected'); this.emit('data', { dps: { 16: 42, 24: 41 } }); } async set(x) { sent.push(x); } disconnect() {} }
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tuya-')), 'tuya.json');
  const t = await createTuya({ file, TuyAPI: Fake, log: () => {} });
  await t.run({ type: 'tuya_add', payload: { id: 'bf1234567890abcdef', key: '0123456789abcdef', scale: 2 } });
  await new Promise(r => setTimeout(r, 20));
  const d = t.list()[0];
  assert.equal(d.state.setpoint, 21); assert.equal(d.state.temp, 20.5);
  await t.run({ type: 'setpoint', ieee: d.ieee, payload: { value: 22 } });
  assert.deepEqual(sent, [{ dps: 16, set: 44 }]);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  await t.run({ type: 'remove', ieee: d.ieee }); assert.equal(t.list().length, 0); t.close();
});

test('Z-Wave: søk, les og styr', async () => {
  const calls = [], node = { id: 5, getValue: v => (v.commandClass === 67 ? 21 : v.commandClass === 49 ? 20 : undefined), setValue: async (v, x) => calls.push(x), deviceConfig: { label: 'T' } };
  class Driver extends EventEmitter {
    controller = { ownNodeId: 1, nodes: new Map([[1, { id: 1 }], [5, node]]), beginInclusion: async () => calls.push('inn'), stopInclusion: async () => {}, beginExclusion: async () => calls.push('ut'), stopExclusion: async () => {} };
    async start() { setTimeout(() => this.emit('driver ready'), 5); } async destroy() {}
  }
  const z = await createZwave({ config: { securityKeys: { S0_Legacy: '00'.repeat(16) } }, lib: { Driver, InclusionStrategy: { Default: 0 }, SecurityClass: {} }, log: () => {} });
  assert.equal(z.ready(), false); assert.deepEqual(z.list(), []);
  await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(z.list().map(d => [d.ieee, d.kind, d.state.setpoint]), [['zwave:5', 'termostat', 21]]);
  await z.run({ type: 'zwave_include' }); await z.run({ type: 'setpoint', ieee: 'zwave:5', payload: { value: 23 } });
  assert.deepEqual(calls, ['inn', 23]); await z.close();
});

test('alle valg fra enheten, med grenser, og MQTT uten farlige emner', async () => {
  const { controlsOf, checkValue, mqttCommand, redact } = await import('../../hub/controls.js');
  const list = controlsOf([{ type: 'climate', features: [{ type: 'numeric', property: 'occupied_heating_setpoint', access: 7, value_min: 0, value_max: 45 }, { type: 'enum', property: 'system_mode', access: 7, values: ['off', 'heat'] }] },
    { type: 'lock', features: [{ type: 'binary', property: 'state', access: 7, value_on: 'LOCK', value_off: 'UNLOCK' }] }, { type: 'numeric', property: 'battery', access: 1 }]);
  const by = p => list.find(c => c.p === p);
  assert.equal(list.length, 4);
  assert.equal(checkValue(by('occupied_heating_setpoint'), 22), 22);
  assert.equal(checkValue(by('occupied_heating_setpoint'), 40), undefined);
  assert.equal(checkValue(by('system_mode'), 'cool'), undefined);
  assert.equal(checkValue(by('state'), 'LOCK'), 'LOCK');
  assert.equal(checkValue(by('state'), 'UNLOCK'), undefined);
  assert.equal(checkValue(by('battery'), 1), undefined);
  assert.equal(mqttCommand('zigbee2mqtt/0xaaa/set', '{}').topic, '0xaaa/set');
  assert.ok(mqttCommand('bridge/request/device/configure', '{}'));
  for (const t of ['bridge/request/backup', 'bridge/request/options', 'bridge/request/extension/save', 'bridge/request/converter/save', '#', '$SYS/x/set']) assert.equal(mqttCommand(t, '{}'), null, t);
  assert.equal(mqttCommand('0xaaa/set', '{"state":"UNLOCK"}'), null);
  assert.equal(redact({ a: { network_key: [1, 2] } }).a.network_key, '(skjult)');
});

test('læring anslår oppvarming når termostaten ikke melder den', () => {
  const rows = (setpoint, heating = null) => Array.from({ length: 41 }, (_, i) => ({ at: new Date(Date.UTC(2027, 0, 1, 0, i * 5)), temp: 19 + i * 0.05, setpoint, heating }));
  assert.equal(Math.round(learnRate(rows(23))), 100);
  assert.equal(learnRate(rows(19)), 60);
  assert.equal(learnRate(rows(23, false)), 60);
});

test('Saswell: datapunkt 113 viser om termostaten ber om varme', () => {
  const run = (dp, extra = {}) => { const s = { values: { raw_dp: JSON.stringify({ 113: dp }), ...extra } }; saswellHeating(s); return s.heating; };
  assert.equal(run(3), true);
  assert.equal(run(1), false);
  assert.equal(run(2), undefined);
  assert.equal(run(3, { system_mode: 'off' }), false);
});
