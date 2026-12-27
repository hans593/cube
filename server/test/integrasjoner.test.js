import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from '../app.js';
import { createVault, PROVIDERS } from '../integrations.js';

const res = (b, s = 200) => new Response(JSON.stringify(b), { status: s });
const zaptec = async (url, o) => {
  if (url.includes('tibber')) return res(o.headers.authorization === 'Bearer riktig' ? { data: { viewer: { homes: [{ id: 't1', appNickname: 'Hytta', consumption: { nodes: [{ consumption: 1.5 }, { consumption: 2 }, { consumption: null }] }, currentSubscription: { priceInfo: { current: { total: 0.5 } } } }] } } } : { errors: [{}] });
  if (url.includes('husqvarna')) return res({ access_token: 'g' });
  if (url.endsWith('/v1/locations')) return res({ data: [{ id: 'l1' }] });
  if (url.includes('/v1/locations/')) return res({ included: [
    { id: 'd1', type: 'COMMON', attributes: { name: { value: 'Bed' }, rfLinkState: { value: 'ONLINE' } } },
    { id: 'd1', type: 'SENSOR', attributes: { soilHumidity: { value: 40 }, soilTemperature: { value: 3 } } }] });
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
  const login = password => ({ provider: 'zaptec', fields: { username: 'kari@x.no', password } });

  assert.equal((await call('per', 'GET', url)).status, 404);
  assert.equal((await call('sjef', 'GET', url)).status, 403);
  assert.equal((await call('kari', 'POST', url, login('feil'))).status, 400);
  assert.equal((await sql('select 1 from integrations')).length, 0);
  assert.equal((await call('kari', 'POST', url, { ...login('riktig'), provider: 'constructor' })).status, 400);
  assert.equal((await call('kari', 'POST', url, login('riktig'))).body.devices, 1);

  const stored = (await sql('select secret from integrations'))[0].secret;
  assert(!Buffer.from(stored, 'base64').toString().includes('riktig'));
  const got = await call('kari', 'GET', url);
  assert.deepEqual(got.body.items, [{ provider: 'zaptec', error: null, devices: [{ id: 'c1', name: 'Garasje', text: 'Lader · 7,2 kW · 4,5 kWh', actions: [{ value: 'pause', label: 'Pause lading' }], roomId: null }] }]);
  assert(!JSON.stringify(got.body).includes('riktig'));
  assert(!JSON.stringify((await sql('select * from audit'))).includes('riktig'));

  assert.equal((await call('kari', 'POST', url, { provider: 'tibber', fields: {} })).status, 400);
  assert.equal((await call('kari', 'POST', url, { provider: 'tibber', fields: { token: 'riktig' } })).status, 200);
  assert.equal((await call('kari', 'POST', url, { provider: 'gardena', fields: { clientId: 'a', clientSecret: 'b' } })).status, 200);
  const all = Object.fromEntries((await call('kari', 'GET', url)).body.items.map(i => [i.provider, i.devices[0].text]));
  assert.equal(all.tibber, '3,5 kWh siste 24 t · 0,5 kr/kWh nå');
  assert.equal(all.gardena, 'Jordfukt 40 % · 3 °C');
  await call('kari', 'DELETE', url + '/tibber'); await call('kari', 'DELETE', url + '/gardena');

  for (let i = 0; i < 4; i++) await call('kari', 'POST', url, login('feil'));
  assert.equal((await call('kari', 'POST', url, login('riktig'))).status, 429);
  assert.equal((await call('kari', 'DELETE', url + '/zaptec')).status, 200);
  assert.deepEqual((await call('kari', 'GET', url)).body.items, []);
});

test('Zaptec: pause sendes bare når laderen lader', async () => {
  const sent = [], login = { username: 'a', password: 'riktig' };
  const spy = async (url, o) => (url.includes('sendCommand') ? (sent.push(url.split('/').pop()), res({})) : zaptec(url, o));
  assert.equal((await PROVIDERS.zaptec.read(login, spy))[0].actions[0].value, 'pause');
  await PROVIDERS.zaptec.control(login, spy, {}, 'c1', 'pause');
  await assert.rejects(PROVIDERS.zaptec.control(login, spy, {}, 'c1', 'resume'), /endret status/);
  await assert.rejects(PROVIDERS.zaptec.control(login, spy, {}, 'annen', 'pause'), /Fant ikke/);
  assert.deepEqual(sent, ['506']);
});

test('Zaptec: godkjenning bare for admin og bare når laderen venter', async () => {
  const sent = [], res = body => ({ ok: true, status: 200, json: async () => body });
  const fake = async url => {
    if (url.includes('authorizecharge')) { sent.push(url.split('/api/')[1]); return res({}); }
    if (url.includes('/state')) return res([{ StateId: -2, ValueAsString: '1' }, { StateId: 710, ValueAsString: '2' }]);
    if (url.includes('/api/chargers')) return res({ Data: [{ Id: 'c1', Name: 'Garasje', IsAuthorizationRequired: true }] });
    return res({ access_token: 't' });
  };
  const login = { username: 'a', password: 'b' }, z = PROVIDERS.zaptec;
  assert.equal((await z.read(login, fake, {}))[0].actions, undefined);
  assert.equal((await z.read(login, fake, { admin: true }))[0].actions[0].value, 'authorize');
  await assert.rejects(z.control(login, fake, {}, 'c1', 'authorize'), /venter ikke/);
  await z.control(login, fake, { admin: true }, 'c1', 'authorize');
  assert.deepEqual(sent, ['chargers/c1/authorizecharge']);
});
