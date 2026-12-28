import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { createTuya } from '../../hub/tuya.js';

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
  const f = file(), t = await createTuya({ file: f, log: () => {}, TuyAPI: fake('3.5'), pause });
  await t.run(add);
  await until(() => t.list()[0].state.values.tilkobling === 'Tilkoblet');
  assert.equal(t.list()[0].state.values.protokoll, '3.5');
  assert.equal(t.list()[0].state.temp, 19);
  assert.equal(JSON.parse(fs.readFileSync(f, 'utf8'))[0].found, '3.5');
  t.close();
});

test('tuya sier hvorfor den ikke får kontakt', async () => {
  for (const [lib, text] of [[fake('x'), /lokal nøkkel/], [fake('x', false), /Finner ikke/]]) {
    const t = await createTuya({ file: file(), log: () => {}, TuyAPI: lib, pause });
    await t.run(add);
    await until(() => text.test(t.list()[0].state.values.tilkobling));
    t.close();
  }
});
