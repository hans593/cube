// Andre integrasjoner: valgfritt, og hver bruker kobler til sin egen konto. Bare visning.
import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { api } from './api';
import { C } from './theme';
import { Button, Card, Confirm, Input, Row, T, Title } from './ui';

// Feltene må stemme med server/integrations.js. secret = skjules når man skriver.
const LIST = {
  zaptec: { name: 'Zaptec (elbillader)', fields: [['username', 'E-post hos Zaptec'], ['password', 'Passord', true]] },
  tibber: { name: 'Tibber (strøm)', fields: [['token', 'Tilgangstoken', true]], help: 'Tokenet lager du på developer.tibber.com.' },
  gardena: { name: 'Gardena (hage)', fields: [['clientId', 'Application key'], ['clientSecret', 'Application secret', true]], help: 'Nøklene lager du på developer.husqvarnagroup.cloud. Koble appen til Authentication API og GARDENA smart system API.' },
};

// Det samme på forsiden, bare for hjem som har koblet til noe. Feil her skal ikke forstyrre varmen.
export function IntegrationSummary({ home }) {
  const [items, setItems] = useState([]);
  useEffect(() => {
    let alive = true;
    const load = () => api('GET', '/api/integrations/' + home.id).then(r => alive && setItems(r.items || [])).catch(() => {});
    load(); const t = setInterval(load, 60000);
    return () => { alive = false; clearInterval(t); };
  }, [home.id]);
  return items.map(i => (
    <View key={i.provider}>
      <Title>{LIST[i.provider]?.name || i.provider}</Title>
      <Card>
        {!!i.error && <T mut>{i.error}</T>}
        {!i.error && !i.devices.length && <T mut>Fant ingen enheter på kontoen.</T>}
        {i.devices.map(d => (
          <Row key={d.id} style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}><T>{d.name}</T><T mut>{d.text}</T></Row>
        ))}
      </Card>
    </View>
  ));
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
          {i.devices.map(d => (
            <Row key={d.id} style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}><T>{d.name}</T><T mut>{d.text}</T></Row>
          ))}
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
          <T mut>Innloggingen lagres kryptert og vises aldri igjen. SmartHeat Cube leser bare status, og styrer ingenting.</T>
          <Button label={busy ? 'Kobler til …' : 'Koble til'} on disabled={busy || !ready} onPress={connect} />
        </>}
      </Card>
    </>
  );
}
