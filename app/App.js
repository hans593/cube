import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, Pressable, SafeAreaView, ScrollView, StatusBar, Text, View } from 'react-native';
import { api, forgot, isDemo, isRecovery, restore, setPassword, signIn, signOut } from './src/api';
import { C } from './src/theme';
import { Button, Card, Input, Row, T } from './src/ui';
import { AddScreen } from './src/add';
import { Integrations } from './src/integrations';
import { Admin, HubCard, Settings } from './src/screens';
import { Brand, DevicePage, Header, keyOf, Menu, Overview, Places, Week } from './src/home';
import { Icon, Mountains } from './src/art';

function Login({ done }) {
  const [email, setEmail] = useState(''), [pw, setPw] = useState(''), [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const go = async create => { setErr(''); setInfo(''); try { await signIn(email.trim(), pw, create); done(); } catch (e) { setErr(e.message); } };
  const reset = async () => {
    setErr(''); setInfo('');
    if (!email.includes('@')) return setErr('Skriv e-postadressen din først.');
    try { await forgot(email.trim()); setInfo('Finnes adressen, har vi sendt en lenke for å velge nytt passord.'); } catch (e) { setErr(e.message); }
  };
  return (
    <Card>
      <T>Logg inn</T>
      <Input value={email} onChangeText={setEmail} placeholder="E-post" autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
      <Input value={pw} onChangeText={setPw} placeholder="Passord" secureTextEntry autoComplete="password" onSubmitEditing={() => go(false)} />
      {!!err && <T style={{ color: C.bad }}>{err}</T>}
      {!!info && <T mut>{info}</T>}
      <Row><Button label="Logg inn" on onPress={() => go(false)} /><Button label="Ny bruker" onPress={() => go(true)} /></Row>
      <Button label="Glemt passord?" onPress={reset} />
    </Card>
  );
}

function NewPassword({ done }) {
  const [a, setA] = useState(''), [b, setB] = useState(''), [err, setErr] = useState('');
  const save = async () => {
    setErr('');
    if (a.length < 8) return setErr('Minst 8 tegn.');
    if (a !== b) return setErr('Passordene er ulike.');
    try { await setPassword(a); done(); } catch (e) { setErr(e.message); }
  };
  return (
    <Card>
      <T>Velg nytt passord</T>
      <Input value={a} onChangeText={setA} placeholder="Nytt passord" secureTextEntry autoComplete="new-password" />
      <Input value={b} onChangeText={setB} placeholder="Gjenta passordet" secureTextEntry autoComplete="new-password" onSubmitEditing={save} />
      {!!err && <T style={{ color: C.bad }}>{err}</T>}
      <Button label="Lagre passord" on onPress={save} />
    </Card>
  );
}

export default function App() {
  const [signedIn, setSignedIn] = useState(null);
  const [me, setMe] = useState(null), [homes, setHomes] = useState([]), [overview, setOverview] = useState(null);
  const [suggestions, setSuggestions] = useState([]);
  const [homeId, setHomeId] = useState(null), [tab, setTab] = useState('hjem'), [error, setError] = useState('');
  const [device, setDevice] = useState(null);
  const [newPw, setNewPw] = useState(isRecovery);
  useEffect(() => { if (!newPw) restore().then(setSignedIn); }, [newPw]);

  // Brukeren og forslagene endrer seg sjelden og hentes ikke hver gang.
  const who_ = useRef(null), round = useRef(0), loaded = useRef(0), waiting = useRef(false);
  const load = useCallback(async () => {
    loaded.current = Date.now();
    try {
      const who = who_.current || await api('GET', '/api/me'); who_.current = who; setMe(who);
      const list = (await api('GET', '/api/homes')).homes; setHomes(list);
      waiting.current = list.some(h => h.devices.some(d => d.command?.state === 'venter'));
      if (round.current++ % 8 === 0) setSuggestions((await api('GET', '/api/suggestions')).suggestions || []);
      if (who.admin && tab === 'admin') setOverview(await api('GET', '/api/admin/overview'));
    } catch (e) { setError(e.message); }
  }, [tab]);
  // Hvert 15. sekund, hvert 5. mens noe venter eller legges til, og aldri når appen ligger i bakgrunnen.
  useEffect(() => {
    if (!signedIn) { who_.current = null; round.current = 0; return; }
    load();
    const t = setInterval(() => {
      const hidden = Platform.OS === 'web' ? document.hidden : AppState.currentState !== 'active';
      if (!hidden && Date.now() - loaded.current >= (waiting.current || tab === 'legg' || tab === 'enhet' ? 4500 : 14500)) load();
    }, 5000);
    return () => clearInterval(t);
  }, [signedIn, load, tab]);

  // Alle endringer går hit: vis feil, og hent på nytt etterpå. Returnerer false ved feil.
  const run = useCallback(async (method, path, body) => {
    try { setError(''); await api(method, path, body); round.current = 0; await load(); return true; }
    catch (e) { setError(e.message); return false; }
  }, [load]);

  const home = homes.find(h => h.id === homeId) || homes[0];
  // Det nye hjemmet velges med en gang.
  const addHome = async name => {
    try { setError(''); const r = await api('POST', '/api/homes', { name }); setHomeId(r.id); await load(); return true; }
    catch (e) { setError(e.message); return false; }
  };
  const toHome = () => setTab('hjem'), toMore = () => setTab('mer');
  const open = d => { setDevice(keyOf(d)); setTab('enhet'); };
  const current = home?.devices.find(d => keyOf(d) === device);
  // Enheten kan bli fjernet mens den er åpen: da vises Hjem.
  const page = tab === 'enhet' && !current ? 'hjem' : tab;
  const menu = [
    ['House', 'Velg bolig', home?.name || 'Ingen ennå', () => setTab('boliger')],
    ['Plus', 'Legg til', 'Termostat, hub, repeater og rom', () => setTab('legg')],
    ['Box', 'Hub og tilkobling', home?.hubs.length ? home.hubs.map(h => (h.online ? 'På nett' : 'Frakoblet')).join(' · ') : 'Ingen hub', () => setTab('hub')],
    ...(home?.mine ? [['Plus', 'Andre integrasjoner', 'Valgfritt: koble til f.eks. elbillader', () => setTab('integ')]] : []),
    ['Ellipsis', 'Innstillinger', 'Sted, tilgang for SmartHeat og konto', () => setTab('innst')],
    ...(me?.admin ? [['Wifi', 'Administrasjon', 'Huber, versjoner og logg', () => setTab('admin')]] : []),
  ];
  const nav = [['hjem', 'House', 'Hjem', ['hjem', 'enhet', 'boliger']], ['uke', 'CalendarDays', 'Ukeplan', ['uke']], ['mer', 'Ellipsis', 'Mer', ['mer', 'legg', 'hub', 'integ', 'innst', 'admin']]];
  const signedOut = newPw || signedIn === false;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg, paddingTop: Platform.OS === 'android' ? StatusBar.currentHeight : 0 }}>
      <StatusBar barStyle="dark-content" />
      <View style={{ flex: 1, width: '100%', maxWidth: 520, alignSelf: 'center' }}>
        <ScrollView key={signedOut ? 'ute' : page} style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 30 }} keyboardShouldPersistTaps="handled">
          {!!error && <View style={{ padding: 15, paddingBottom: 0 }}><Card><T style={{ color: C.bad }}>{error}</T><Button label="Lukk" onPress={() => setError('')} /></Card></View>}
          {signedOut && <>
            <View style={{ minHeight: 228, padding: 18 }}><Mountains /><Brand /></View>
            <View style={{ padding: 15 }}>{newPw ? <NewPassword done={() => setNewPw(false)} /> : <Login done={() => setSignedIn(true)} />}</View>
          </>}
          {!signedOut && signedIn && !me && <T mut style={{ padding: 20 }}>Henter …</T>}
          {!signedOut && signedIn && me && page === 'hjem' && <Overview home={home} demo={isDemo} run={run} suggestions={suggestions} choose={() => setTab('boliger')} open={open} addHub={() => setTab('legg')} />}
          {!signedOut && signedIn && me && page !== 'hjem' && <View style={{ padding: 15 }}>
            {page === 'enhet' && <DevicePage key={device} d={current} home={home} run={run} back={toHome} />}
            {page === 'boliger' && <Places homes={homes} home={home} back={toHome} pick={id => { setHomeId(id); toHome(); }} add={async name => { if (await addHome(name)) toHome(); else return false; }} />}
            {page === 'uke' && <Week key={home?.id} home={home} run={run} />}
            {page === 'mer' && <Menu items={menu} />}
            {page === 'legg' && <><Header title="Legg til" icon="Plus" back={toMore} />{home ? <AddScreen home={home} run={run} /> : <Card><T>Lag et hjem først.</T></Card>}</>}
            {page === 'hub' && <><Header title="Hub og tilkobling" icon="Box" back={toMore} />
              {home?.hubs.map(h => <HubCard key={h.id} hub={h} home={home} run={run} admin={me.admin} />)}
              {!home?.hubs.length && <Card><T>Ingen hub ennå.</T><Button label="Legg til hub" on onPress={() => setTab('legg')} /></Card>}</>}
            {page === 'integ' && <><Header title="Andre integrasjoner" icon="Plus" back={toMore} />{home?.mine && <Integrations key={home.id} home={home} />}</>}
            {page === 'innst' && <><Header title="Innstillinger" back={toMore} /><Settings home={home} run={run} isDemo={isDemo} onSignOut={async () => { await signOut(); setSignedIn(false); setHomes([]); setMe(null); setTab('hjem'); }} /></>}
            {page === 'admin' && me.admin && <><Header title="Administrasjon" back={toMore} /><Admin data={overview} run={run} onKey={() => api('POST', '/api/admin/enroll-key').catch(e => (setError(e.message), null))} /></>}
          </View>}
        </ScrollView>
        {!signedOut && signedIn && <View style={{ flexDirection: 'row', backgroundColor: C.card, padding: 8, borderTopWidth: 1, borderTopColor: C.line }}>
          {nav.map(([k, icon, label, pages]) => {
            const on = pages.includes(page);
            return <Pressable key={k} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: on }} onPress={() => setTab(k)} style={{ flex: 1, alignItems: 'center', gap: 3, minHeight: 44 }}>
              <View style={{ paddingHorizontal: 18, paddingVertical: 4, borderRadius: 20, backgroundColor: on ? C.lime : 'transparent' }}><Icon name={icon} /></View>
              <Text style={{ color: C.fg, fontSize: 14, fontWeight: on ? '700' : '400' }}>{label}</Text>
            </Pressable>;
          })}
        </View>}
      </View>
    </SafeAreaView>
  );
}
