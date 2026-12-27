import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepareZwave } from '../../hub/zwave.js';

test('Z-Wave klargjøres én gang, uten å ødelegge oppstartsfila', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zw-')), envFile = path.join(dir, 'env'), port = path.join(dir, 'tty');
  fs.writeFileSync(envFile, 'verbosity=1\noverlays=efr32mg12-power-on\nrootdev=UUID=x\n'); fs.writeFileSync(port, '');
  const run = () => prepareZwave({ dir, envFile, port, log() {} });
  run(); const keys = fs.readFileSync(path.join(dir, 'zwave.json'), 'utf8'); run();
  assert.equal(fs.readFileSync(envFile, 'utf8'), 'verbosity=1\noverlays=efr32mg12-power-on zgm130s-power-on\nrootdev=UUID=x\n');
  assert.equal(fs.readFileSync(path.join(dir, 'zwave.json'), 'utf8'), keys);
  assert.equal(JSON.parse(keys).securityKeys.S0_Legacy.length, 32);
  fs.rmSync(dir, { recursive: true });
});
