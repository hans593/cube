// Kundesidene etter designforslaget: Hjem, romsiden, Ukeplan, valg av bolig og Mer.
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { C, KINDS, MAX, MIN } from './theme';
import { Icon, Scene } from './art';
import { Controls, Plan } from './screens';
import { Device as Linked, IntegrationSummary, useIntegrations } from './integrations';
import { Add, Button, Card, Confirm, Input, Row, T, Title } from './ui';

const enc = encodeURIComponent;
const devPath = d => `/api/devices/${enc(d.hubId)}/${enc(d.ieee)}`;
export const keyOf = d => d.hubId + d.ieee;
const isClimate = d => d.kind === 'termostat' || d.kind === 'viftekonvektor';
const temp = v => (typeof v === 'number' ? v.toFixed(1).replace('.', ',') + '°' : '–');
const short = v => (typeof v === 'number' ? v.toLocaleString('nb-NO', { maximumFractionDigits: 1 }) + '°' : '–');
const roomIcon = name => (/stue/i.test(name) ? 'Sofa' : /bad|dusj/i.test(name) ? 'Bath' : /sov/i.test(name) ? 'BedDouble' : /kjøkken/i.test(name) ? 'CookingPot' : 'House');
// Ønsket temperatur slik den er nå: en endring som venter vises til termostaten har svart.
const wantedOf = d => (d.command && d.command.state !== 'ubekreftet' ? d.command.value : d.state?.setpoint);

// Ekstra målinger, bare når termostaten faktisk melder dem.
const CALIBRATION = 'local_temperature_calibration';
const humidityOf = d => (typeof d.state?.values?.humidity === 'number' ? Math.round(d.state.values.humidity) : null);
const extrasOf = d => [humidityOf(d) != null && `fukt ${humidityOf(d)} %`, d.state?.battery != null && `batteri ${d.state.battery} %`].filter(Boolean).join(' · ');

// Det viktigste om enheten akkurat nå. Ingenting påstås som vi ikke vet.
function statusOf(d, hub) {
  const s = d.state || {};
  if (hub && !hub.online) return { text: 'Hub frakoblet', color: C.bad };
  if (s.age > 3600) return { text: 'Gamle målinger', color: C.warn };
  if (d.command?.state === 'ubekreftet') return { text: 'Ikke bekreftet', color: C.warn };
  if (d.command?.state === 'venter') return { text: 'Venter på termostaten' };
  if (s.values?.tilkobling && s.values.tilkobling !== 'Tilkoblet') return { text: 'Ikke tilkoblet' };
  if (s.values?.av_pa === 'Av') return { text: 'Av' };
  if (typeof s.temp !== 'number') return { text: 'Ukjent' };
  if (s.heating) return { text: 'Varmer', color: C.heat, flame: true };
  if (typeof s.setpoint !== 'number') return { text: 'Romtemperatur' };
  if (s.values?.system_mode === 'off') return { text: 'Av' };
  if (s.temp >= s.setpoint - 0.2) return { text: 'Varmt nok' };
  // Noen termostater (f.eks. Saswell) melder ikke om de varmer. Da sier vi bare at rommet er kjøligere enn ønsket.
  return { text: s.heating === false ? 'Varmer ikke' : 'Under ønsket' };
}
const Status = ({ st }) => (
  <Row style={{ gap: 4 }}>
    {st.flame && <Icon name="Flame" size={16} color={C.heat} />}
    <Text style={[s.small, st.color && { color: st.color }]}>{st.text}</Text>
  </Row>
);

export function Header({ title, icon, back }) {
  return (
    <View style={[s.between, { marginBottom: 14 }]}>
      <Pressable accessibilityRole="button" accessibilityLabel="Tilbake" onPress={back} style={s.circle}><Icon name="ChevronLeft" /></Pressable>
      <Row style={{ flex: 1, justifyContent: 'center' }}>{!!icon && <Icon name={icon} />}<Text style={s.heading} numberOfLines={2}>{title}</Text></Row>
      <View style={{ width: 44 }} />
    </View>
  );
}

