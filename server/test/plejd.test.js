import { test } from 'node:test';
import assert from 'node:assert/strict';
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
