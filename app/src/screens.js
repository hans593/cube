import React, { useState } from 'react';
import { View } from 'react-native';
import { C, KINDS, MAX, MIN } from './theme';
import { Add, Button, Card, Confirm, Input, Row, T, Title } from './ui';

const enc = encodeURIComponent;
const devPath = d => `/api/devices/${enc(d.hubId)}/${enc(d.ieee)}`;
const num = v => (typeof v === 'number' ? v.toLocaleString('nb-NO', { maximumFractionDigits: 1 }) : '–');

export function Device({ d, home, run }) {
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState(d.name);
  // Vis valgt temperatur straks; huben bruker noen sekunder på å svare.
  const [wanted, setWanted] = useState(null);
  const s = d.state || {}, climate = d.kind === 'termostat' || d.kind === 'viftekonvektor';
  const sp = wanted ?? s.setpoint;
  const step = async by => {
    const v = Math.min(MAX, Math.max(MIN, (sp ?? 20) + by)); setWanted(v);
    if ((await run('POST', devPath(d) + '/setpoint', { value: v })) === false) setWanted(null);
  };
  return (
    <Card>
      <Row style={{ justifyContent: 'space-between' }}>
        <View style={{ flex: 1 }}>
          <T style={{ fontWeight: '600' }}>{d.name}</T>
          <T mut>{KINDS[d.kind]}{d.model ? ' · ' + d.model : ''}{s.battery != null ? ` · batteri ${s.battery} %` : ''}</T>
        </View>
        <Button label={edit ? 'Lukk' : 'Endre'} onPress={() => { setName(d.name); setEdit(!edit); }} />
      </Row>
      {climate && (
        <Row style={{ justifyContent: 'space-between' }}>
          <View><T style={{ fontSize: 34, fontWeight: '600' }}>{num(s.temp)}°</T><T mut style={s.heating ? { color: C.warn } : null}>{s.heating ? 'Varmer' : 'Romtemperatur'}</T></View>
          <Row>
            <Button label="−" a11y={'Senk temperaturen, ' + d.name} onPress={() => step(-0.5)} />
            <View style={{ alignItems: 'center', minWidth: 62 }}><T style={{ fontSize: 20 }}>{num(sp)}°</T><T mut>{wanted != null && wanted !== s.setpoint ? 'sendt' : 'ønsket'}</T></View>
            <Button label="+" a11y={'Øk temperaturen, ' + d.name} onPress={() => step(0.5)} />
          </Row>
        </Row>
      )}
      {climate && d.plan?.on && !edit && <T mut>Tidsplan: {num(d.plan.comfort)}° fra {d.plan.from} til {d.plan.to}, ellers {num(d.plan.eco)}°</T>}
      {edit && (
        <View style={{ gap: 8 }}>
          <Row><View style={{ flex: 1 }}><Input value={name} onChangeText={setName} /></View><Button label="Lagre navn" onPress={() => run('PATCH', devPath(d), { name })} /></Row>
          <T mut>Rom</T>
          <Row style={{ flexWrap: 'wrap' }}>{[{ id: null, name: 'Uten rom' }, ...home.rooms].map(r => <Button key={String(r.id)} label={r.name} on={d.roomId === r.id} onPress={() => run('PATCH', devPath(d), { roomId: r.id })} />)}</Row>
          <T mut>Type (foreslått: {KINDS[d.autoKind]})</T>
          <Row style={{ flexWrap: 'wrap' }}>{Object.entries(KINDS).map(([k, l]) => <Button key={k} label={l} on={d.kind === k} onPress={() => run('PATCH', devPath(d), { kind: k })} />)}</Row>
          {climate && <Plan d={d} run={run} />}
          <Confirm label="Fjern enheten" question="Fjerne fra huben?" onYes={() => run('DELETE', devPath(d))} />
        </View>
      )}
    </Card>
  );
}

