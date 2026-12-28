// Andre integrasjoner: valgfritt, og hver bruker kobler til sin egen konto. Plejd og Zaptec kan styres.
import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { api } from './api';
import { C } from './theme';
import { Button, Card, Confirm, Input, Row, T, Title } from './ui';

// Feltene må stemme med server/integrations.js. secret = skjules når man skriver.
const LIST = {
  plejd: { name: 'Plejd (termostater)', control: true, fields: [['username', 'E-post hos Plejd'], ['password', 'Passord', true]], help: 'Anlegget må ha gatewayen GWY-01. Koblingen er ikke laget av Plejd og kan slutte å virke.' },
  zaptec: { name: 'Zaptec (elbillader)', control: true, fields: [['username', 'E-post hos Zaptec'], ['password', 'Passord', true]] },
  tibber: { name: 'Tibber (strøm)', fields: [['token', 'Tilgangstoken', true]], help: 'Tokenet lager du på developer.tibber.com.' },
  gardena: { name: 'Gardena (hage)', fields: [['clientId', 'Application key'], ['clientSecret', 'Application secret', true]], help: 'Nøklene lager du på developer.husqvarnagroup.cloud. Koble appen til Authentication API og GARDENA smart system API.' },
};

// Siste to døgn. Gulv er hel linje, rom er stiplet. Hull i målingene (over 45 min) tegnes ikke over.
function History({ rows }) {
  const values = rows.flatMap(r => [r.floor, r.room]).filter(v => v !== null);
  const from = Date.parse(rows[0]?.at), to = Date.parse(rows[rows.length - 1]?.at);
  if (values.length < 2 || !(to > from)) return <T mut>Ingen historikk ennå. Den lagres hvert kvarter.</T>;
  const low = Math.floor(Math.min(...values) - 1), high = Math.ceil(Math.max(...values) + 1);
  const line = key => rows.filter(r => r[key] !== null).map((r, i, list) => {
    const t = Date.parse(r.at), gap = i === 0 || t - Date.parse(list[i - 1].at) > 2700000;
    return `${gap ? 'M' : 'L'}${((t - from) / (to - from) * 300).toFixed(1)} ${((high - r[key]) / (high - low) * 100).toFixed(1)}`;
  }).join(' ');
  const clock = t => new Date(t).toLocaleString('nb-NO', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  return (
    <View>
      <T mut>{high} °C</T>
      <Svg width="100%" height={120} viewBox="0 0 300 100" preserveAspectRatio="none" accessibilityLabel={`Temperatur mellom ${low} og ${high} grader`}>
        <Path d={line('floor')} stroke={C.heat} strokeWidth="2" fill="none" />
        <Path d={line('room')} stroke={C.blue} strokeWidth="2" strokeDasharray="5 4" fill="none" />
      </Svg>
      <Row style={{ justifyContent: 'space-between' }}><T mut>{low} °C · {clock(from)}</T><T mut>{clock(to)}</T></Row>
      <Row style={{ flexWrap: 'wrap' }}><T style={{ color: C.heat }}>━ Gulv</T><T style={{ color: C.blue }}>┅ Rom</T></Row>
    </View>
  );
}

// Én enhet. Termostater som kan stilles får − og +, og må bekreftes før noe sendes.
export function Device({ url, provider, d, onDone, rooms }) {
  const [value, setValue] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [rows, setRows] = useState(null), [picking, setPicking] = useState(false);
  const save = async change => { try { await api('POST', url + '/' + provider, { device: d.id, ...change }); setPicking(false); await onDone(); } catch (e) { setError(e.message); } };
  const [name, setName] = useState(d.name);
  const history = async () => {
    if (rows) return setRows(null);
    try { setRows((await api('GET', `${url}/${provider}/history`)).rows.filter(r => r.device === d.id)); } catch (e) { setError(e.message); }
  };
  const shown = value ?? d.set?.value;
  const step = n => setValue(Math.min(d.set.max, Math.max(d.set.min, shown + n)));
  const send = async (next = shown) => {
    setBusy(true); setError('');
    try { await api('POST', url + '/' + provider, { device: d.id, value: next }); await onDone(); setValue(null); }
    catch (e) { setError(e.message); }
    setBusy(false);
  };
  return (
    <View>
      <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}><T>{d.name}</T><T mut>{d.text}</T></Row>
      {!!d.set && <Row style={{ flexWrap: 'wrap' }}>
        <Button label="−" a11y={'Senk ' + d.name} disabled={busy} onPress={() => step(-1)} />
        <T>{shown} °C</T>
        <Button label="+" a11y={'Øk ' + d.name} disabled={busy} onPress={() => step(1)} />
        {value !== null && value !== d.set.value && <Confirm label={busy ? 'Sender …' : 'Sett ' + value + ' °C'} question={`Stille ${d.name} til ${value} °C?`} onYes={() => send()} />}
      </Row>}
      {d.actions?.map(a => <Confirm key={a.value} label={busy ? 'Sender …' : a.label} question={`${a.label} på ${d.name}?`} onYes={() => send(a.value)} />)}
      {provider === 'plejd' && <Button label={rows ? 'Skjul historikk' : 'Vis historikk'} a11y={'Historikk for ' + d.name} onPress={history} />}
      {!!rows && <History rows={rows} />}
      {rooms?.length > 0 && <Button label={(rooms.find(r => r.id === d.roomId)?.name || 'Velg rom') + (picking ? '  ▴' : '  ▾')} a11y={'Rom for ' + d.name} onPress={() => setPicking(!picking)} />}
      {picking && <Row style={{ flexWrap: 'wrap' }}>{[{ id: null, name: 'Uten rom' }, ...rooms].map(r => <Button key={String(r.id)} label={r.name} on={(d.roomId ?? null) === r.id} onPress={() => save({ roomId: r.id })} />)}</Row>}
      {picking && <Row><View style={{ flex: 1 }}><Input value={name} onChangeText={setName} accessibilityLabel={'Navn på ' + d.name} /></View><Button label="Lagre navn" onPress={() => save({ name })} /></Row>}
      {!!error && <T style={{ color: C.bad }}>{error}</T>}
    </View>
  );
}

