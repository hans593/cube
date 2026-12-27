import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from '../app.js';

test('hub med trykket knapp vises bare for samme nett', async () => {
  const db = new PGlite();
  await db.exec(fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  const app = createApp({ sql: async (q, p = []) => (await db.query(q, p)).rows, verify: async () => ({ sub: 'u' }) });
  const secret = 's'.repeat(32), hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret)))].map(b => b.toString(16).padStart(2, '0')).join('');
  await db.query('insert into hubs(id,secret_hash) values($1,$2)', ['CUBE-AAAA-BBBB', hash]);
  await app(new Request('http://x/hub/sync', { method: 'POST', headers: { 'x-hub-id': 'CUBE-AAAA-BBBB', authorization: 'Bearer ' + secret, 'x-forwarded-for': '2001:db8:1:2::10' }, body: JSON.stringify({ button: true }) }));
  const near = async ip => (await (await app(new Request('http://x/api/nearby', { headers: { authorization: 'Bearer t', 'x-forwarded-for': ip } }))).json()).hubs;
  assert.deepEqual(await near('2001:db8:1:2:abcd::1'), ['CUBE-AAAA-BBBB']);
  assert.deepEqual(await near('2001:db8:1:3::1'), []);
  assert.deepEqual(await near('203.0.113.5'), []);
});
