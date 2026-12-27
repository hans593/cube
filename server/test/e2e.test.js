// Ende til ende: ekte Postgres (PGlite), ekte MQTT-megler, ekte hubprogram. Zigbee2MQTT etterlignes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import crypto from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { Aedes } from 'aedes';
import mqtt from 'mqtt';
import { createApp } from '../app.js';
import { createAgent, verifyUpdate, classify } from '../../hub/agent.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const climate = extra => ({ type: 'climate', features: [{ name: 'local_temperature', property: 'local_temperature' }, { name: 'current_heating_setpoint', property: 'current_heating_setpoint' }, ...extra] });
const thermostat = { ieee_address: '0xaaa', friendly_name: '0xaaa', type: 'EndDevice', definition: { vendor: 'ENGO', model: 'EONE', description: 'Smart thermostat', exposes: [climate([])] } };

test('hele løpet fra knappetrykk til settpunkt', async t => {
  const db = new PGlite(); await db.exec(fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  const sql = async (q, p = []) => (await db.query(q, p)).rows;
  let clock = Date.now();
  const app = createApp({ sql, verify: async t => (t ? { sub: t } : null), now: () => new Date(clock), outdoor: async () => -4 });
  const call = async (user, method, path, body) => {
    const r = await app(new Request('https://x' + path, { method, headers: { authorization: 'Bearer ' + user }, body: body && JSON.stringify(body) }));
    return { status: r.status, body: await r.json() };
  };

  const broker = await Aedes.createBroker(); const server = net.createServer(broker.handle); await new Promise(r => server.listen(0, r));
  const url = 'mqtt://127.0.0.1:' + server.address().port;
  const z2m = await mqtt.connectAsync(url), agentMqtt = await mqtt.connectAsync(url);
  t.after(async () => { await z2m.endAsync(); await agentMqtt.endAsync(); server.close(); broker.close(); });
  const published = []; z2m.on('message', (topic, p) => published.push([topic, JSON.parse(p)])); await z2m.subscribeAsync(['zigbee2mqtt/+/set', 'zigbee2mqtt/bridge/request/#']);
  await z2m.publishAsync('zigbee2mqtt/bridge/devices', JSON.stringify([{ type: 'Coordinator', ieee_address: '0x0' }, thermostat]), { retain: true });
  await z2m.publishAsync('zigbee2mqtt/0xaaa', JSON.stringify({ local_temperature: 20.5, current_heating_setpoint: 21, battery: 90, running_state: 'heat' }), { retain: true });

  await db.exec("insert into admins values('sjef')");
  assert.equal((await call('kari', 'POST', '/api/admin/enroll-key')).status, 403);
  const enrollKey = (await call('sjef', 'POST', '/api/admin/enroll-key')).body.key;
  const hubId = 'CUBE-12AB-34CD';
  const agent = await createAgent({ config: { server: 'https://x', hubId, secret: 's'.repeat(40), enrollKey, version: '0.1.0' }, mqtt: agentMqtt, log: () => {}, fetchFn: (u, o) => app(new Request(u, o)) });
  await sleep(200);
  await agent.register(); await agent.sync();

  const home = (await call('kari', 'POST', '/api/homes', { name: 'Hytta', lat: 59.9, lon: 10.7 })).body.id;
  const room = (await call('kari', 'POST', '/api/rooms', { homeId: home, name: 'Stue' })).body.id;
  // Uten knappetrykk kan ingen ta huben, selv med riktig ID.
  assert.equal((await call('kari', 'POST', '/api/claim', { homeId: home, hubId })).status, 409);
  agent.pressButton(); await agent.sync();
  clock += 11 * 60000;
  assert.equal((await call('kari', 'POST', '/api/claim', { homeId: home, hubId })).status, 409, 'vinduet er utløpt');
  agent.pressButton(); await agent.sync();
  assert.equal((await call('kari', 'POST', '/api/claim', { homeId: home, hubId })).status, 200);
  await agent.sync();

  let h = (await call('kari', 'GET', '/api/homes')).body.homes[0];
  assert.equal(h.devices[0].kind, 'termostat'); assert.equal(h.devices[0].state.temp, 20.5); assert.equal(h.hubs[0].online, true);
  assert.equal((await sql('select outdoor from readings'))[0].outdoor, -4);

  const dev = `/api/devices/${hubId}/0xaaa`;
  assert.equal((await call('kari', 'PATCH', dev, { name: 'Gulv stue', roomId: room })).status, 200);
  assert.equal((await call('kari', 'POST', dev + '/setpoint', { value: 55 })).status, 400);
  assert.equal((await call('kari', 'POST', dev + '/setpoint', { value: 22.5 })).status, 200);
  assert.equal((await call('kari', 'POST', `/api/hubs/${hubId}/permit-join`)).status, 200);
  await agent.sync(); await sleep(200); await agent.sync();
  assert.deepEqual(published.find(p => p[0] === 'zigbee2mqtt/0xaaa/set')[1], { current_heating_setpoint: 22.5 });
  assert.equal(published.find(p => p[0].endsWith('permit_join'))[1].time, 254);
  assert.deepEqual((await sql('select status from commands order by id')).map(r => r.status), ['done', 'done']);

  // Andre brukere ser ingenting og kan ikke styre.
  assert.equal((await call('ola', 'GET', '/api/homes')).body.homes.length, 0);
  assert.equal((await call('ola', 'POST', dev + '/setpoint', { value: 10 })).status, 404);
  assert.equal((await call('ola', 'GET', '/api/admin/overview')).status, 403);
  assert.equal((await call('', 'GET', '/api/homes')).status, 401);
  // Admin kan overstyre med samtykke, og ikke uten.
  assert.equal((await call('sjef', 'POST', dev + '/setpoint', { value: 19 })).status, 200);
  assert.ok((await sql("select 1 from audit where action='admin-tilgang'")).length);
  await call('kari', 'PATCH', '/api/homes/' + home, { adminAccess: false });
  assert.equal((await call('sjef', 'POST', dev + '/setpoint', { value: 18 })).status, 404);

  // Gamle kommandoer utføres ikke når huben kommer tilbake.
  published.length = 0; await call('kari', 'POST', dev + '/setpoint', { value: 15 });
  await sql("update commands set created=created - interval '1 hour' where status='queued'");
  await agent.sync(); await sleep(100); assert.equal(published.length, 0);

  // Alle valg fra enheten, og MQTT-innsyn for admin.
  published.length = 0;
  assert.equal((await call('kari', 'POST', dev + '/set', { property: 'current_heating_setpoint', value: 99 })).status, 400);
  assert.equal((await call('kari', 'GET', '/api/hubs/' + hubId + '/console')).status, 403);
  await db.exec("insert into admins values('kari')");
  assert.equal((await call('kari', 'GET', '/api/hubs/' + hubId + '/console')).status, 200);
  await agent.sync(); await agent.sync();
  const con = (await call('kari', 'GET', '/api/hubs/' + hubId + '/console')).body.console;
  assert.ok(con.messages.some(m => m.topic === '0xaaa'));
  await z2m.publishAsync('zigbee2mqtt/bridge/response/networkmap', JSON.stringify({ status: 'ok', data: { value: { links: [{ source: { ieeeAddr: '0xaaa' }, target: { ieeeAddr: '0x0' }, linkquality: 99 }] } } }));
  await sleep(100); await agent.sync();
  assert.equal((await call('kari', 'GET', '/api/hubs/' + hubId + '/console')).body.console.map.links[0].lqi, 99);
  assert.equal((await call('kari', 'POST', '/api/hubs/' + hubId + '/mqtt', { topic: '0xaaa/set', payload: '{"x":1}' })).status, 200);
  await agent.sync(); await sleep(100);
  assert.deepEqual(published.at(-1), ['zigbee2mqtt/0xaaa/set', { x: 1 }]);

  // Forslag (klargjort for Claude) utføres først når eieren godkjenner.
  await sql("insert into suggestions(hub_id,ieee,value,reason) values($1,'0xaaa',20,'test')", [hubId]);
  const s = (await call('kari', 'GET', '/api/suggestions')).body.suggestions[0];
  assert.equal((await call('kari', 'POST', '/api/suggestions/' + s.id, { approve: true })).status, 200);

  // Fjernet hub mister målinger og kommandoer.
  assert.equal((await call('kari', 'DELETE', '/api/hubs/' + hubId)).status, 200);
  assert.equal((await sql('select count(*)::int n from readings'))[0].n, 0);
  assert.deepEqual((await agent.sync()).commands, []);
  // Hjem med hub kan ikke slettes; tomt hjem kan bare slettes av eieren.
  const extra = (await call('kari', 'POST', '/api/homes', { name: 'Ekstra' })).body.id;
  assert.equal((await call('ola', 'DELETE', '/api/homes/' + extra)).status, 404);
  assert.equal((await call('kari', 'DELETE', '/api/homes/' + extra)).status, 200);
  // En annen hub kan ikke overta ID-en.
  const r = await app(new Request('https://x/hub/register', { method: 'POST', headers: { 'x-hub-id': hubId, authorization: 'Bearer ' + 'z'.repeat(40) }, body: '{}' }));
  assert.equal(r.status, 409);
});

test('oppdatering må være signert for riktig versjon', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const buf = Buffer.from('pakke'), sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  const u = { version: '0.2.0', sha256, signature: crypto.sign(null, Buffer.from('0.2.0\n' + sha256), privateKey).toString('base64') };
  const pem = publicKey.export({ type: 'spki', format: 'pem' });
  assert.equal(verifyUpdate(buf, u, pem), true);
  assert.equal(verifyUpdate(Buffer.from('annet'), u, pem), false);
  assert.equal(verifyUpdate(buf, { ...u, version: '0.3.0' }, pem), false);
  assert.equal(verifyUpdate(buf, { ...u, version: '../x' }, pem), false);
});

test('enhetstype gjettes', () => {
  assert.equal(classify({ type: 'Router', definition: { description: 'Range extender', exposes: [] } }), 'repeater');
  assert.equal(classify({ type: 'Router', definition: { description: 'Control box for underfloor heating system', exposes: [] } }), 'styringsenhet');
  assert.equal(classify({ type: 'EndDevice', definition: { description: 'Fan coil thermostat', exposes: [climate([{ name: 'fan_mode' }])] } }), 'viftekonvektor');
  assert.equal(classify(thermostat), 'termostat');
});