// Hjem-siden henter det samme, bare for egne hjem med tilkobling. Feil her skal ikke forstyrre varmen.
export function useIntegrations(home) {
  const id = home?.mine ? home.id : null;
  const [data, setData] = useState({ id: null, items: [] });
  const load = useCallback(fresh => (id === null ? Promise.resolve() : api('GET', '/api/integrations/' + id + (fresh === true ? '/fresh' : '')).then(r => setData({ id, items: r.items || [] })).catch(() => {})), [id]);
  useEffect(() => { load(); const t = setInterval(load, 60000); return () => clearInterval(t); }, [load]);
  return [data.id === id ? data.items : [], load];
}

// Enhetene som ikke er lagt i et rom. De med rom vises sammen med rommene.
export function IntegrationSummary({ home, items, load }) {
  return items.map(i => {
    const devices = i.devices.filter(d => !home.rooms.some(r => r.id === d.roomId));
    if (!devices.length && !i.error && i.devices.length) return null;
    return (
      <View key={i.provider}>
        <Title>{LIST[i.provider]?.name || i.provider}</Title>
        <Card>
          {!!i.error && <T mut>{i.error}</T>}
          {!i.error && !i.devices.length && <T mut>Fant ingen enheter på kontoen.</T>}
          {devices.map(d => <Device key={d.id} url={'/api/integrations/' + home.id} provider={i.provider} d={d} onDone={load} rooms={home.rooms} />)}
        </Card>
      </View>
    );
  });
}

export function Integrations({ home }) {
  const url = '/api/integrations/' + home.id;
  const [items, setItems] = useState(null), [error, setError] = useState('');
  const [open, setOpen] = useState(false), [pick, setPick] = useState(null);
  const [fields, setFields] = useState({}), [busy, setBusy] = useState(false);
  const ready = !!pick && LIST[pick].fields.every(([key]) => fields[key]?.trim());
  const choose = id => { setPick(id); setFields({}); setOpen(false); };
  const load = useCallback(async () => {
    try { setItems((await api('GET', url)).items); setError(''); } catch (e) { setError(e.message); }
  }, [url]);
  useEffect(() => { load(); const t = setInterval(load, 60000); return () => clearInterval(t); }, [load]);
  const connect = async () => {
    if (!ready) return;
    setBusy(true); setError('');
    try { await api('POST', url, { provider: pick, fields }); setPick(null); setFields({}); await load(); }
    catch (e) { setError(e.message); }
    setBusy(false);
  };
  const remove = async provider => { try { await api('DELETE', url + '/' + provider); await load(); } catch (e) { setError(e.message); } };

  return (
    <>
      {!!error && <Card><T style={{ color: C.bad }}>{error}</T></Card>}
      {items === null && !error && <T mut>Henter …</T>}
      {items?.map(i => (
        <Card key={i.provider}>
          <Title>{LIST[i.provider]?.name || i.provider}</Title>
          {!!i.error && <T style={{ color: C.bad }}>{i.error}</T>}
          {!i.error && !i.devices.length && <T mut>Fant ingen enheter på kontoen.</T>}
          {i.devices.map(d => <Device key={d.id} url={url} provider={i.provider} d={d} onDone={load} rooms={home.rooms} />)}
          <Confirm label="Koble fra" question="Fjerne tilkoblingen?" onYes={() => remove(i.provider)} />
        </Card>
      ))}
      <Card>
        <T>Legg til integrasjon for {home.name}</T>
        <Button label={(pick ? LIST[pick].name : 'Velg integrasjon') + (open ? '  ▴' : '  ▾')} a11y="Velg integrasjon" onPress={() => setOpen(!open)} />
        {open && Object.entries(LIST).map(([id, p]) => <Button key={id} label={p.name} on={pick === id} onPress={() => choose(id)} />)}
        {!!pick && <>
          {!!LIST[pick].help && <T mut>{LIST[pick].help}</T>}
          {LIST[pick].fields.map(([key, label, secret]) => (
            <Input key={pick + key} value={fields[key] || ''} onChangeText={v => setFields(f => ({ ...f, [key]: v }))} placeholder={label} secureTextEntry={!!secret} autoCapitalize="none" autoComplete="off" onSubmitEditing={connect} />
          ))}
          <T mut>Innloggingen lagres kryptert og vises aldri igjen. {LIST[pick].control ? 'SmartHeat Cube endrer bare noe når du bekrefter det.' : 'SmartHeat Cube leser bare status, og styrer ingenting.'}</T>
          <Button label={busy ? 'Kobler til …' : 'Koble til'} on disabled={busy || !ready} onPress={connect} />
        </>}
      </Card>
    </>
  );
}
