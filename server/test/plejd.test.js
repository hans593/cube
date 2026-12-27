import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from '../app.js';
import { createVault } from '../integrations.js';
import { read, setTemperature, publish, decodeState } from '../plejd.js';

// «på,nivå» for modus 7, settemperatur 22 og 21 grader nå.
const level = (mode, target, current) => { const w = (mode << 14) | ((target + 10) << 6) | (current + 10); return `${w >> 16},${((w & 0xff) << 8) | ((w >> 8) & 0xff)}`; };
const site = { gateways: [{ deviceId: 'G', resourceSetId: 'R1' }], plejdMesh: { cryptoKey: 'hemmelig' },
  devices: [{ deviceId: 'A', title: 'Stue', outputType: 'THERMOSTAT' }, { deviceId: 'L', title: 'Lys', outputType: 'LIGHT' }],
  outputAddress: { A: { 0: 12 } }, plejdDevices: [] };
const reply = body => new Response(JSON.stringify(body));
const fetchFn = async (url, o) => url.endsWith('login') ? (JSON.parse(o.body).password === 'ok' ? reply({ sessionToken: 't' }) : new Response('{"code":101}', { status: 404 }))
  : reply({ result: url.endsWith('getSiteList') ? [{ site: { siteId: 'S', title: 'Hytta' } }] : [site] });
function gateway(sent) {
  let target = 22;
  return () => {
    const on = {};
    const emit = inner => on.message(JSON.stringify({ data: btoa(JSON.stringify(inner)) }));
    queueMicrotask(() => on.open());
    return { on: (e, f) => (on[e] = f), close() {}, send(text) {
      const m = JSON.parse(text); if (m.op !== 'publish') return;
      const inner = JSON.parse(atob(m.data));
      if (inner.controlType) return emit({ controlType: 'MeshStateReply', 12: level(7, target, 21) });
      const p = Uint8Array.from(atob(inner.raw), c => c.charCodeAt(0)); sent.push([inner.index, ...p.slice(0, 4 + p[3])]);
      if (p[1] === 0x5c) target = (p[4] | (p[5] << 8)) / 10;
      if (p[1] === 0x5b) { const v = p[4] === 0 ? 264 : 213; emit({ index: inner.index, raw: btoa(String.fromCharCode(3, 0x5b, 0x04, 3, p[4], v & 0xff, v >> 8, ...Array(16).fill(0))) }); }
    } };
  };
}

test('leser gulv- og romføler og stiller temperaturen', async () => {
  const sent = [], opts = { connect: gateway(sent), gap: 1 }, login = { username: 'A@x.no', password: 'ok' };
  assert.deepEqual(decodeState(level(7, 22, 21)), { mode: 7, target: 22, current: 21 });
  const [t, ...rest] = await read(login, fetchFn, opts);
  assert.equal(rest.length, 0);
  assert.equal(t.text, 'Gulv 26,4 °C · Rom 21,3 °C · Satt til 22 °C · Normal');
  assert.ok(sent.every(s => s[2] === 0x5b), 'lesing sender ingen endringer');
  await setTemperature(login, fetchFn, opts, t.id, 24);
  assert.deepEqual(sent.at(-1), [12, 0x10, 0x5c, 0x04, 2, 240, 0]);
  await assert.rejects(setTemperature(login, fetchFn, opts, t.id, 35), /mellom/);
  await assert.rejects(read({ ...login, password: 'feil' }, fetchFn, opts), e => e.denied);
  assert.equal(publish(12, 0x045b, 2, [0]).topic[0], 'mesh.in');
});

test('temperaturene logges hvert kvarter og vises bare for eieren', async () => {
  const db = new PGlite(); await db.exec(fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  let clock = Date.parse('2026-12-27T20:00:00Z');
  const app = createApp({ sql: async (q, p = []) => (await db.query(q, p)).rows, verify: async t => ({ sub: t }), fetchFn, connect: gateway([]), vault: await createVault('x'), now: () => new Date(clock) });
  const call = async (user, method, path, body, headers = {}) => { const r = await app(new Request('https://x' + path, { method, headers: { authorization: 'Bearer ' + user, ...headers }, body: body && JSON.stringify(body) })); return { status: r.status, body: await r.json() }; };
  await db.exec("insert into settings values('cron','k')");
  const id = (await call('kari', 'POST', '/api/homes', { name: 'Hytta' })).body.id, url = `/api/integrations/${id}`;
  assert.equal((await call('kari', 'POST', url, { provider: 'plejd', fields: { username: 'a@x.no', password: 'ok' } })).status, 200);
  const tick = () => call('', 'POST', '/cron/varsel', {}, { 'x-cron-key': 'k' });
  await tick(); clock += 300000; await tick(); clock += 600000; await tick();
  const rows = (await call('kari', 'GET', url + '/plejd/history')).body.rows;
  assert.equal(rows.length, 2);
  assert.equal(Math.round(rows[0].floor * 10), 264);
  assert.equal((await call('per', 'GET', url + '/plejd/history')).status >= 400, true);
  const room = (await call('kari', 'POST', '/api/rooms', { homeId: id, name: 'Bad' })).body.id, device = rows[0].device;
  assert.equal((await call('kari', 'POST', url + '/plejd', { device, roomId: room })).status, 200);
  assert.equal((await call('kari', 'GET', url)).body.items[0].devices[0].roomId, room);
  assert.equal((await call('kari', 'POST', url + '/plejd', { device, roomId: 999 })).status, 404);
  await call('kari', 'POST', url + '/plejd', { device, name: 'Plejd bad' });
  await call('kari', 'DELETE', '/api/rooms/' + room);
  assert.equal((await call('kari', 'GET', url)).body.items[0].devices[0].name, 'Plejd bad');
  assert.equal((await call('kari', 'GET', url)).body.items[0].devices[0].roomId, null);
});
