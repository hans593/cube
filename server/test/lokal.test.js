import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from '../app.js';
import { createScheduler } from '../../hub/local.js';

const plan = { on: true, from: '07:00', to: '22:00', comfort: 22, eco: 18 };
const dev = (setpoint, temp = 22) => [{ ieee: 'a', state: { temp, setpoint } }];

test('huben følger planen uten server, sender på nytt, og rører ikke manuelle endringer', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cube-')), 'plans.json');
  let time = new Date('2027-01-10T12:00:00+01:00'); const sent = [];
  const make = boot => createScheduler({ file, bootId: boot, synced: () => false, now: () => time, apply: async (i, v) => sent.push(v) });
  let s = make('1');
  s.update([{ ieee: 'a', plan, rate: 60, state: null }], -5);
  await s.tick(dev(18)); assert.deepEqual(sent, [22]);
  time = new Date(+time + 6 * 60000);
  await s.tick(dev(18)); assert.deepEqual(sent, [22, 22], 'ingen respons: send på nytt');
  await s.tick(dev(22));
  await s.tick(dev(20)); assert.deepEqual(sent, [22, 22], 'manuell endring får stå');
  time = new Date('2027-01-10T23:00:00+01:00');
  s = make('1'); // programmet startet på nytt, uten nett
  await s.tick(dev(20)); assert.deepEqual(sent, [22, 22, 18]);
  time = new Date('2027-01-11T12:00:00+01:00');
  s = make('2'); // strømbrudd uten nett: klokka er ikke bekreftet
  await s.tick(dev(18)); assert.equal(sent.length, 3);
  s.clear(); s.update([], null); await s.tick(dev(18)); assert.equal(sent.length, 3);
});

test('server sender planene til huber som kjører dem selv, og utfører dem ikke selv', async () => {
  const db = new PGlite();
  await db.exec(fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  const sql = async (q, p = []) => (await db.query(q, p)).rows;
  const app = createApp({ sql, verify: async () => ({ sub: 'kari' }) });
  await db.exec("insert into homes(name,owner) values('Hytta','kari')");
  const secret = 's'.repeat(32);
  await db.query("insert into hubs(id,secret_hash,home_id) select 'CUBE-AAAA-BBBB',$1,id from homes", [crypto.createHash('sha256').update(secret).digest('hex')]);
  const call = async (p, body, headers) => (await app(new Request('http://x' + p, { method: 'POST', body: JSON.stringify(body), headers }))).json();
  const sync = features => call('/hub/sync', { features, devices: [{ ieee: 'a', kind: 'termostat', state: { temp: 19, setpoint: 20 } }] }, { 'x-hub-id': 'CUBE-AAAA-BBBB', authorization: 'Bearer ' + secret });
  await sync(['plans']);
  await call('/api/devices/CUBE-AAAA-BBBB/a/plan', plan, { authorization: 'Bearer t' });
  const res = await sync(['plans']);
  assert.equal(res.commands.length, 0);
  assert.equal(res.plans[0].plan.comfort, 22);
  assert.equal(res.plans[0].rate, 60);
  const old = await sync([]);
  assert.equal(old.plans, undefined);
  assert.equal(old.commands[0].type, 'setpoint');
});

test('alt huben importerer er med i oppdateringen og installasjonen', () => {
  const read = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
  const sign = read('scripts/sign-release.mjs'), install = read('hub/install.sh');
  for (const f of ['agent.js', 'local.js', 'plan.js', 'tuya.js', 'zwave.js', 'controls.js'])
    for (const [, name] of read('hub/' + f).matchAll(/(?:from |import\()'\.\/([\w-]+\.js)'/g)) {
      assert.ok(sign.includes(`'${name}'`), name + ' mangler i oppdateringen');
      assert.match(install, new RegExp(`[{,]${name}[,}]`), name + ' mangler i install.sh');
    }
});
