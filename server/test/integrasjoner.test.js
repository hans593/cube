import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from '../app.js';
import { createVault } from '../integrations.js';

const res = (b, s = 200) => new Response(JSON.stringify(b), { status: s });
const zaptec = async (url, o) => {
  if (url.endsWith('/oauth/token')) return new URLSearchParams(o.body).get('password') === 'riktig' ? res({ access_token: 't' }) : res({}, 400);
  if (url.endsWith('/api/chargers')) return res({ Data: [{ Id: 'c1', Name: 'Garasje' }] });
  return res([{ StateId: -2, ValueAsString: '1' }, { StateId: 710, ValueAsString: '3' }, { StateId: 513, ValueAsString: '7200' }, { StateId: 553, ValueAsString: '4.5' }]);
};

test('integrasjoner: bare eieren, kryptert lagring og kun lesing', async () => {
  const db = new PGlite(); await db.exec(fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  const sql = async (q, p = []) => (await db.query(q, p)).rows;
  const app = createApp({ sql, verify: async t => (t ? { sub: t } : null), fetchFn: zaptec, vault: await createVault('serverhemmelighet') });
  const call = async (user, method, path, body) => {
    const r = await app(new Request('https://x' + path, { method, headers: { authorization: 'Bearer ' + user }, body: body && JSON.stringify(body) }));
    return { status: r.status, body: await r.json() };
  };
  await db.exec("insert into admins values('sjef')");
  const id = (await call('kari', 'POST', '/api/homes', { name: 'Hytta' })).body.id, url = '/api/integrations/' + id;
  const login = password => ({ provider: 'zaptec', username: 'kari@x.no', password });

  assert.equal((await call('per', 'GET', url)).status, 404);
  assert.equal((await call('sjef', 'GET', url)).status, 403);
  assert.equal((await call('kari', 'POST', url, login('feil'))).status, 400);
  assert.equal((await sql('select 1 from integrations')).length, 0);
  assert.equal((await call('kari', 'POST', url, { ...login('riktig'), provider: 'constructor' })).status, 400);
  assert.equal((await call('kari', 'POST', url, login('riktig'))).body.chargers, 1);

  const stored = (await sql('select secret from integrations'))[0].secret;
  assert(!Buffer.from(stored, 'base64').toString().includes('riktig'));
  const got = await call('kari', 'GET', url);
  assert.deepEqual(got.body.items, [{ provider: 'zaptec', error: null, chargers: [{ id: 'c1', name: 'Garasje', online: true, mode: 3, watt: 7200, kwh: 4.5 }] }]);
  assert(!JSON.stringify(got.body).includes('riktig'));
  assert(!JSON.stringify((await sql('select * from audit'))).includes('riktig'));

  for (let i = 0; i < 4; i++) await call('kari', 'POST', url, login('feil'));
  assert.equal((await call('kari', 'POST', url, login('riktig'))).status, 429);
  assert.equal((await call('kari', 'DELETE', url + '/zaptec')).status, 200);
  assert.deepEqual((await call('kari', 'GET', url)).body.items, []);
});
