// Z-Wave med brikken i huben (/dev/ttyS1, fastvaren fra fabrikken). IKKE testet mot ekte utstyr.
// Denne fila flasher aldri radioen: brikken kan ikke repareres hvis det går galt.
// Slås på med «cube-zwave» på huben, som lager /etc/cube/zwave.json med egne nøkler.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const SETPOINT = { commandClass: 67, property: 'setpoint', propertyKey: 1 }; // Thermostat Setpoint, Heating
const TEMP = { commandClass: 49, property: 'Air temperature' };
const BATTERY = { commandClass: 128, property: 'level' };

export function zwaveSummary(node) {
  const get = id => { const v = node.getValue(id); return typeof v === 'number' ? v : undefined; };
  const setpoint = get(SETPOINT), temp = get(TEMP);
  return { ieee: 'zwave:' + node.id, protocol: 'zwave', vendor: node.deviceConfig?.manufacturer, model: node.deviceConfig?.label,
    kind: setpoint !== undefined ? 'termostat' : node.isRoutingEndDevice === false && !node.isSleeping && temp === undefined ? 'repeater' : 'annet',
    state: { temp, setpoint, battery: get(BATTERY) } };
}

// Gjør en hub som allerede er satt opp klar for Z-Wave, så det kan sendes som fjernoppdatering:
// lager egne nøkler og gir brikken strøm fra neste omstart. Selve brikken flashes aldri.
export function prepareZwave({ dir, envFile = '/boot/armbianEnv.txt', port = '/dev/ttyS1', log = console.log }) {
  const file = path.join(dir, 'zwave.json');
  if (!fs.existsSync(envFile)) return;
  const env = fs.readFileSync(envFile, 'utf8');
  if (!/^overlays=.*zgm130s-power-on/m.test(env) && /^overlays=/m.test(env)) {
    // Skrives til en ny fil og byttes inn, så oppstartsfila aldri blir halvskrevet.
    fs.writeFileSync(envFile + '.cube', env.replace(/^overlays=.*$/m, '$& zgm130s-power-on'));
    fs.renameSync(envFile + '.cube', envFile);
    log('Z-Wave: brikken får strøm etter neste omstart');
  }
  if (!fs.existsSync(file) && fs.existsSync(port)) {
    const k = () => crypto.randomBytes(16).toString('hex');
    const securityKeys = { S2_Unauthenticated: k(), S2_Authenticated: k(), S2_AccessControl: k(), S0_Legacy: k() };
    fs.writeFileSync(file, JSON.stringify({ port, securityKeys }) + '\n', { mode: 0o600 });
  }
}

// Brikken kan selv lage «virtuelle noder» (repeater-klasse 0x0F, undertype 0x02). Det er ikke fysiske enheter.
export const isVirtual = n => n.deviceClass?.generic?.key === 0x0f && n.deviceClass?.specific?.key === 0x02;

export async function createZwave({ config, log = console.log, lib }) {
  const z = lib || (await import('zwave-js'));
  const keys = Object.fromEntries(Object.entries(config.securityKeys || {}).map(([k, v]) => [k, Buffer.from(v, 'hex')]));
  const driver = new z.Driver(config.port || '/dev/ttyS1', {
    securityKeys: keys, storage: { cacheDir: config.cacheDir || '/var/lib/cube-zwave' },
    features: { softReset: false }, logConfig: { enabled: false },
  });
  let ready = false;
  driver.on('error', e => log('Z-Wave: ' + e.message));
  driver.once('driver ready', () => { driver.controller.once?.('all nodes ready', () => {}); ready = true; log('Z-Wave er klar'); });
  driver.start().catch(e => log('Z-Wave startet ikke: ' + e.message));

  const nodes = () => [...driver.controller.nodes.values()].filter(n => n.id !== driver.controller.ownNodeId && !isVirtual(n));
  // Bare S2 uten PIN-kode (og usikret), så ingen må taste inn koder.
  const userCallbacks = {
    grantSecurityClasses: async req => ({ securityClasses: req.securityClasses.filter(c => c === z.SecurityClass?.S2_Unauthenticated), clientSideAuth: false }),
    validateDSKAndEnterPIN: async () => false, abort: () => {},
  };
  let timer;
  const window = async (start, stop) => {
    if (!ready) throw new Error('Z-Wave er ikke klar');
    clearTimeout(timer); await start();
    timer = setTimeout(() => stop().catch(() => {}), 120000);
  };

  return {
    prefix: 'zwave:',
    handles: c => c.type === 'zwave_include' || c.type === 'zwave_exclude' || c.ieee?.startsWith('zwave:'),
    ready: () => ready,
    list: () => (ready ? nodes().map(zwaveSummary) : []),
    async run(c) {
      const ctl = driver.controller;
      if (c.type === 'zwave_include') return window(() => ctl.beginInclusion({ strategy: z.InclusionStrategy.Default, userCallbacks }), () => ctl.stopInclusion());
      // Fjerning må bekreftes på selve enheten (trykk på knappen der).
      if (c.type === 'zwave_exclude' || c.type === 'remove') return window(() => ctl.beginExclusion(), () => ctl.stopExclusion());
      const node = ctl.nodes.get(Number(c.ieee.slice(6)));
      if (!node) throw new Error('ukjent enhet');
      if (c.type === 'setpoint') {
        const v = c.payload.value;
        if (!(v >= 5 && v <= 30) || node.getValue(SETPOINT) === undefined) throw new Error('kan ikke sette temperatur');
        return node.setValue(SETPOINT, v);
      }
      throw new Error('ukjent kommando');
    },
    async close() { clearTimeout(timer); await driver.destroy(); },
  };
}
