// Demo uten server: alt ligger i minnet og forsvinner når siden lastes på nytt.
let n = 100;
const dev = (ieee, name, kind, roomId, state, model) => ({ ieee, hubId: 'CUBE-DEMO-0001', name, kind, autoKind: kind, roomId, state, model, vendor: 'ENGO', protocol: 'zigbee' });
const db = {
  homes: [{ id: 1, name: 'Demohjem', mine: true, admin_access: true, outdoor: -3,
    rooms: [{ id: 1, name: 'Stue' }, { id: 2, name: 'Bad' }],
    hubs: [{ id: 'CUBE-DEMO-0001', online: true, version: '0.1.0', features: ['mqtt', 'tuya', 'zwave'] }],
    devices: [
      dev('d1', 'Gulv stue', 'termostat', 1, { temp: 20.8, setpoint: 21.5, heating: true, battery: 100 }, 'EONE'),
      dev('d2', 'Gulv bad', 'termostat', 2, { temp: 23.9, setpoint: 24, heating: false, battery: 72 }, 'EONE'),
      dev('d3', 'Vifte stue', 'viftekonvektor', 1, { temp: 21.1, setpoint: 21, heating: false }, 'FC600'),
      dev('d4', 'Repeater gang', 'repeater', null, { link: 180 }, 'Repeater'),
    ] }],
  releases: [{ version: '0.1.0' }], log: [],
};
db.homes[0].devices[0].controls = [
  { p: 'system_mode', name: 'System mode', type: 'enum', access: 7, values: ['off', 'heat'] },
  { p: 'local_temperature_calibration', name: 'Local temperature calibration', type: 'numeric', access: 7, min: -5, max: 5, step: 0.5, unit: '°C', cat: 'config' },
  { p: 'child_lock', name: 'Child lock', type: 'binary', access: 7, on: 'LOCK', off: 'UNLOCK', cat: 'config' },
  { p: 'local_temperature', name: 'Local temperature', type: 'numeric', access: 5, unit: '°C' },
];
db.homes[0].devices[0].state.net = { type: 'EndDevice', address: 4660, power: 'Battery', firmware: '1.0', modelId: 'EONE-BATB', maker: 'ENGO', interview: true, supported: true, lastSeen: new Date().toISOString() };
db.homes[0].devices[0].state.values = { system_mode: 'heat', humidity: 55, local_temperature_calibration: 0, child_lock: 'UNLOCK', local_temperature: 20.8, linkquality: 140 };
const fail = m => { throw new Error(m); };
export async function demo(method, path, body = {}) {
  const p = path.split('/').filter(Boolean).slice(1), [a, b, c, d] = p;
  const home = id => db.homes.find(h => h.id === Number(id)) || fail('Fant ikke hjemmet');
  const owner = hubId => db.homes.find(h => h.hubs.some(x => x.id === hubId)) || fail('Fant ikke huben');
  const log = action => db.log.unshift({ id: ++n, action, at: new Date().toISOString() });
  const copy = x => JSON.parse(JSON.stringify(x));
  if (a === 'hubs' && c === 'console') return { console: { info: { version: '2.14.4', coordinator: 'EmberZNet', channel: 11, permit_join: false, ieee: 'hub', revision: '7.4.4', pan: 6754 }, map: { t: Date.now(), links: [{ from: 'd1', to: 'hub', lqi: 140 }] }, messages: [{ t: Date.now(), topic: 'd1', payload: '{"local_temperature":20.8,"linkquality":140}' }] } };
  if (a === 'hubs' && c === 'mqtt') return { ok: true };
  if (a === 'devices' && d === 'set') { owner(b).devices.find(y => y.ieee === c).state.values[body.property] = body.value; return { ok: true }; }
  if (a === 'suggestions') return method === 'GET' ? { suggestions: [] } : { ok: true };
  if (a === 'devices' && d === 'plan') { const x = owner(b).devices.find(y => y.ieee === c); x.plan = body; return { ok: true }; }
  if (a === 'nearby') return { hubs: db.homes.some(h => h.hubs.some(x => x.id === 'CUBE-12AB-34CD')) ? [] : ['CUBE-12AB-34CD'] };
  if (a === 'integrations') {
    const h = home(b);
    if (d === 'history') return { rows: [] };
    if (method === 'POST') h.integ = true;
    if (method === 'DELETE') h.integ = false;
    return method === 'GET' ? { items: h.integ ? [{ provider: 'zaptec', error: null, devices: [{ id: 'c1', name: 'Garasje', text: 'Lader · 7,2 kW · 4,5 kWh' }] }] : [] } : { ok: true };
  }
  if (a === 'me') return { email: 'demo', admin: true };
  if (a === 'homes' && method === 'GET') return copy({ homes: db.homes });
  if (a === 'homes' && method === 'POST') { db.homes.push({ id: ++n, name: body.name, mine: true, admin_access: true, rooms: [], hubs: [], devices: [] }); return { id: n }; }
  if (a === 'homes' && method === 'PATCH') Object.assign(home(b), body.adminAccess !== undefined ? { admin_access: body.adminAccess } : body.lat === undefined ? { scene: body.scene } : { lat: body.lat, lon: body.lon, ...(body.scene && { scene: body.scene }) });
  if (a === 'homes' && method === 'DELETE') db.homes = db.homes.filter(h => h.id !== Number(b));
  if (a === 'rooms' && method === 'POST') home(body.homeId).rooms.push({ id: ++n, name: body.name });
  if (a === 'rooms' && method === 'DELETE') for (const h of db.homes) { h.rooms = h.rooms.filter(r => r.id !== Number(b)); h.devices.forEach(x => { if (x.roomId === Number(b)) x.roomId = null; }); }
  if (a === 'claim') {
    const id = body.hubId.toUpperCase();
    if (!/^CUBE-[0-9A-F]{4}-[0-9A-F]{4}$/.test(id) || db.homes.some(h => h.hubs.some(x => x.id === id))) fail('Fikk ikke lagt til. Sjekk ID, trykk på knappen på huben og prøv igjen. (Demo: prøv CUBE-12AB-34CD)');
    home(body.homeId).hubs.push({ id, online: true, version: '0.1.0' }); log('hub-lagt-til');
  }
  if (a === 'hubs' && method === 'DELETE') { const h = owner(b); h.hubs = h.hubs.filter(x => x.id !== b); h.devices = h.devices.filter(x => x.hubId !== b); log('hub-fjernet'); }
  if (a === 'hubs' && c === 'permit-join') {
    const h = owner(b); log('paring-startet');
    setTimeout(() => h.devices.push({ ...dev('d' + ++n, 'Ny termostat', 'termostat', null, { temp: 19.5, setpoint: 20, battery: 100 }, 'EONE'), hubId: b }), 3000);
  }
  if (a === 'devices') {
    const h = owner(b), x = h.devices.find(y => y.ieee === c) || fail('Fant ikke enheten');
    if (method === 'PATCH') { Object.assign(x, body); log('enhet-endret'); }
    if (method === 'DELETE') h.devices = h.devices.filter(y => y !== x);
    if (d === 'setpoint') { x.state.setpoint = body.value; x.state.heating = body.value > x.state.temp; log('settpunkt ' + body.value + ' °C'); }
  }
  if (a === 'admin' && b === 'overview') return copy({ hubs: db.homes.flatMap(h => h.hubs.map(x => ({ ...x, home: h.name, devices: h.devices.filter(y => y.hubId === x.id).length }))), releases: db.releases, homes: db.homes, log: db.log });
  if (a === 'admin' && b === 'rollout') { for (const h of db.homes) for (const x of h.hubs) if (body.hubIds.includes(x.id)) x.version = body.version; log('utrulling ' + body.version); }
  if (a === 'admin' && b === 'enroll-key') return { key: 'demo-0000' };
  if (a === 'admin' && b === 'releases') db.releases.unshift({ version: body.version });
  return { ok: true };
}