export function Brand({ right }) {
  return (
    <View style={s.between}>
      <Row><Icon name="Box" color="#FFFFFF" /><Text style={[s.bold, { color: '#FFFFFF' }]}>SmartHeat</Text></Row>
      {!!right && <Text style={{ color: '#FFFFFF' }}>{right}</Text>}
    </View>
  );
}

function Hero({ home, demo, choose }) {
  const hubs = home?.hubs || [], up = hubs.filter(h => h.online).length;
  const net = !home ? '' : !hubs.length ? 'Ingen hub' : up === hubs.length ? '● På nett' : up ? '● Delvis på nett' : '○ Frakoblet';
  return (
    <View style={s.hero}>
      <Scene name={home?.scene} />
      <Brand right={demo ? 'Demo · ingenting lagres' : net} />
      <Pressable accessibilityRole="button" accessibilityLabel={home ? 'Velg bolig, nå ' + home.name : 'Legg til bolig'} onPress={choose} style={s.homeName}>
        <Text style={{ color: '#FFFFFF', fontSize: 31, fontWeight: '700', flexShrink: 1 }} numberOfLines={2}>{home ? home.name : 'Velkommen'}</Text>
        <Icon name="ChevronDown" color="#FFFFFF" />
      </Pressable>
      {home?.outdoor != null && (
        <Row><Icon name={home.outdoor < 0 ? 'Snowflake' : 'Cloud'} color="#FFFFFF" size={18} /><Text style={{ color: '#FFFFFF', fontSize: 16 }}>{short(Math.round(home.outdoor))} ute</Text></Row>
      )}
    </View>
  );
}

function Line({ d, title, sub, icon, hub, open, border }) {
  const climate = isClimate(d), st = statusOf(d, hub), extras = climate ? extrasOf(d) : '';
  const label = [title, sub, climate ? `målt ${temp(d.state?.temp)}, ønsket ${short(wantedOf(d))}` : KINDS[d.kind], st.text, extras].filter(Boolean).join(', ');
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={open} style={({ pressed }) => [s.item, border && s.border, pressed && { opacity: 0.6 }]}>
      <View style={s.tile}><Icon name={icon} /></View>
      <View style={{ flex: 1 }}>
        <Text style={s.bold}>{title}</Text>
        {!!sub && <Text style={s.small}>{sub}</Text>}
        {climate ? <Status st={st} /> : <Text style={s.small}>{KINDS[d.kind]}{d.state?.link != null ? ` · signal ${d.state.link}` : ''}</Text>}
        {!!extras && <Text style={s.small}>{extras}</Text>}
      </View>
      {climate && (
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={s.number}>{temp(d.state?.temp)}</Text>
          <Text style={s.small}>Ønsket {short(wantedOf(d))}</Text>
        </View>
      )}
      <Icon name="ChevronRight" size={17} />
    </Pressable>
  );
}

// En enhet fra en integrasjon som er lagt i et rom. Trykk for å stille, se historikk eller flytte.
function Refresh({ load }) {
  const [busy, setBusy] = useState(false);
  return <Button label={busy ? 'Henter …' : 'Oppdater nå'} a11y="Hent ferske tall fra tilkoblede tjenester" disabled={busy} onPress={() => { setBusy(true); load(true).finally(() => setBusy(false)); }} />;
}

