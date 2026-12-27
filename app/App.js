import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, Pressable, SafeAreaView, ScrollView, StatusBar, Text, View } from 'react-native';
import { api, forgot, isDemo, isRecovery, restore, setPassword, signIn, signOut } from './src/api';
import { C } from './src/theme';
import { Add, Button, Card, Input, Logo, Row, T } from './src/ui';
import { AddScreen } from './src/add';
import { Admin, Rooms, Settings } from './src/screens';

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

// Alle hjemmene øverst, og ett trykk for å lage et nytt.
function HomeBar({ homes, home, pick, add }) {
  const [adding, setAdding] = useState(false);
  return (
    <View style={{ marginBottom: 10, gap: 8 }}>
      <Row style={{ flexWrap: 'wrap' }}>
        {homes.map(h => <Button key={h.id} label={h.name} on={h.id === home?.id} onPress={() => pick(h.id)} />)}
        <Button label={adding ? 'Avbryt' : '+ Nytt hjem'} onPress={() => setAdding(!adding)} />
      </Row>
      {adding && <Add placeholder="Navn, f.eks. Hytta" onAdd={async name => { if (await add(name)) setAdding(false); else return false; }} />}
    </View>
  );
}

export default function App() {
  const [signedIn, setSignedIn] = useState(null);
  const [me, setMe] = useState(null), [homes, setHomes] = useState([]), [overview, setOverview] = useState(null);
  const [suggestions, setSuggestions] = useState([]);
  const [homeId, setHomeId] = useState(null), [tab, setTab] = useState('rom'), [error, setError] = useState('');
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
      if (!hidden && Date.now() - loaded.current >= (waiting.current || tab === 'legg' ? 4500 : 14500)) load();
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
  const tabs = [['rom', 'Rom'], ['legg', 'Legg til'], ['innst', 'Innstillinger'], ...(me?.admin ? [['admin', 'Admin']] : [])];
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg, paddingTop: Platform.OS === 'android' ? StatusBar.currentHeight : 0 }}>
      <StatusBar barStyle="dark-content" />
      <View style={{ flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center' }}>
        <Row style={{ padding: 14, justifyContent: 'space-between' }}>
          <Row style={{ gap: 10 }}><Logo /><Text style={{ color: C.mut, fontSize: 18, fontWeight: '600' }}>Cube</Text></Row>
          <T mut>{isDemo ? 'Demo · ingenting lagres' : home?.outdoor != null ? `Ute ${Math.round(home.outdoor)}°` : ''}</T>
        </Row>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 30 }} keyboardShouldPersistTaps="handled">
          {!!error && <Card style={{ borderColor: C.bad }}><T style={{ color: C.bad }}>{error}</T><Button label="Lukk" onPress={() => setError('')} /></Card>}
          {newPw && <NewPassword done={() => setNewPw(false)} />}
          {!newPw && signedIn === false && <Login done={() => setSignedIn(true)} />}
          {signedIn && <>
            {tab !== 'admin' && me && <HomeBar homes={homes} home={home} pick={setHomeId} add={addHome} />}
            {me && !homes.length && tab !== 'admin' && <Card><T>Lag et hjem først med «+ Nytt hjem».</T></Card>}
            {tab === 'rom' && <Rooms home={home} run={run} suggestions={suggestions} admin={me?.admin} />}
            {tab === 'legg' && <AddScreen home={home} run={run} />}
            {tab === 'innst' && <Settings home={home} run={run} isDemo={isDemo} onSignOut={async () => { await signOut(); setSignedIn(false); setHomes([]); setMe(null); }} />}
            {tab === 'admin' && me?.admin && <Admin data={overview} run={run} onKey={() => api('POST', '/api/admin/enroll-key').catch(e => (setError(e.message), null))} />}
          </>}
        </ScrollView>
        {signedIn && <Row style={{ justifyContent: 'space-around', margin: 10, padding: 6, borderRadius: 24, borderWidth: 1, borderColor: C.line, backgroundColor: C.card }}>
          {tabs.map(([k, l]) => <Pressable key={k} accessibilityRole="tab" onPress={() => setTab(k)} style={{ paddingVertical: 10, paddingHorizontal: 12, borderRadius: 18, backgroundColor: tab === k ? C.lime : 'transparent' }}><Text style={{ color: tab === k ? C.fg : C.mut, fontSize: 13, fontWeight: '600' }}>{l}</Text></Pressable>)}
        </Row>}
      </View>
    </SafeAreaView>
  );
}
