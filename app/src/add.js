// «Legg til»: velg type, følg stegene, se at enheten dukker opp, gi den navn og rom.
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { C } from './theme';
import { api } from './api';
import { Add, Button, Card, Confirm, Input, Row, T, Title } from './ui';

const enc = encodeURIComponent;
const SEARCH = 254; // sekunder huben holder Zigbee åpent

const ICONS = {
  termostat: <><Rect x="4" y="4" width="16" height="16" rx="4" /><Circle cx="12" cy="12" r="4" /><Path d="M12 10v2l1.5 1" /></>,
  viftekonvektor: <><Rect x="3" y="5" width="18" height="14" rx="3" /><Path d="M7 9h10M7 12h10M7 15h10" /></>,
  repeater: <><Circle cx="12" cy="13" r="2" /><Path d="M8 9a6 6 0 0 1 8 0M5 6a10 10 0 0 1 14 0M12 15v5" /></>,
  styringsenhet: <><Path d="M3 7h6a3 3 0 0 1 0 6H7a3 3 0 0 0 0 6h14" /><Circle cx="17" cy="8" r="3" /></>,
  tuya: <><Path d="M3 10a13 13 0 0 1 18 0M6 13.5a8 8 0 0 1 12 0M9 17a4 4 0 0 1 6 0" /><Circle cx="12" cy="20" r="0.8" /></>,
  zwave: <><Path d="M5 7h14L5 17h14" /></>,
  hub: <><Rect x="3" y="12" width="18" height="8" rx="3" /><Path d="M7 16h.5M11 16h.5M8 8a6 6 0 0 1 8 0" /></>,
};
const Icon = ({ name, size = 30, color = C.blue }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">{ICONS[name]}</Svg>
);

const TYPES = [
  { id: 'termostat', label: 'Termostat', sub: 'Zigbee', steps: ['Sjekk at termostaten har strøm eller nye batterier.', 'Sett den i paringsmodus (se bruksanvisningen). Ofte holder du inne en knapp til Zigbee-symbolet blinker.'] },
  { id: 'viftekonvektor', label: 'Viftekonvektor', sub: 'Zigbee', steps: ['Slå på strømmen til viftekonvektoren.', 'Sett termostaten på den i paringsmodus (se bruksanvisningen).'] },
  { id: 'styringsenhet', label: 'Styringsenhet', sub: 'Vannflow', steps: ['Koble styringsenheten til strøm.', 'Hold inne paringsknappen til lyset blinker. På Engo ECB62-ZB: hold PAIR i 10 sekunder til rød lampe blinker.'] },
  { id: 'repeater', label: 'Repeater', sub: 'Lengre rekkevidde', steps: ['Sett repeateren i en stikkontakt omtrent midt mellom huben og enheten med dårlig dekning.', 'Sett den i paringsmodus.'] },
  { id: 'tuya', label: 'Wi-Fi-termostat', sub: 'Tuya', feature: 'tuya' },
  { id: 'zwave', label: 'Z-Wave', sub: 'Eldre enheter', feature: 'zwave', steps: ['Ha enheten nær huben.', 'Sett den i inkluderingsmodus, ofte tre raske trykk på knappen.'] },
];

function Tile({ icon, label, sub, onPress, dim }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [s.tile, (pressed || dim) && { opacity: 0.5 }]}>
      <View style={s.badge}><Icon name={icon} /></View>
      <Text style={s.tileLabel}>{label}</Text>
      <Text style={s.tileSub}>{sub}</Text>
    </Pressable>
  );
}
const Big = ({ label, onPress }) => <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [s.big, pressed && { opacity: 0.7 }]}><Text style={s.bigText}>{label}</Text></Pressable>;
const Head = ({ title, back }) => (
  <Row style={{ gap: 12, marginBottom: 14 }}>
    <Pressable accessibilityRole="button" accessibilityLabel="Tilbake" onPress={back} style={s.back}><Text style={{ fontSize: 22, color: C.fg }}>‹</Text></Pressable>
    <Text style={s.title}>{title}</Text>
  </Row>
);
const Steps = ({ list }) => list.map((x, i) => (
  <Row key={i} style={{ gap: 12, alignItems: 'flex-start' }}>
    <View style={s.num}><Text style={s.numText}>{i + 1}</Text></View>
    <View style={{ flex: 1 }}><T>{x}</T></View>
  </Row>
));