// Varm til ønsket tid: huben begynner tidligere når det er kaldt ute.
function Plan({ d, run }) {
  const p = d.plan?.on ? d.plan : { from: '07:00', to: '22:00', comfort: 22, eco: 19 };
  const [v, setV] = useState({ from: p.from, to: p.to, comfort: String(p.comfort), eco: String(p.eco) });
  const n = x => Number(x.replace(',', '.'));
  const save = on => run('POST', devPath(d) + '/plan', on ? { on, from: v.from, to: v.to, comfort: n(v.comfort), eco: n(v.eco) } : { on });
  const field = (key, label) => <View style={{ flex: 1 }}><T mut>{label}</T><Input value={v[key]} onChangeText={x => setV({ ...v, [key]: x })} accessibilityLabel={label} /></View>;
  return (
    <View style={{ gap: 6 }}>
      <T mut>Tidsplan med forvarming</T>
      <Row>{field('from', 'Varmt fra')}{field('to', 'til')}</Row>
      <Row>{field('comfort', 'Varmt °C')}{field('eco', 'Ellers °C')}</Row>
      <Row><Button label="Lagre tidsplan" on={d.plan?.on} onPress={() => save(true)} />{d.plan?.on && <Button label="Slå av" onPress={() => save(false)} />}</Row>
    </View>
  );
}

export function Rooms({ home, run, suggestions = [] }) {
  if (!home) return null;
  const groups = [...home.rooms, { id: null, name: 'Uten rom' }].map(r => ({ ...r, devices: home.devices.filter(d => d.roomId === r.id) }));
  return (
    <View>
      {suggestions.filter(x => home.devices.some(d => d.hubId === x.hub_id && d.ieee === x.ieee)).map(x => (
        <Card key={x.id}>
          <T style={{ fontWeight: '600' }}>Forslag: {home.devices.find(d => d.hubId === x.hub_id && d.ieee === x.ieee).name} til {num(x.value)}°</T>
          <T mut>{x.reason}</T>
          <Row><Button label="Godkjenn" on onPress={() => run('POST', '/api/suggestions/' + x.id, { approve: true })} /><Button label="Avvis" onPress={() => run('POST', '/api/suggestions/' + x.id, { approve: false })} /></Row>
        </Card>
      ))}
      {!home.devices.length && <Card><T>Ingen enheter ennå.</T><T mut>Gå til «Legg til» for å koble til hub og termostater.</T></Card>}
      {groups.filter(g => g.id !== null || g.devices.length).map(g => (
        <View key={String(g.id)}>
          <Title>{g.name}</Title>
          {g.devices.map(d => <Device key={d.hubId + d.ieee} d={d} home={home} run={run} />)}
          {!g.devices.length && <T mut>Ingen enheter i rommet.</T>}
        </View>
      ))}
    </View>
  );
}

function Tuya({ hubId, run }) {
  const [open, setOpen] = useState(false), [sent, setSent] = useState(false), [scale, setScale] = useState(1);
  const [v, setV] = useState({ deviceId: '', localKey: '', ip: '' });
  const field = (key, placeholder, extra) => <Input value={v[key]} onChangeText={x => setV({ ...v, [key]: x })} placeholder={placeholder} autoCapitalize="none" autoCorrect={false} {...extra} />;
  if (!open) return <Button label="Legg til Tuya Wi-Fi-termostat" onPress={() => { setOpen(true); setSent(false); }} />;
  const add = async () => { if ((await run('POST', `/api/hubs/${enc(hubId)}/tuya`, { ...v, scale })) !== false) { setV({ deviceId: '', localKey: '', ip: '' }); setSent(true); } };
  return (
    <View style={{ gap: 8 }}>
      <T mut>Enheten må være på samme nett som huben. Enhets-ID og lokal nøkkel finner du på iot.tuya.com. Nøkkelen lagres bare på huben.</T>
      {field('deviceId', 'Enhets-ID')}{field('localKey', 'Lokal nøkkel (16 tegn)', { secureTextEntry: true })}{field('ip', 'IP-adresse (valgfri)')}
      <T mut>Temperaturen fra enheten deles på (prøv 2 eller 10 hvis den viser for høyt)</T>
      <Row>{[1, 2, 10].map(x => <Button key={x} label={String(x)} on={scale === x} onPress={() => setScale(x)} />)}</Row>
      <Row><Button label="Legg til" on onPress={add} /><Button label="Lukk" onPress={() => setOpen(false)} /></Row>
      {sent && <T mut>Sendt til huben. Enheten dukker opp under «Rom».</T>}
    </View>
  );
}

