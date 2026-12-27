// På PC-en: node scripts/sign-release.mjs keygen   (én gang)
//           node scripts/sign-release.mjs 0.2.0    (lager pakke og signatur av hub/)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
const keyFile = process.env.CUBE_RELEASE_KEY || path.join(os.homedir(), '.cube-release.pem'); // aldri i repoet
const arg = process.argv[2];
if (arg === 'keygen') {
  if (fs.existsSync(keyFile)) throw new Error(keyFile + ' finnes allerede');
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  fs.writeFileSync(keyFile, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  fs.writeFileSync('hub/release.pub', publicKey.export({ type: 'spki', format: 'pem' }));
  console.log('Privat nøkkel:', keyFile, '(ta vare på den). Offentlig: hub/release.pub');
} else {
  if (!/^\d+\.\d+\.\d+$/.test(arg || '')) throw new Error('Bruk: keygen eller en versjon som 0.2.0');
  fs.writeFileSync('hub/VERSION', arg + '\n'); fs.mkdirSync('dist', { recursive: true });
  const out = `dist/cube-agent-${arg}.tar.gz`;
  execFileSync('tar', ['-czf', out, '-C', 'hub', 'agent.js', 'tuya.js', 'zwave.js', 'controls.js', 'local.js', 'plan.js', 'converters', 'package.json', 'package-lock.json', 'VERSION']);
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(out)).digest('hex');
  const signature = crypto.sign(null, Buffer.from(arg + '\n' + sha256), fs.readFileSync(keyFile)).toString('base64');
  console.log(JSON.stringify({ version: arg, fil: out, sha256, signature }, null, 2));
}
