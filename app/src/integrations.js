// Andre integrasjoner: valgfritt, og hver bruker kobler til sin egen konto. Bare visning.
import React, { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { C } from './theme';
import { Button, Card, Confirm, Input, Row, T, Title } from './ui';

const LIST = { zaptec: { name: 'Zaptec (elbillader)', user: 'E-post hos Zaptec' } };
const MODES = { 1: 'Ledig', 2: 'Venter på bil', 3: 'Lader', 5: 'Ferdig ladet' };
const nf = v => (typeof v === 'number' ? v.toLocaleString('nb-NO', { maximumFractionDigits: 1 }) : '–');

export function Integrations({ home }) {
  const url = '/api/integrations/' + home.id;
  const [items, setItems] = useState(null), [error, setError] = useState('');
  const [open, setOpen] = useState(false), [pick, setPick] = useState(null);
  const [user, setUser] = useState(''), [pw, setPw] = useState(''), [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { setItems((await api('GET', url)).items); setError(''); } catch (e) { setError(e.message); }
  }, [url]);
  useEffect(() => { load(); const t = setInterval(load, 60000); return () => clearInterval(t); }, [load]);
  const connect = async () => {
    setBusy(true); setError('');
    try { await api('POST', url, { provider: pick, username: user.trim(), password: pw }); setPick(null); setUser(''); setPw(''); await load(); }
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
          {!i.error && !i.chargers.length && <T mut>Fant ingen ladere på kontoen.</T>}
          {i.chargers.map(c => (
            <Row key={c.id} style={{ justifyContent: 'space-between' }}>
              <T>{c.name}</T>
              <T mut>{c.online ? [MODES[c.mode] || 'Ukjent status', c.watt != null && nf(c.watt / 1000) + ' kW', c.mode === 3 && c.kwh != null && nf(c.kwh) + ' kWh'].filter(Boolean).join(' · ') : 'Frakoblet'}</T>
            </Row>
          ))}
          <Confirm label="Koble fra" question="Fjerne tilkoblingen?" onYes={() => remove(i.provider)} />
        </Card>
      ))}
      <Card>
        <T>Legg til integrasjon for {home.name}</T>
        <Button label={(pick ? LIST[pick].name : 'Velg integrasjon') + (open ? '  ▴' : '  ▾')} a11y="Velg integrasjon" onPress={() => setOpen(!open)} />
        {open && Object.entries(LIST).map(([id, p]) => <Button key={id} label={p.name} on={pick === id} onPress={() => { setPick(id); setOpen(false); }} />)}
        {!!pick && <>
          <Input value={user} onChangeText={setUser} placeholder={LIST[pick].user} autoCapitalize="none" autoComplete="off" />
          <Input value={pw} onChangeText={setPw} placeholder="Passord" secureTextEntry autoComplete="off" onSubmitEditing={connect} />
          <T mut>Passordet lagres kryptert og vises aldri igjen. SmartHeat Cube leser bare status, og styrer ingenting.</T>
          <Button label={busy ? 'Kobler til …' : 'Koble til'} on disabled={busy || !user.trim() || !pw} onPress={connect} />
        </>}
      </Card>
    </>
  );
}