export function AddScreen({ home, run }) {
  const [pairing, setPairing] = useState(null);
  if (!home) return null;
  const pair = async id => { if ((await run('POST', `/api/hubs/${enc(id)}/permit-join`)) !== false) setPairing(id); };
  return (
    <View>
      <Title>1. Hub</Title>
      {home.hubs.map(h => (
        <Card key={h.id}>
          <Row style={{ justifyContent: 'space-between' }}><T>{h.id}</T><T style={{ color: h.online ? C.ok : C.bad }}>{h.online ? 'På nett' : 'Frakoblet'}</T></Row>
          <Button label="Søk Zigbee (4 min)" on={pairing === h.id} onPress={() => pair(h.id)} />
          {pairing === h.id && <T mut>Sett enheten i paringsmodus nå. Den dukker opp under «Rom».</T>}
          {h.features?.includes('zwave') && <Row style={{ flexWrap: 'wrap' }}>
            <Button label="Søk Z-Wave (2 min)" onPress={() => run('POST', `/api/hubs/${enc(h.id)}/zwave`, {})} />
            <Button label="Fjern Z-Wave-enhet" onPress={() => run('POST', `/api/hubs/${enc(h.id)}/zwave`, { exclude: true })} />
          </Row>}
          {h.features?.includes('tuya') && <Tuya hubId={h.id} run={run} />}
        </Card>
      ))}
      <Card>
        <T>Legg til hub</T>
        <T mut>Koble huben til strøm og nettverkskabel. Trykk kort på funksjonsknappen, og skriv inn hub-ID innen 10 minutter.</T>
        <Add placeholder="CUBE-XXXX-XXXX" autoCapitalize="characters" onAdd={hubId => run('POST', '/api/claim', { homeId: home.id, hubId })} />
      </Card>
      <Title>2. Rom</Title>
      <Card>
        {home.rooms.map(r => <Row key={r.id} style={{ justifyContent: 'space-between' }}><T>{r.name}</T><Confirm label="Fjern" question="Fjerne rommet?" onYes={() => run('DELETE', '/api/rooms/' + r.id)} /></Row>)}
        <Add placeholder="Nytt rom, f.eks. Stue" onAdd={name => run('POST', '/api/rooms', { homeId: home.id, name })} />
      </Card>
      <Title>3. Enheter</Title>
      <Card><T mut>Termostat, viftekonvektor, repeater: start paring på huben over. Typen kjennes igjen automatisk og kan endres under «Endre».</T></Card>
    </View>
  );
}

export function Settings({ home, run, isDemo, onSignOut }) {
  const [geo, setGeo] = useState('');
  const locate = () => {
    if (!globalThis.navigator?.geolocation) return setGeo('Posisjon er ikke tilgjengelig her.');
    setGeo('Henter …');
    navigator.geolocation.getCurrentPosition(
      async p => setGeo((await run('PATCH', '/api/homes/' + home.id, { lat: p.coords.latitude, lon: p.coords.longitude })) === false ? '' : 'Lagret.'),
      () => setGeo('Fikk ikke posisjon. Tillat posisjon i nettleseren.'));
  };
  return (
    <View>
      <Title>Hjem</Title>
      <Card><Add placeholder="Nytt hjem" onAdd={name => run('POST', '/api/homes', { name })} /></Card>
      {home && (
        <Card>
          <T>Tillat SmartHeat å hjelpe</T>
          <T mut>Når dette er på, kan SmartHeat se og justere anlegget. Alt som gjøres, logges.</T>
          <Row><Button label="På" on={home.admin_access} onPress={() => run('PATCH', '/api/homes/' + home.id, { adminAccess: true })} /><Button label="Av" on={!home.admin_access} onPress={() => run('PATCH', '/api/homes/' + home.id, { adminAccess: false })} /></Row>
        </Card>
      )}
      {home && (
        <Card>
          <T>Utetemperatur</T>
          <T mut>{home.lat != null ? 'Posisjon er lagret.' : 'Brukes til forvarming. Posisjonen avrundes til ca. 1 km.'}</T>
          <Button label="Bruk posisjonen min" onPress={locate} />
          {!!geo && <T mut>{geo}</T>}
        </Card>
      )}
      {home?.hubs.map(h => <Card key={h.id}><T>{h.id}</T><T mut>Versjon {h.version || '–'}</T><Confirm label="Fjern huben" question="Fjerne hub og måledata?" onYes={() => run('DELETE', '/api/hubs/' + enc(h.id))} /></Card>)}
      {!isDemo && <Button label="Logg ut" onPress={onSignOut} />}
    </View>
  );
}

