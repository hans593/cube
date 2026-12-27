import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from '../app.js';
import { createAgent } from '../../hub/agent.js';

test('fjernet hub tømmer seg før den kan legges til på nytt', async () => {
  const db = new PGlite();
  await db.exec(fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  const sql = async (q, p = []) => (await db.query(q, p)).rows;
  const app = createApp({ sql, verify: async t => ({ sub: t }) });
  const call = async (method, p, body) => { const r = await app(new Request('http://x' + p, { method, headers: { authorization: 'Bearer kari' }, body: body && JSON.stringify(body) })); return { status: r.status, body: await r.json() }; };
  await db.exec("insert into admins values('sjef')");
  const enroll = (await (await app(new Request('http://x/api/admin/enroll-key', { method: 'POST', headers: { authorization: 'Bearer sjef' } }))).json()).key;

  const mqtt = new EventEmitter(); const sent = [];
  mqtt.subscribeAsync = async () => {}; mqtt.publishAsync = async (t, m) => sent.push([t, JSON.parse(m)]);
  const resetFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'r-')), 'reset'), id = 'CUBE-12AB-34CD';
  const agent = await createAgent({ config: { server: 'http://x', hubId: id, secret: 's'.repeat(40), enrollKey: enroll, version: '0.6.0', resetFile }, mqtt, log() {}, fetchFn: (u, o) => app(new Request(u, o)) });
  const list = d => mqtt.emit('message', 'zigbee2mqtt/bridge/devices', Buffer.from(JSON.stringify(d)));
  list([{ ieee_address: '0x1', friendly_name: '0x1', type: 'EndDevice' }]);
  await agent.register(); agent.pressButton(); await agent.sync();
  const home = (await call('POST', '/api/homes', { name: 'H' })).body.id;
  assert.equal((await call('POST', '/api/claim', { homeId: home, hubId: id })).status, 200);
  await agent.sync();
  assert.equal((await call('DELETE', '/api/hubs/' + id)).status, 200);

  await agent.sync();
  assert.deepEqual(sent.at(-1), ['zigbee2mqtt/bridge/request/device/remove', { id: '0x1', force: false }]);
  assert.ok(fs.existsSync(resetFile));
  agent.pressButton(); await agent.sync();
  assert.equal((await call('POST', '/api/claim', { homeId: home, hubId: id })).status, 409, 'ikke før den er tom');
  list([]);
  await agent.sync();
  assert.equal(fs.existsSync(resetFile), false);
  assert.equal((await sql('select reset from hubs'))[0].reset, false);
  assert.equal((await sql('select count(*)::int n from devices'))[0].n, 0);
  agent.pressButton(); await agent.sync();
  assert.equal((await call('POST', '/api/claim', { homeId: home, hubId: id })).status, 200);
});
