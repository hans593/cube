import React, { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { C, KINDS, MAX, MIN } from './theme';
import { api } from './api';
import { Add, Button, Card, Confirm, Input, Row, T, Title } from './ui';

const enc = encodeURIComponent;
const devPath = d => `/api/devices/${enc(d.hubId)}/${enc(d.ieee)}`;
const num = v => (typeof v === 'number' ? v.toLocaleString('nb-NO', { maximumFractionDigits: 1 }) : '–');

const num2 = v => Number(v).toFixed(2);

export function Device({ d, home, run }) {
  const [edit, setEdit] = useState(false), [all, setAll] = useState(false);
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
        <Pressable style={{ flex: 1 }} accessibilityRole="button" onPress={() => setAll(!all)}>
          <T style={{ fontWeight: '600' }}>{d.name}</T>
          <T mut>{KINDS[d.kind]}{d.model ? ' · ' + d.model : ''}{s.battery != null ? ` · batteri ${s.battery} %` : ''}</T>
        </Pressable>
        {(d.controls?.length > 0 || s.values) && <Button label={all ? 'Skjul' : 'Alt'} a11y={'Alle innstillinger, ' + d.name} on={all} onPress={() => setAll(!all)} />}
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
      {all && <Controls d={d} run={run} />}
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

const shown = v => (v === undefined || v === null || v === '' ? '–' : typeof v === 'number' ? num(v) : typeof v === 'boolean' ? (v ? 'Ja' : 'Nei') : String(v));

// Alt enheten selv tilbyr, slik det også vises i Zigbee2MQTT.
function Controls({ d, run }) {
  const values = d.state?.values || {}, list = d.controls || [];
  const known = new Set(list.map(c => c.p));
  const set = (c, value) => run('POST', devPath(d) + '/set', { property: c.p, value });
  const groups = [
    ['Styring', list.filter(c => c.access & 2 && c.cat !== 'config')],
    ['Innstillinger', list.filter(c => c.access & 2 && c.cat === 'config')],
    ['Målinger og info', [...list.filter(c => !(c.access & 2)), ...Object.keys(values).filter(k => !known.has(k)).map(k => ({ p: k, name: k, access: 1 }))]],
  ];
  return (
    <View style={{ gap: 10 }}>
      {groups.filter(g => g[1].length).map(([title, items]) => (
        <View key={title} style={{ gap: 10 }}>
          <Title>{title}</Title>
          {items.map(c => <Control key={c.p} c={c} value={values[c.p]} set={set} />)}
        </View>
      ))}
      <T mut>{d.vendor} {d.model} · {d.protocol} · {d.ieee}</T>
    </View>
  );
}

function Control({ c, value, set }) {
  const [text, setText] = useState('');
  const writable = !!(c.access & 2);
  const send = async v => { if ((await set(c, v)) !== false) setText(''); };
  const sendText = () => { if (text.trim()) send(c.type === 'numeric' ? Number(text.replace(',', '.')) : text.trim()); };
  const by = dir => send(Math.round((value + dir * (c.step || (c.unit === '°C' ? 0.5 : 1))) * 100) / 100);
  return (
    <View style={{ gap: 4 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <T style={{ flex: 1 }}>{c.name}</T>
        <T style={{ fontWeight: '600', flexShrink: 1 }}>{shown(value)}{c.unit && typeof value === 'number' ? ' ' + c.unit : ''}</T>
      </Row>
      {!!c.desc && writable && <T mut>{c.desc}</T>}
      {writable && c.type === 'binary' && <Row style={{ flexWrap: 'wrap' }}>{(c.lock ? [c.on] : [c.on, c.off]).map(v => <Button key={String(v)} label={shown(v)} on={value === v} onPress={() => send(v)} />)}</Row>}
      {writable && c.type === 'enum' && <Row style={{ flexWrap: 'wrap' }}>{(c.values || []).filter(v => !c.lock || /^lock$/i.test(v)).map(v => <Button key={String(v)} label={String(v)} on={value === v} onPress={() => send(v)} />)}</Row>}
      {writable && (c.type === 'numeric' || c.type === 'text') && (
        <Row>
          {c.type === 'numeric' && typeof value === 'number' && <><Button label="−" a11y={'Mindre ' + c.name} onPress={() => by(-1)} /><Button label="+" a11y={'Mer ' + c.name} onPress={() => by(1)} /></>}
          <View style={{ flex: 1 }}><Input value={text} onChangeText={setText} onSubmitEditing={sendText} accessibilityLabel={c.name} placeholder={c.type === 'numeric' && c.min != null ? `${c.min} til ${c.max}` : 'Ny verdi'} /></View>
          <Button label="Sett" disabled={!text.trim()} onPress={sendText} />
        </Row>
      )}
    </View>
  );
}

const TYPES = { Router: 'Ruter (videresender)', EndDevice: 'Endeenhet' };
function NetDevice({ d }) {
  const [open, setOpen] = useState(false);
  const n = d.state?.net || {}, s = d.state || {};
  const rows = [['Signal (0–255)', s.link], ['Type', TYPES[n.type] || n.type], ['Strøm', n.power], ['Batteri', s.battery != null ? s.battery + ' %' : undefined],
    ['Sist sett', n.lastSeen ? new Date(n.lastSeen).toLocaleString('nb-NO') : undefined], ['Fastvare', [n.firmware, n.date].filter(Boolean).join(' · ') || undefined],
    ['Produsent', n.maker], ['Modell-ID', n.modelId], ['IEEE-adresse', d.ieee], ['Nettverksadresse', n.address != null ? '0x' + n.address.toString(16) : undefined],
    ['Intervju fullført', n.interview], ['Støttet', n.supported]].filter(r => r[1] !== undefined && r[1] !== null);
  return (
    <View style={{ gap: 3 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={'Tilkobling ' + d.name} onPress={() => setOpen(!open)}>
        <Row style={{ justifyContent: 'space-between' }}><T style={{ flex: 1 }}>{d.name}</T><T mut>{d.model || ''}{s.link != null ? ` · signal ${s.link}` : ''} {open ? '▲' : '▼'}</T></Row>
      </Pressable>
      {open && rows.map(([l, v]) => <Row key={l} style={{ justifyContent: 'space-between' }}><T mut>{l}</T><T mut style={{ flexShrink: 1 }}>{typeof v === 'boolean' ? shown(v) : String(v)}</T></Row>)}
    </View>
  );
}

// Hubsiden: status, enhetene, og for admin det samme innsynet i MQTT som i Zigbee2MQTT.
export function HubPanel({ hub, home, run, admin }) {
  const [data, setData] = useState(null), [problem, setProblem] = useState('');
  const [filter, setFilter] = useState(''), [topic, setTopic] = useState(''), [payload, setPayload] = useState('');
  const path = `/api/hubs/${enc(hub.id)}`;
  const canMqtt = admin && hub.features?.includes('mqtt');
  useEffect(() => {
    if (!canMqtt) return;
    const get = () => api('GET', path + '/console').then(r => { setData(r.console); setProblem(''); }).catch(e => setProblem(e.message));
    get(); const t = setInterval(get, 3000); return () => clearInterval(t);
  }, [path, canMqtt]);
  const devices = home.devices.filter(d => d.hubId === hub.id);
  const messages = (data?.messages || []).filter(m => (m.topic + m.payload).toLowerCase().includes(filter.toLowerCase())).slice(-30).reverse();
  const info = data?.info;
  const nameOf = ieee => (ieee === info?.ieee ? 'Huben' : devices.find(d => d.ieee === ieee)?.name || ieee);
  return (
    <View style={{ gap: 8 }}>
      <T mut>Versjon {hub.version || '–'} · sist sett {hub.lastSeen ? new Date(hub.lastSeen).toLocaleString('nb-NO') : '–'}</T>
      {info && <T mut>Zigbee2MQTT {info.version} · {info.coordinator} · kanal {info.channel} · {info.permit_join ? 'paring åpen' : 'paring stengt'}</T>}
      {info?.revision && <T mut>Radiofastvare {info.revision} · PAN {info.pan} · hubens adresse {info.ieee}</T>}
      <Title>Zigbee-enheter</Title>
      {devices.map(d => <NetDevice key={d.ieee} d={d} />)}
      {!devices.length && <T mut>Ingen enheter ennå.</T>}
      <Button label="Søk etter nye enheter (4 min)" onPress={() => run('POST', path + '/permit-join')} />
      {canMqtt && <>
        <Title>Nettverkskart</Title>
        <Button label="Hent kart" onPress={() => run('POST', path + '/mqtt', { topic: 'bridge/request/networkmap', payload: '{"type":"raw","routes":false}' })} />
        <T mut>{data?.map ? 'Hentet ' + new Date(data.map.t).toLocaleTimeString('nb-NO') : 'Kan ta et minutt.'}</T>
        {data?.map?.links.map((l, i) => <Row key={i} style={{ justifyContent: 'space-between' }}><T style={{ flex: 1 }}>{nameOf(l.from)} → {nameOf(l.to)}</T><T mut>signal {l.lqi}</T></Row>)}
        {data?.map && !data.map.links.length && <T mut>Ingen forbindelser meldt.</T>}
      </>}
      {admin && !canMqtt && <T mut>Oppdater huben for å få MQTT-vinduet.</T>}
      {canMqtt && <>
        <Title>MQTT</Title>
        {!!problem && <T style={{ color: C.bad }}>{problem}</T>}
        <Input value={filter} onChangeText={setFilter} placeholder="Filtrer meldinger" autoCapitalize="none" />
        {!data && <T mut>Venter på huben …</T>}
        {messages.map((m, i) => (
          <Pressable key={m.t + m.topic + i} onPress={() => { setTopic(m.topic.startsWith('bridge/') ? m.topic : m.topic.replace(/\/(set|get)$/, '') + '/set'); setPayload(m.payload); }}>
            <T mut>{new Date(m.t).toLocaleTimeString('nb-NO')} · {m.topic}</T>
            <T style={{ fontSize: 12 }}>{m.payload}</T>
          </Pressable>
        ))}
        <Title>Send melding</Title>
        <Row style={{ flexWrap: 'wrap' }}>
          {devices.filter(d => d.protocol === 'zigbee').map(d => <Button key={d.ieee} label={d.name} onPress={() => { setTopic(d.ieee + '/set'); setPayload('{}'); }} />)}
          <Button label="Rekonfigurer" onPress={() => { setTopic('bridge/request/device/configure'); setPayload(`{"id":"${devices[0]?.ieee || ''}"}`); }} />
        </Row>
        <Input value={topic} onChangeText={setTopic} placeholder="Emne, f.eks. 0x…/set" autoCapitalize="none" autoCorrect={false} accessibilityLabel="Emne" />
        <Input value={payload} onChangeText={setPayload} placeholder='{"system_mode":"heat"}' autoCapitalize="none" autoCorrect={false} multiline accessibilityLabel="Innhold" />
        <Button label="Send" on disabled={!topic.trim()} onPress={() => run('POST', path + '/mqtt', { topic, payload })} />
      </>}
    </View>
  );
}

function HubCard({ hub, home, run, admin }) {
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <Pressable accessibilityRole="button" accessibilityLabel={'Åpne hub ' + hub.id} onPress={() => setOpen(!open)}>
        <Row style={{ justifyContent: 'space-between' }}><T style={{ fontWeight: '600' }}>{hub.id}</T><Row><T style={{ color: hub.online ? C.ok : C.bad }}>{hub.online ? 'På nett' : 'Frakoblet'}</T><T mut>{open ? '▲' : '▼'}</T></Row></Row>
      </Pressable>
      {open && <HubPanel hub={hub} home={home} run={run} admin={admin} />}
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

export function Rooms({ home, run, suggestions = [], admin }) {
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
      {home.hubs.map(h => <HubCard key={h.id} hub={h} home={home} run={run} admin={admin} />)}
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

// Posisjonen hører til stedet: søk opp adressen (Kartverket), eller bruk der du er hvis du står der.
function Place({ home, run }) {
  const [q, setQ] = useState(''), [hits, setHits] = useState([]), [note, setNote] = useState('');
  const save = async (lat, lon, label) => {
    if ((await run('PATCH', '/api/homes/' + home.id, { lat, lon })) !== false) { setHits([]); setQ(''); setNote('Lagret: ' + label); }
  };
  const search = async () => {
    if (!q.trim()) return;
    setNote('Søker …'); setHits([]);
    try {
      const r = await fetch('https://ws.geonorge.no/adresser/v1/sok?fuzzy=true&treffPerSide=6&sok=' + enc(q.trim()));
      if (!r.ok) throw new Error();
      const found = ((await r.json()).adresser || []).filter(a => a.representasjonspunkt);
      setHits(found); setNote(found.length ? 'Velg riktig adresse:' : 'Fant ingen adresse.');
    } catch { setNote('Adressesøket svarte ikke.'); }
  };
  const here = () => {
    if (!globalThis.navigator?.geolocation) return setNote('Posisjon er ikke tilgjengelig her.');
    setNote('Henter …');
    navigator.geolocation.getCurrentPosition(p => save(p.coords.latitude, p.coords.longitude, 'der du er nå'), () => setNote('Fikk ikke posisjon. Tillat posisjon i nettleseren.'));
  };
  return (
    <Card>
      <T>Hvor ligger {home.name}?</T>
      <T mut>{home.lat != null ? `Lagret posisjon: ${num2(home.lat)}, ${num2(home.lon)}` : 'Ikke satt. Brukes til utetemperatur og forvarming.'}</T>
      <Row><View style={{ flex: 1 }}><Input value={q} onChangeText={setQ} onSubmitEditing={search} placeholder="Gateadresse og sted" accessibilityLabel="Adresse" /></View><Button label="Søk" onPress={search} /></Row>
      {!!note && <T mut>{note}</T>}
      {hits.map((a, i) => <Button key={i} label={`${a.adressetekst}, ${a.postnummer} ${a.poststed}`} onPress={() => save(a.representasjonspunkt.lat, a.representasjonspunkt.lon, a.adressetekst)} />)}
      <Button label="Jeg er på stedet nå, bruk posisjonen min" onPress={here} />
    </Card>
  );
}

export function Settings({ home, run, isDemo, onSignOut }) {
  return (
    <View>
      <Title>Hjem</Title>
      {home && (
        <Card>
          <T>Tillat SmartHeat å hjelpe</T>
          <T mut>Når dette er på, kan SmartHeat se og justere anlegget. Alt som gjøres, logges.</T>
          <Row><Button label="På" on={home.admin_access} onPress={() => run('PATCH', '/api/homes/' + home.id, { adminAccess: true })} /><Button label="Av" on={!home.admin_access} onPress={() => run('PATCH', '/api/homes/' + home.id, { adminAccess: false })} /></Row>
        </Card>
      )}
      {home && <Place key={home.id} home={home} run={run} />}
      {home && (
        <Card key={'slett' + home.id}>
          <T>Slett {home.name}</T>
          {home.hubs.length ? <T mut>Fjern huben nedenfor først.</T> : <Confirm label="Slett hjemmet" question={`Slette ${home.name} med rommene?`} onYes={() => run('DELETE', '/api/homes/' + home.id)} />}
        </Card>
      )}
      {home?.hubs.map(h => <Card key={h.id}><T>{h.id}</T><T mut>Versjon {h.version || '–'}</T><Confirm label="Fjern huben" question="Fjerne hub og måledata?" onYes={() => run('DELETE', '/api/hubs/' + enc(h.id))} /></Card>)}
      {!isDemo && <Button label="Logg ut" onPress={onSignOut} />}
    </View>
  );
}

// Samme kort enten forslagene kommer fra den planlagte oppgaven eller fra Claude API.
function Review({ r, run }) {
  return (
    <View>
      <Title>Claude-gjennomgang</Title>
      <Card>
        <T mut>{r.api ? 'Claude API er koblet til.' : 'Kjører som planlagt oppgave på Claude-kontoen, mandag natt.'}</T>
        <T mut>{r.last ? `Sist kjørt ${new Date(r.last.at).toLocaleString('nb-NO')} · ${r.last.count} forslag` : 'Ikke kjørt ennå.'}</T>
        {r.api && <Button label="Kjør nå" onPress={async () => { for (const homeId of r.homes) await run('POST', '/api/admin/review', { homeId }); }} />}
      </Card>
      {r.waiting.map(x => (
        <Card key={x.id}>
          <T style={{ fontWeight: '600' }}>{x.home}: {x.name || x.model} {x.setpoint != null ? num(x.setpoint) + '° → ' : ''}{num(x.value)}°</T>
          <T mut>{x.reason}</T>
          <Row><Button label="Godkjenn" on onPress={() => run('POST', '/api/suggestions/' + x.id, { approve: true })} /><Button label="Avvis" onPress={() => run('POST', '/api/suggestions/' + x.id, { approve: false })} /></Row>
        </Card>
      ))}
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
      {data.review && <Review r={data.review} run={run} />}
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
