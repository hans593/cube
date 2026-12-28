import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { createTuya, scanLan, fanControls } from '../../hub/tuya.js';

const file = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tuya-')), 'tuya.json');
const add = { type: 'tuya_add', payload: { id: 'abcdefghij1234567890', key: '0123456789abcdef' } };
const pause = { next: 5, round: 20, data: 15 };
const until = async f => { for (let i = 0; i < 200; i++) { if (f()) return; await new Promise(r => setTimeout(r, 5)); } assert.fail('ventet forgjeves'); };
const fake = (good, finds = true) => class extends EventEmitter {
  constructor(o) { super(); this.device = { version: o.version }; }
  async find() { if (!finds) throw new Error('find() timed out'); }
  async connect() { this.emit('connected'); if (this.device.version === good) this.emit('data', { dps: { 1: true, 16: 21, 24: 19 } }); }
  disconnect() {}
};

test('tuya prøver protokollene til enheten svarer, og husker den', async () => {
  const f = file(), t = await createTuya({ file: f, log: () => {}, TuyAPI: fake('3.5'), pause, scan: async () => ({ own: null, hosts: [] }) });
  await t.run(add);
  await until(() => t.list()[0].state.values.tilkobling === 'Tilkoblet');
  assert.equal(t.list()[0].state.values.protokoll, '3.5');
  assert.equal(t.list()[0].state.temp, 19);
  assert.equal(JSON.parse(fs.readFileSync(f, 'utf8'))[0].found, '3.5');
  t.close();
});

test('tuya sier hvorfor den ikke får kontakt', async () => {
  for (const [lib, text] of [[fake('x'), /lokal nøkkel/], [fake('x', false), /Finner ikke/]]) {
    const t = await createTuya({ file: file(), log: () => {}, TuyAPI: lib, pause, scan: async () => ({ own: '10.0.0.2', hosts: [] }) });
    await t.run(add);
    await until(() => text.test(t.list()[0].state.values.tilkobling));
    t.close();
  }
});

test('tuya søker i nettet når kringkastingen ikke når huben', async () => {
  const f = file();
  class Api extends EventEmitter {
    constructor(o) { super(); this.o = o; this.device = { version: o.version, ip: o.ip }; }
    async find() { throw new Error('find() timed out'); }
    async connect() { this.emit('connected'); if (this.o.ip === '10.0.0.7' && this.o.version === '3.4') this.emit('data', { dps: { 24: 20 } }); }
    disconnect() {}
  }
  const t = await createTuya({ file: f, log: () => {}, TuyAPI: Api, pause, scan: async () => ({ own: '10.0.0.2', hosts: ['10.0.0.5', '10.0.0.7'] }) });
  await t.run(add);
  await until(() => t.list()[0].state.values.tilkobling === 'Tilkoblet');
  const saved = JSON.parse(fs.readFileSync(f, 'utf8'))[0];
  assert.equal(saved.foundIp, '10.0.0.7'); assert.equal(saved.found, '3.4');
  t.close();
});

test('nettsøket tar bare hubens eget nett', async () => {
  const r = await scanLan({ interfaces: { lo: [{ family: 'IPv4', internal: true, address: '127.0.0.1' }], end0: [{ family: 'IPv4', internal: false, address: '192.168.1.10' }] }, probe: async ip => ip.endsWith('.20') });
  assert.deepEqual(r, { own: '192.168.1.10', hosts: ['192.168.1.20'] });
});

test('viftekonvektoren får av/på, modus og viftetrinn', async () => {
  const sent = [];
  class Api extends EventEmitter {
    constructor(o) { super(); this.device = { version: o.version }; }
    async find() {}
    async connect() { this.emit('connected'); this.emit('data', { dps: { 1: true, 2: 'hot', 16: 23, 24: 23, 28: 'auto' } }); }
    async set(x) { sent.push(x); }
    disconnect() {}
  }
  const t = await createTuya({ file: file(), log: () => {}, TuyAPI: Api, pause });
  await t.run(add);
  await until(() => t.list()[0].controls.length === 3);
  const d = t.list()[0], ieee = d.ieee;
  assert.equal(d.kind, 'viftekonvektor');
  assert.deepEqual([d.state.values.av_pa, d.state.values.modus, d.state.values.vifte], ['På', 'Varme', 'Auto']);
  for (const [property, value] of [['av_pa', 'Av'], ['modus', 'Kjøling'], ['vifte', '2']]) await t.run({ type: 'set', ieee, payload: { property, value } });
  assert.deepEqual(sent, [{ dps: 1, set: false }, { dps: 2, set: 'cold' }, { dps: 28, set: 'level2' }]);
  await assert.rejects(t.run({ type: 'set', ieee, payload: { property: 'vifte', value: '9' } }), /ugyldig/);
  t.close();
});

test('vanlig Tuya-termostat får ingen viftevalg', () => {
  assert.deepEqual(fanControls({ 1: true, 16: 21, 24: 20 }).controls, []);
});

test('tuya spør enheten jevnlig, og kobler opp på nytt når den tier', async () => {
  let temp = 23, silent = false, connects = 0;
  class Api extends EventEmitter {
    constructor(o) { super(); this.device = { version: o.version }; }
    async find() {}
    async connect() { connects++; this.emit('connected'); this.emit('data', { dps: { 16: temp, 24: 22 } }); }
    async get() { if (silent) throw new Error('timeout'); return { dps: { 16: temp, 24: 22 } }; }
    disconnect() {}
  }
  const t = await createTuya({ file: file(), log: () => {}, TuyAPI: Api, pause: { ...pause, poll: 5 } });
  await t.run(add);
  await until(() => t.list()[0].state.setpoint === 23);
  temp = 19;
  await until(() => t.list()[0].state.setpoint === 19);
  silent = true;
  await until(() => connects > 1);
  t.close();
});