// Ringer som går utover mens huben leter.
function Radar({ icon }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const a = Animated.loop(Animated.timing(v, { toValue: 1, duration: 1800, useNativeDriver: false }));
    a.start(); return () => a.stop();
  }, []);
  return (
    <View style={s.radar}>
      <Animated.View style={[s.ring, { opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.9, 0] }), transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1.5] }) }] }]} />
      <View style={s.core}><Icon name={icon} size={44} /></View>
    </View>
  );
}

// Ny enhet funnet: navn og rom med en gang.
function Found({ device, home, run, done }) {
  const [name, setName] = useState(''), [room, setRoom] = useState(device.roomId);
  const save = async () => {
    const body = { ...(name.trim() && { name: name.trim() }), roomId: room };
    if ((await run('PATCH', `/api/devices/${enc(device.hubId)}/${enc(device.ieee)}`, body)) !== false) done();
  };
  return (
    <Card style={{ gap: 12, alignItems: 'stretch' }}>
      <View style={{ alignItems: 'center', gap: 6 }}>
        <View style={s.ok}><Text style={{ fontSize: 30, color: C.fg }}>✓</Text></View>
        <Text style={s.title}>Funnet!</Text>
        <T mut>{[device.vendor, device.model].filter(Boolean).join(' ') || device.ieee}</T>
      </View>
      <Input value={name} onChangeText={setName} placeholder="Gi den et navn, f.eks. Gulv stue" accessibilityLabel="Navn" />
      <T mut>Rom</T>
      <Row style={{ flexWrap: 'wrap' }}>{home.rooms.map(r => <Button key={r.id} label={r.name} on={room === r.id} onPress={() => setRoom(room === r.id ? null : r.id)} />)}</Row>
      <Add placeholder="Nytt rom" label="Lag" onAdd={n => run('POST', '/api/rooms', { homeId: home.id, name: n })} />
      <Big label="Ferdig" onPress={save} />
    </Card>
  );
}