export function Admin({ data, run, onKey }) {
  const [version, setVersion] = useState(null);
  const [open, setOpen] = useState(null);
  const [key, setKey] = useState('');
  if (!data) return <T mut>Henter …</T>;
  const v = version || data.releases[0]?.version;
  return (
    <View>
      <Row style={{ gap: 10 }}>
        {[['Huber', data.hubs.length], ['På nett', data.hubs.filter(h => h.online).length], ['Enheter', data.hubs.reduce((a, h) => a + h.devices, 0)]].map(([l, x]) => <Card key={l} style={{ flex: 1 }}><T mut>{l}</T><T style={{ fontSize: 28 }}>{x}</T></Card>)}
      </Row>
      <Title>Versjon for utrulling</Title>
      <Row style={{ flexWrap: 'wrap', marginBottom: 8 }}>{data.releases.map(r => <Button key={r.version} label={r.version} on={v === r.version} onPress={() => setVersion(r.version)} />)}{!data.releases.length && <T mut>Ingen versjoner ennå.</T>}</Row>
      <Button label="Se etter ny versjon" onPress={() => run('POST', '/api/admin/releases/fetch')} />
      <Title>Huber</Title>
      {data.hubs.map(h => (
        <Card key={h.id}>
          <Row style={{ justifyContent: 'space-between' }}><T>{h.id}</T><T style={{ color: h.online ? C.ok : C.bad }}>{h.online ? 'På nett' : 'Frakoblet'}</T></Row>
          <T mut>{h.home || 'Ikke tatt i bruk'} · {h.devices} enheter · versjon {h.version || '–'}{h.target_version && h.target_version !== h.version ? ` → ${h.target_version}` : ''}</T>
          <Row style={{ flexWrap: 'wrap' }}>
            {v && <Confirm label={'Rull ut ' + v} question="Oppdatere denne huben?" onYes={() => run('POST', '/api/admin/rollout', { version: v, hubIds: [h.id] })} />}
            {h.home && h.home !== '(privat)' && <Button label={open === h.id ? 'Skjul enheter' : 'Overstyr'} onPress={() => setOpen(open === h.id ? null : h.id)} />}
          </Row>
          {open === h.id && data.homes.flatMap(home => home.devices.filter(d => d.hubId === h.id).map(d => <Device key={d.ieee} d={d} home={home} run={run} />))}
        </Card>
      ))}
      <Title>Ny hub</Title>
      <Card>
        <T mut>Installasjonen på en ny hub spør etter en registreringsnøkkel. Den vises bare her og nå, og en ny nøkkel gjør den gamle ugyldig.</T>
        {!!key && <T style={{ fontSize: 17 }}>{key}</T>}
        <Confirm label="Lag registreringsnøkkel" question="Lage ny nøkkel?" onYes={async () => { const r = await onKey(); if (r) setKey(r.key); }} />
      </Card>
      <Title>Logg</Title>
      <Card>{data.log.slice(0, 20).map(l => <T key={l.id} mut>{new Date(l.at).toLocaleString('nb-NO')} · {l.action}{l.hub_id ? ' · ' + l.hub_id : ''}</T>)}{!data.log.length && <T mut>Ingenting ennå.</T>}</Card>
    </View>
  );
}
