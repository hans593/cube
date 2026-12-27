import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from '../app.js';

test('bare ett varsel per utfall, og ingen når huben er tilbake', async () => {
  const db = new PGlite();
  await db.exec(fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  const sql = async (q, p = []) => (await db.query(q, p)).rows;
  const sent = []; const clock = new Date('2026-12-27T12:00:00Z');
  const app = createApp({ sql, verify: async () => null, now: () => clock, mail: async (to, subject) => sent.push([to[0], subject]), emailOf: async id => id + '@x.no' });
  await db.exec("insert into settings(key,value) values('cron','hemmelig'); insert into admins values('sjef'); insert into homes(name,owner) values('Hytta','kari')");
  await db.query("insert into hubs(id,secret_hash,home_id,last_seen) select 'CUBE-AAAA-BBBB','h',id,$1 from homes", ['2026-12-27T11:00:00Z']);
  const cron = async (key = 'hemmelig') => { const r = await app(new Request('http://x/cron/varsel', { method: 'POST', headers: { 'x-cron-key': key }, body: '{}' })); return { status: r.status, ...await r.json() }; };
  assert.equal((await cron('feil')).status, 401);
  assert.equal((await cron()).sent, 1);
  assert.deepEqual(sent.map(s => s[0]), ['kari@x.no', 'sjef@x.no']);
  assert.equal((await cron()).sent, 0, 'ikke på nytt');
  await db.query('update hubs set last_seen=$1', ['2026-12-27T11:59:00Z']);
  assert.equal((await cron()).sent, 0, 'ingen e-post når den er tilbake');
  await db.query('update hubs set last_seen=$1', ['2026-12-27T11:00:00Z']);
  assert.equal((await cron()).sent, 1, 'nytt utfall varsles');
  assert.equal(sent.length, 4);
});