function Pair({ type, hub, home, run, back }) {
  const [state, setState] = useState(null); // { before, until } mens huben leter
  const [left, setLeft] = useState(SEARCH);
  const start = async () => {
    const before = home.devices.map(d => d.hubId + d.ieee);
    const ok = type.id === 'zwave' ? await run('POST', `/api/hubs/${enc(hub.id)}/zwave`, {}) : await run('POST', `/api/hubs/${enc(hub.id)}/permit-join`);
    if (ok !== false) setState({ before, until: Date.now() + (type.id === 'zwave' ? 120 : SEARCH) * 1000 });
  };
  useEffect(() => {
    if (!state) return;
    const tick = () => setLeft(Math.max(0, Math.round((state.until - Date.now()) / 1000)));
    tick(); const t = setInterval(tick, 1000); return () => clearInterval(t);
  }, [state]);
  // Vent til huben vet hva slags enhet det er, før den vises.
  const found = state && home.devices.find(d => d.hubId === hub.id && !state.before.includes(d.hubId + d.ieee));
  return (
    <View>
      <Head title={type.label} back={back} />
      {found ? <Found key={found.ieee} device={found} home={home} run={run} done={back} /> : !state ? (
        <Card style={{ gap: 16 }}>
          <View style={{ alignItems: 'center' }}><View style={s.core}><Icon name={type.id} size={44} /></View></View>
          <Steps list={type.steps} />
          <Big label="Start søk" onPress={start} />
        </Card>
      ) : (
        <Card style={{ alignItems: 'center', gap: 12, paddingVertical: 24 }}>
          <Radar icon={type.id} />
          {left > 0 ? <>
            <Text style={s.title}>Søker …</Text>
            <T mut>{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')} igjen. Hold enheten i paringsmodus.</T>
            <Button label="Avbryt" onPress={back} />
          </> : <>
            <Text style={s.title}>Fant ingen enhet</Text>
            <T mut>Flytt den nærmere huben og prøv igjen.</T>
            <Button label="Prøv igjen" on onPress={() => setState(null)} />
          </>}
        </Card>
      )}
    </View>
  );
}

function Tuya({ hub, run, back }) {
  const [sent, setSent] = useState(false), [scale, setScale] = useState(1);
  const [v, setV] = useState({ deviceId: '', localKey: '', ip: '' });
  const field = (key, placeholder, extra) => <Input value={v[key]} onChangeText={x => setV({ ...v, [key]: x })} placeholder={placeholder} accessibilityLabel={placeholder} autoCapitalize="none" autoCorrect={false} {...extra} />;
  const add = async () => { if ((await run('POST', `/api/hubs/${enc(hub.id)}/tuya`, { ...v, scale })) !== false) { setV({ deviceId: '', localKey: '', ip: '' }); setSent(true); } };
  return (
    <View>
      <Head title="Wi-Fi-termostat" back={back} />
      <Card style={{ gap: 12 }}>
        <Steps list={['Enheten må være på samme nett som huben.', 'Hent enhets-ID og lokal nøkkel på iot.tuya.com. Nøkkelen lagres bare på huben.']} />
        {field('deviceId', 'Enhets-ID')}{field('localKey', 'Lokal nøkkel (16 tegn)', { secureTextEntry: true })}{field('ip', 'IP-adresse (valgfri)')}
        <T mut>Temperaturen deles på (prøv 2 eller 10 hvis den viser for høyt)</T>
        <Row>{[1, 2, 10].map(x => <Button key={x} label={String(x)} on={scale === x} onPress={() => setScale(x)} />)}</Row>
        <Big label="Legg til" onPress={add} />
        {sent && <T mut>Sendt til huben. Enheten dukker opp under «Hjem».</T>}
      </Card>
    </View>
  );
}

function NewHub({ home, run, back }) {
  const [near, setNear] = useState([]);
  useEffect(() => {
    let on = true;
    const look = () => api('GET', '/api/nearby').then(r => { if (on) setNear(r.hubs || []); }).catch(() => {});
    look(); const t = setInterval(look, 3000);
    return () => { on = false; clearInterval(t); };
  }, []);
  const claim = async hubId => { const ok = await run('POST', '/api/claim', { homeId: home.id, hubId }); if (ok !== false) back(); return ok; };
  return (
    <View>
      <Head title="Ny hub" back={back} />
      <Card style={{ gap: 16 }}>
        <View style={{ alignItems: 'center' }}><View style={s.core}><Icon name="hub" size={44} /></View></View>
        <Steps list={['Koble huben til strøm og nettverkskabel.', 'Vent et par minutter, og trykk kort på funksjonsknappen.', 'Huben dukker opp her. Trykk «Legg til».']} />
        {near.map(id => <Big key={id} label={'Legg til ' + id} onPress={() => claim(id)} />)}
        {!near.length && <T mut>Leter etter huben …</T>}
      </Card>
      <Card>
        <T mut>Dukker den ikke opp? Telefonen må være på samme nett. Du kan også skrive inn hub-ID:</T>
        <Add placeholder="CUBE-XXXX-XXXX" autoCapitalize="characters" onAdd={claim} />
      </Card>
    </View>
  );
}

export function AddScreen({ home, run }) {
  const [open, setOpen] = useState(null), [hubId, setHubId] = useState(null), [note, setNote] = useState('');
  useEffect(() => { setOpen(null); setNote(''); }, [home?.id]);
  if (!home) return null;
  const back = () => setOpen(null);
  const hub = home.hubs.find(h => h.id === hubId) || home.hubs.find(h => h.online) || home.hubs[0];
  if (open === 'hub') return <NewHub home={home} run={run} back={back} />;
  const type = TYPES.find(t => t.id === open);
  if (type && hub) return type.id === 'tuya' ? <Tuya hub={hub} run={run} back={back} /> : <Pair type={type} hub={hub} home={home} run={run} back={back} />;
  const usable = t => hub && (!t.feature || hub.features?.includes(t.feature));
  const pick = t => {
    if (!hub) return setNote('Legg til en hub først.');
    if (!usable(t)) return setNote(`${t.label} er ikke slått på i denne huben.`);
    if (!hub.online) return setNote('Huben er frakoblet. Sjekk strøm og nettverkskabel.');
    setNote(''); setOpen(t.id);
  };
  return (
    <View>
      <Text style={[s.title, { marginBottom: 10 }]}>Legg til enhet</Text>
      {home.hubs.length > 1 && <Row style={{ flexWrap: 'wrap', marginBottom: 8 }}>{home.hubs.map(h => <Button key={h.id} label={h.id} on={h.id === hub.id} onPress={() => setHubId(h.id)} />)}</Row>}
      {hub ? <Row style={{ marginBottom: 12 }}><View style={[s.dot, { backgroundColor: hub.online ? C.ok : C.bad }]} /><T mut>{hub.online ? 'Hub på nett' : 'Hub frakoblet'} · {hub.id}</T></Row>
        : <Card style={{ gap: 10 }}><T>Start med huben. Alt annet kobles til den.</T><Big label="Legg til hub" onPress={() => setOpen('hub')} /></Card>}
      {!!note && <Card style={{ borderColor: C.warn }}><T>{note}</T></Card>}
      <View style={s.grid}>
        {TYPES.map(t => <Tile key={t.id} icon={t.id} label={t.label} sub={t.sub} dim={!usable(t)} onPress={() => pick(t)} />)}
        <Tile icon="hub" label="Hub" sub="Cube" onPress={() => setOpen('hub')} />
      </View>
      {home.hubs.some(h => h.features?.includes('zwave')) && <Button label="Fjern en Z-Wave-enhet" onPress={() => run('POST', `/api/hubs/${enc(hub.id)}/zwave`, { exclude: true })} />}
      <Title>Rom</Title>
      <Card>
        {home.rooms.map(r => <Row key={r.id} style={{ justifyContent: 'space-between' }}><T>{r.name}</T><Confirm label="Fjern" question="Fjerne rommet?" onYes={() => run('DELETE', '/api/rooms/' + r.id)} /></Row>)}
        <Add placeholder="Nytt rom, f.eks. Stue" onAdd={name => run('POST', '/api/rooms', { homeId: home.id, name })} />
      </Card>
    </View>
  );
}

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10, marginBottom: 6 },
  tile: { width: '48.5%', backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.line, paddingVertical: 18, alignItems: 'center', gap: 4 },
  badge: { width: 56, height: 56, borderRadius: 28, backgroundColor: C.sage, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  tileLabel: { color: C.fg, fontSize: 15, fontWeight: '600' }, tileSub: { color: C.mut, fontSize: 12 },
  title: { color: C.fg, fontSize: 20, fontWeight: '700' },
  back: { width: 38, height: 38, borderRadius: 19, backgroundColor: C.card, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  num: { width: 26, height: 26, borderRadius: 13, backgroundColor: C.lime, alignItems: 'center', justifyContent: 'center' }, numText: { color: C.fg, fontWeight: '700', fontSize: 13 },
  big: { backgroundColor: C.blue, borderRadius: 24, paddingVertical: 14, alignItems: 'center' }, bigText: { color: '#FFFFFF', fontSize: 16, fontWeight: '600' },
  radar: { width: 180, height: 180, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: 120, height: 120, borderRadius: 60, borderWidth: 3, borderColor: C.blue },
  core: { width: 92, height: 92, borderRadius: 46, backgroundColor: C.sage, alignItems: 'center', justifyContent: 'center' },
  ok: { width: 64, height: 64, borderRadius: 32, backgroundColor: C.lime, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 9, height: 9, borderRadius: 5 },
});