function LinkedLine({ room, d, provider, home, load, border }) {
  const [open, setOpen] = useState(false);
  const value = d.log?.room ?? d.log?.floor;
  return (
    <View style={border && s.border}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${room.name}, ${d.name}, ${d.text}`} accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={s.item}>
        <View style={s.tile}><Icon name={roomIcon(room.name)} /></View>
        <View style={{ flex: 1 }}>
          <Text style={s.bold}>{room.name}</Text>
          <Text style={s.small}>{d.name}</Text>
          {value === undefined || value === null ? <Text style={s.small}>{d.text}</Text> : d.log.floor != null && <Text style={s.small}>Gulv {short(d.log.floor)}</Text>}
        </View>
        {value != null && <View style={{ alignItems: 'flex-end' }}>
          <Text style={s.number}>{temp(value)}</Text>
          {d.log.setpoint != null && <Text style={s.small}>Ønsket {short(d.log.setpoint)}</Text>}
        </View>}
        <Icon name={open ? 'ChevronDown' : 'ChevronRight'} size={17} />
      </Pressable>
      {open && <View style={{ paddingHorizontal: 12, paddingBottom: 14, gap: 8 }}><Linked url={'/api/integrations/' + home.id} provider={provider} d={d} onDone={load} rooms={home.rooms} /></View>}
    </View>
  );
}

export function Overview({ home, demo, run, suggestions = [], choose, open, addHub }) {
  const hubOf = d => home.hubs.find(h => h.id === d.hubId);
  const [items, load] = useIntegrations(home);
  const linked = items.flatMap(i => i.devices.map(d => ({ d, provider: i.provider })));
  // Én rad per varmeenhet. Står det flere i samme rom, vises alle med hvert sitt navn.
  const rooms = home ? [...home.rooms, { id: null, name: 'Uten rom' }] : [];
  const lines = rooms.flatMap(r => {
    const list = home.devices.filter(d => d.roomId === r.id && isClimate(d));
    const extra = r.id === null ? [] : linked.filter(x => x.d.roomId === r.id).map(x => ({ linked: x, room: r }));
    if (!list.length && !extra.length && r.id !== null) return [{ empty: r }];
    return [...list.map(d => ({ d, title: r.id === null ? d.name : r.name, sub: r.id !== null && (list.length > 1 || (d.name !== d.model && d.name !== d.ieee)) ? d.name : null, icon: roomIcon(r.id === null ? d.name : r.name) })), ...extra];
  });
  const others = home ? home.devices.filter(d => !isClimate(d)) : [];
  return (
    <View>
      <Hero home={home} demo={demo} choose={choose} />
      <View style={s.body}>
        {!home && <Card><T>Lag et hjem først.</T><Button label="+ Nytt hjem" on onPress={choose} /></Card>}
        {home && !home.hubs.length && <Card><T>Start med huben. Alt annet kobles til den.</T><Button label="Legg til hub" on onPress={addHub} /></Card>}
        {home && suggestions.map(x => {
          const d = home.devices.find(y => y.hubId === x.hub_id && y.ieee === x.ieee);
          return !d ? null : (
            <Card key={x.id}>
              <T style={{ fontWeight: '600' }}>Forslag: {d.name} til {short(x.value)}</T>
              <T mut>{x.reason}</T>
              <Row><Button label="Godkjenn" on onPress={() => run('POST', '/api/suggestions/' + x.id, { approve: true })} /><Button label="Avvis" onPress={() => run('POST', '/api/suggestions/' + x.id, { approve: false })} /></Row>
            </Card>
          );
        })}
        {!!lines.length && <Title>Rom</Title>}
        {!!lines.length && (
          <View style={s.panel}>
            {lines.map((x, i) => x.linked
              ? <LinkedLine key={x.linked.provider + x.linked.d.id} {...x.linked} room={x.room} home={home} load={load} border={i > 0} />
              : x.empty
              ? <View key={'r' + x.empty.id} style={[s.item, i > 0 && s.border]}><View style={s.tile}><Icon name={roomIcon(x.empty.name)} /></View><View style={{ flex: 1 }}><Text style={s.bold}>{x.empty.name}</Text><Text style={s.small}>Ingen termostat i rommet</Text></View></View>
              : <Line key={keyOf(x.d)} {...x} hub={hubOf(x.d)} border={i > 0} open={() => open(x.d)} />)}
          </View>
        )}
        {home && home.hubs.length > 0 && !home.devices.length && <Card><T>Ingen enheter ennå.</T><T mut>Gå til Mer → Legg til for å koble til termostater.</T></Card>}
        {!!others.length && <>
          <Title>Andre enheter</Title>
          <View style={s.panel}>{others.map((d, i) => <Line key={keyOf(d)} d={d} title={d.name} icon={d.kind === 'repeater' ? 'Wifi' : 'Box'} hub={hubOf(d)} border={i > 0} open={() => open(d)} />)}</View>
        </>}
        {home?.mine && <IntegrationSummary key={home.id} home={home} items={items} load={load} />}
        {home?.mine && items.length > 0 && <Refresh load={load} />}
      </View>
    </View>
  );
}

function Facts({ d }) {
  const st = d.state || {}, humidity = humidityOf(d);
  const rows = [
    ['Varmer nå', typeof st.heating === 'boolean' ? (st.heating ? 'Ja' : 'Nei') : null],
    ['Luftfuktighet', humidity != null ? humidity + ' %' : null],
    ['Batteri', st.battery != null ? st.battery + ' %' : null],
  ].filter(r => r[1] !== null);
  return rows.map(([label, value]) => (
    <View key={label} style={[s.between, { width: '100%' }]}><T mut>{label}</T><Text style={s.bold}>{value}</Text></View>
  ));
}

// Sonene på en styringsenhet (Engo ECB62-ZB): hvilke som får varme akkurat nå.
const ZONES = ['1', '2', '3', '4', '5', '6', 'a', 'b'];
function Zones({ d }) {
  const v = d.state?.values || {};
  const list = ZONES.filter(z => v['zone_' + z] !== undefined || v[`zone_${z}_linked`] !== undefined);
  const row = (key, label, note, on) => (
    <View key={key} style={s.between}>
      <View style={{ flex: 1 }}><T>{label}</T>{!!note && <T mut>{note}</T>}</View>
      <Text style={[s.bold, on === 'ON' && { color: C.heat }]}>{on === 'ON' ? 'På' : on === 'OFF' ? 'Av' : '–'}</Text>
    </View>
  );
  return (
    <Card style={{ gap: 10 }}>
      <Text style={s.bold}>Soner</Text>
      {!list.length && <T mut>Venter på første melding fra styringsenheten.</T>}
      {list.map(z => row(z, (v[`zone_${z}_name`] || 'Sone ' + z.toUpperCase()),
        v[`zone_${z}_linked`] === 'ON' ? 'Termostat koblet' : v[`zone_${z}_linked`] === 'OFF' ? 'Ingen termostat koblet' : null, v['zone_' + z]))}
      {v.pump_state !== undefined && row('pump', 'Pumpe', null, v.pump_state)}
      {v.boiler_state !== undefined && row('boiler', 'Varmekilde', null, v.boiler_state)}
    </Card>
  );
}

// Justerer termostatens egen måling. Vises bare for termostater som tilbyr det.
function Calibration({ d, run }) {
  const c = d.controls?.find(x => x.p === CALIBRATION && x.access & 2);
  const [sent, setSent] = useState(null);
  if (!c) return null;
  const reported = d.state?.values?.[CALIBRATION];
  const value = sent ?? (typeof reported === 'number' ? reported : 0), by = c.step || 1;
  const set = async next => {
    const v = Math.round(next * 10) / 10;
    setSent(v);
    if ((await run('POST', devPath(d) + '/set', { property: c.p, value: v })) === false) setSent(null);
  };
  const button = (dir, icon, label) => {
    const next = value + dir * by, off = (c.min != null && next < c.min) || (c.max != null && next > c.max);
    return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={off} onPress={() => set(next)} style={[s.step, off && { opacity: 0.4 }]}><Icon name={icon} /></Pressable>;
  };
  return (
    <Card style={{ alignItems: 'center' }}>
      <Text style={s.bold}>Kalibrering</Text>
      <T mut style={{ textAlign: 'center' }}>Viser termostaten feil temperatur, kan du rette den her.</T>
      <View style={[s.between, { width: '100%' }]}>
        {button(-1, 'Minus', 'Mindre kalibrering')}
        <Text accessibilityLiveRegion="polite" style={[s.number, { fontSize: 30 }]}>{(value > 0 ? '+' : '') + short(value)}</Text>
        {button(1, 'Plus', 'Mer kalibrering')}
      </View>
      {sent !== null && sent !== reported && <T mut>Sendt. Venter på termostaten.</T>}
    </Card>
  );
}

export function DevicePage({ d, home, run, back }) {
  const [draft, setDraft] = useState(null), [busy, setBusy] = useState(false), [name, setName] = useState(d.name);
  const st = d.state || {}, climate = isClimate(d), hub = home.hubs.find(h => h.id === d.hubId), cmd = d.command;
  const current = wantedOf(d), value = draft ?? current ?? 20, changed = draft !== null && draft !== current;
  const step = by => setDraft(Math.min(MAX, Math.max(MIN, value + by)));
  const send = async v => { setBusy(true); if ((await run('POST', devPath(d) + '/setpoint', { value: v })) !== false) setDraft(null); setBusy(false); };
  const room = home.rooms.find(r => r.id === d.roomId);
  return (
    <View>
      <Header title={d.name} icon={roomIcon(room?.name || d.name)} back={back} />
      <T mut style={{ textAlign: 'center', marginBottom: 10 }}>{[room?.name, KINDS[d.kind], d.model].filter(Boolean).join(' · ')}</T>
      {st.age > 3600 && <Card><T style={{ color: C.warn }}>Ikke hørt fra enheten på {Math.floor(st.age / 3600)} t. Målingene kan være gamle.</T></Card>}
      {climate && (
        <Card style={{ alignItems: 'center', padding: 20 }}>
          <Text style={s.bold}>Temperatur nå</Text>
          <Text style={[s.number, { fontSize: 58 }]}>{temp(st.temp)}</Text>
          <Status st={statusOf(d, hub)} />
          <Facts d={d} />
          <View style={[s.border, { width: '100%', marginVertical: 6 }]} />
          <Text style={s.bold}>Ønsket temperatur</Text>
          <View style={[s.between, { width: '100%' }]}>
            <Pressable accessibilityRole="button" accessibilityLabel="Senk en halv grad" disabled={value <= MIN} onPress={() => step(-0.5)} style={[s.step, value <= MIN && { opacity: 0.4 }]}><Icon name="Minus" /></Pressable>
            <Text accessibilityLiveRegion="polite" style={[s.number, { fontSize: 35, flexShrink: 1 }]}>{temp(value)}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Øk en halv grad" disabled={value >= MAX} onPress={() => step(0.5)} style={[s.step, value >= MAX && { opacity: 0.4 }]}><Icon name="Plus" /></Pressable>
          </View>
          <T mut style={{ textAlign: 'center' }}>{d.plan?.on ? 'Gjelder til neste skifte i tidsplanen.' : 'Gjelder til du endrer den igjen.'}</T>
          <Pressable accessibilityRole="button" disabled={!changed || busy} onPress={() => send(draft)} style={[s.primary, (!changed || busy) && { opacity: 0.4 }]}>
            <Text style={s.primaryText}>{busy ? 'Sender …' : changed ? 'Sett ' + temp(draft) : 'Velg ny temperatur'}</Text>
          </Pressable>
          {cmd?.state === 'venter' && <T mut>Sendt {temp(cmd.value)}. Venter på at termostaten bekrefter.</T>}
          {cmd?.state === 'bekreftet' && <T style={{ color: C.ok }}>Termostaten har bekreftet {temp(cmd.value)}.</T>}
          {cmd?.state === 'ubekreftet' && <>
            <T style={{ color: C.warn, textAlign: 'center' }}>Termostaten har ikke bekreftet {temp(cmd.value)}. Den står på {temp(st.setpoint)}. Sjekk at den har strøm.</T>
            <Button label="Send på nytt" onPress={() => send(cmd.value)} />
          </>}
        </Card>
      )}
      {climate && <Calibration d={d} run={run} />}
      {d.model === 'ECB62-ZB' && <Zones d={d} />}
      {climate && <Card><Plan key={JSON.stringify(d.plan)} d={d} run={run} /></Card>}
      {(d.controls?.length > 0 || st.values) && <Card><Controls d={d} run={run} /></Card>}
      <Card>
        <Row><View style={{ flex: 1 }}><Input value={name} onChangeText={setName} accessibilityLabel="Navn" /></View><Button label="Lagre navn" onPress={() => run('PATCH', devPath(d), { name })} /></Row>
        <T mut>Rom</T>
        <Row style={{ flexWrap: 'wrap' }}>{[{ id: null, name: 'Uten rom' }, ...home.rooms].map(r => <Button key={String(r.id)} label={r.name} on={d.roomId === r.id} onPress={() => run('PATCH', devPath(d), { roomId: r.id, ...(name.trim() && name.trim() !== d.name && { name: name.trim() }) })} />)}</Row>
        <T mut>Type (foreslått: {KINDS[d.autoKind]})</T>
        <Row style={{ flexWrap: 'wrap' }}>{Object.entries(KINDS).map(([k, l]) => <Button key={k} label={l} on={d.kind === k} onPress={() => run('PATCH', devPath(d), { kind: k })} />)}</Row>
        <Confirm label="Fjern enheten" question="Fjerne fra huben?" onYes={async () => { if ((await run('DELETE', devPath(d))) !== false) back(); }} />
      </Card>
    </View>
  );
}

// Samme tider for alle rom, eller egne per enhet. Serveren har i dag ett intervall per dag, likt hele uken.
function WholeHome({ list, run }) {
  const first = list.find(d => d.plan?.on)?.plan || { from: '07:00', to: '22:00', comfort: 22, eco: 19 };
  const [v, setV] = useState({ from: first.from, to: first.to, comfort: String(first.comfort), eco: String(first.eco) });
  const [note, setNote] = useState('');
  const n = x => Number(x.replace(',', '.'));
  const save = async () => {
    setNote('Lagrer …');
    for (const d of list) if ((await run('POST', devPath(d) + '/plan', { on: true, from: v.from, to: v.to, comfort: n(v.comfort), eco: n(v.eco) })) === false) return setNote('Stoppet ved ' + d.name + '. Rommene før er lagret.');
    setNote('Lagret for alle rom.');
  };
  const field = (key, label, icon) => (
    <View style={{ flex: 1, gap: 4 }}>
      <Row style={{ gap: 4 }}><Icon name={icon} size={18} /><T mut>{label}</T></Row>
      <Input value={v[key]} onChangeText={x => setV({ ...v, [key]: x })} accessibilityLabel={label} />
    </View>
  );
  return (
    <Card>
      <Text style={s.bold}>Alle rom</Text>
      <Row>{field('from', 'Hjemme fra', 'Sun')}{field('to', 'Natt fra', 'Moon')}</Row>
      <Row>{field('comfort', 'Hjemme °C', 'Sun')}{field('eco', 'Natt °C', 'Moon')}</Row>
      <Confirm label="Lagre for alle rom" question="Erstatte tidsplanen i alle rom?" onYes={save} />
      {!!note && <T mut>{note}</T>}
    </Card>
  );
}

export function Week({ home, run }) {
  const [open, setOpen] = useState(null);
  const list = home ? home.devices.filter(isClimate) : [];
  return (
    <View>
      <Row style={{ marginBottom: 4 }}><Icon name="CalendarDays" /><Text style={s.heading}>Ukeplan</Text></Row>
      <T mut style={{ marginBottom: 12 }}>{home ? home.name + ' · ' : ''}Samme tider alle dager. Huben starter tidligere når det er kaldt.</T>
      {!list.length && <Card><T>Ingen termostater ennå.</T></Card>}
      {list.length > 1 && <WholeHome list={list} run={run} />}
      {!!list.length && <View style={s.panel}>
        {list.map((d, i) => {
          const room = home.rooms.find(r => r.id === d.roomId), on = open === keyOf(d);
          return (
            <View key={keyOf(d)} style={i > 0 && s.border}>
              <Pressable accessibilityRole="button" accessibilityState={{ expanded: on }} onPress={() => setOpen(on ? null : keyOf(d))} style={s.item}>
                <View style={s.tile}><Icon name={roomIcon(room?.name || d.name)} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={s.bold}>{d.name}</Text>
                  <Text style={s.small}>{d.plan?.on ? `${short(d.plan.comfort)} fra ${d.plan.from} til ${d.plan.to}, ellers ${short(d.plan.eco)}` : 'Ingen tidsplan'}</Text>
                </View>
                <Icon name={on ? 'ChevronDown' : 'ChevronRight'} size={17} />
              </Pressable>
              {on && <View style={{ paddingHorizontal: 12, paddingBottom: 14 }}><Plan key={JSON.stringify(d.plan)} d={d} run={run} /></View>}
            </View>
          );
        })}
      </View>}
    </View>
  );
}

export function Places({ homes, home, pick, add, back }) {
  return (
    <View>
      <Header title="Velg bolig" icon="House" back={back} />
      {!!homes.length && <View style={[s.panel, { marginBottom: 12 }]}>
        {homes.map((h, i) => (
          <Pressable key={h.id} accessibilityRole="button" accessibilityState={{ selected: h.id === home?.id }} onPress={() => pick(h.id)} style={[s.item, i > 0 && s.border]}>
            <Text style={[s.bold, { flex: 1 }]}>{h.name}</Text>{h.id === home?.id && <Icon name="Check" />}
          </Pressable>
        ))}
      </View>}
      <Card><T>+ Nytt hjem</T><Add placeholder="Navn, f.eks. Hytta" onAdd={add} /></Card>
    </View>
  );
}

export function Menu({ items }) {
  return (
    <View>
      <Row style={{ marginBottom: 12 }}><Icon name="Ellipsis" /><Text style={s.heading}>Mer</Text></Row>
      <View style={s.panel}>
        {items.map(([icon, title, sub, go], i) => (
          <Pressable key={title} accessibilityRole="button" accessibilityLabel={title} onPress={go} style={[s.item, i > 0 && s.border]}>
            <View style={s.tile}><Icon name={icon} /></View>
            <View style={{ flex: 1 }}><Text style={s.bold}>{title}</Text><Text style={s.small}>{sub}</Text></View>
            <Icon name="ChevronRight" size={17} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  hero: { minHeight: 228, padding: 18, paddingBottom: 70 },
  homeName: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', marginTop: 10, minHeight: 44, maxWidth: '100%' },
  body: { paddingHorizontal: 15, paddingTop: 4 },
  panel: { borderRadius: 19, backgroundColor: C.card },
  item: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 11, paddingVertical: 14, minHeight: 44 },
  border: { borderTopWidth: 1, borderTopColor: C.line },
  tile: { width: 42, height: 42, borderRadius: 14, backgroundColor: C.sage, alignItems: 'center', justifyContent: 'center' },
  circle: { width: 44, height: 44, borderRadius: 22, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  step: { width: 52, height: 52, borderRadius: 26, backgroundColor: C.lime, alignItems: 'center', justifyContent: 'center' },
  primary: { alignSelf: 'stretch', minHeight: 48, borderRadius: 14, backgroundColor: C.blue, alignItems: 'center', justifyContent: 'center', padding: 12 },
  primaryText: { color: '#FFFFFF', fontSize: 18, fontWeight: '600', textAlign: 'center' },
  heading: { fontSize: 22, fontWeight: '700', color: C.fg, letterSpacing: -0.4, flexShrink: 1 },
  bold: { fontSize: 18, fontWeight: '600', color: C.fg },
  small: { fontSize: 14, color: C.mut },
  number: { fontSize: 24, fontWeight: '600', color: C.fg, fontVariant: ['tabular-nums'] },
});
