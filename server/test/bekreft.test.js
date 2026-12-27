import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from '../app.js';

test('temperaturen er bekreftet først når termostaten melder den, og gamle målinger lagres ikke', async () => {
  const db = new PGlite();
  await db.exec(fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  const sql = async (q, p = []) => (await db.query(q, p)).rows;
  const app = createApp({ sql, verify: async () => ({ sub: 'kari', email: 'k@x.no' }) });
  await db.exec("insert into homes(name,owner) values('Hytta','kari')");
  await db.query("insert into hubs(id,secret_hash,home_id) select 'CUBE-AAAA-BBBB',$1,id from homes", [crypto.createHash('sha256').update('s'.repeat(32)).digest('hex')]);
  const call = async (path, body, hub) => (await app(new Request('http://x' + path, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
    headers: hub ? { 'x-hub-id': 'CUBE-AAAA-BBBB', authorization: 'Bearer ' + 's'.repeat(32) } : { authorization: 'Bearer t' } }))).json();
  const sync = (setpoint, age, results = []) => call('/hub/sync', { features: [], results, devices: [{ ieee: 'a', kind: 'termostat', state: { temp: 19, setpoint, age } }] }, true);
  const command = async () => (await call('/api/homes')).homes[0].devices[0].command;

  await sync(20, 7200);
  assert.equal((await sql('select * from readings')).length, 0, 'gammel måling');
  await sync(20, 30);
  assert.equal((await sql('select * from readings')).length, 1);
  await call('/api/devices/CUBE-AAAA-BBBB/a/setpoint', { value: 22 });
  const sent = await sync(20, 30);
  assert.deepEqual(await command(), { state: 'venter', value: 22 });
  await sync(20, 30, [{ id: sent.commands[0].id, ok: true }]);
  assert.equal((await command()).state, 'venter', 'sendt er ikke bekreftet');
  await sql("update commands set created = now() - interval '3 minutes'");
  assert.equal((await command()).state, 'ubekreftet');
  await sync(22, 5);
  assert.equal((await sql('select status from commands'))[0].status, 'confirmed');
});
