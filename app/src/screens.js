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
      {edit && (
        <View style={{ gap: 8 }}>
          <Row><View style={{ flex: 1 }}><Input value={name} onChangeText={setName} /></View><Button label="Lagre navn" onPress={() => run('PATCH', devPath(d), { name })} /></Row>
          <T mut>Rom</T>
          <Row style={{ flexWrap: 'wrap' }}>{[{ id: null, name: 'Uten rom' }, ...home.rooms].map(r => <Button key={String(r.id)} label={r.name} on={d.roomId === r.id} onPress={() => run('PATCH', devPath(d), { roomId: r.id })} />)}</Row>
          <T mut>Type (foreslått: {KINDS[d.autoKind]})</T>
          <Row style={{ flexWrap: 'wrap' }}>{Object.entries(KINDS).map(([k, l]) => <Button key={k} label={l} on={d.kind === k} onPress={() => run('PATCH', devPath(d), { kind: k })} />)}</Row>
          <Confirm label="Fjern enheten" question="Fjerne fra huben?" onYes={() => run('DELETE', devPath(d))} />
        </View>
      )}
    </Card>
  );
}

export function Rooms({ home, run }) {
  if (!home) return null;
  const groups = [...home.rooms, { id: null, name: 'Uten rom' }].map(r => ({ ...r, devices: home.devices.filter(d => d.roomId === r.id) }));
  return (
    <View>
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
          <Button label="Start paring (4 min)" on={pairing === h.id} onPress={() => pair(h.id)} />
          {pairing === h.id && <T mut>Sett enheten i paringsmodus nå. Den dukker opp under «Rom».</T>}
        </Card>
      ))}
      <Card>
        <T>Legg til hub</T>
        <T mut>Koble huben til strøm og nettverkskabel. Trykk kort på knappen bak, og skriv inn hub-ID innen 10 minutter.</T>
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
      <Row style={{ flexWrap: 'wrap', marginBottom: 8 }}>{data.releases.map(r => <Button key={r.version} label={r.version} on={v === r.version} onPress={() => setVersion(r.version)} />)}{!data.releases.length && <T mut>Ingen versjoner lagt inn (se README).</T>}</Row>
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
