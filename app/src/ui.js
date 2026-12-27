import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { LOGO_PATHS } from './logo';
import { C } from './theme';

export const Logo = ({ height = 34 }) => (
  <Svg width={height * 2472 / 581} height={height} viewBox="0 0 2472 581" accessibilityLabel="SmartHeat">
    {LOGO_PATHS.map((d, i) => <Path key={i} d={d} fill="#14241C" fillRule="evenodd" />)}
  </Svg>
);
export const Card = ({ children, style }) => <View style={[s.card, style]}>{children}</View>;
export const Title = ({ children }) => <Text style={s.h3}>{children}</Text>;
export const T = ({ children, mut, style }) => <Text style={[s.t, mut && s.mut, style]}>{children}</Text>;
export const Row = ({ children, style }) => <View style={[s.row, style]}>{children}</View>;
export const Button = ({ label, onPress, on, danger, disabled, a11y }) => (
  <Pressable accessibilityRole="button" accessibilityLabel={a11y || label} disabled={disabled} onPress={onPress} style={({ pressed }) => [s.btn, on && s.btnOn, (pressed || disabled) && s.dim]}>
    <Text style={[s.t, danger && { color: C.bad }, on && { color: C.fg, fontWeight: '600' }]}>{label}</Text>
  </Pressable>
);
export const Input = props => <TextInput placeholderTextColor={C.mut} {...props} style={s.input} />;

// Tekstfelt med knapp, f.eks. «Nytt rom».
export function Add({ placeholder, label = 'Legg til', onAdd, autoCapitalize }) {
  const [v, setV] = useState('');
  const go = async () => { if (v.trim() && (await onAdd(v.trim())) !== false) setV(''); };
  return <Row><View style={{ flex: 1 }}><Input value={v} onChangeText={setV} placeholder={placeholder} autoCapitalize={autoCapitalize} onSubmitEditing={go} /></View><Button label={label} onPress={go} disabled={!v.trim()} /></Row>;
}
// Alt som fjerner noe må bekreftes.
export function Confirm({ label, question, onYes }) {
  const [ask, setAsk] = useState(false);
  if (!ask) return <Button label={label} danger onPress={() => setAsk(true)} />;
  return <Row style={{ flexWrap: 'wrap' }}><T mut>{question}</T><Button label="Ja" danger onPress={() => { setAsk(false); onYes(); }} /><Button label="Avbryt" onPress={() => setAsk(false)} /></Row>;
}
export const s = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: 19, padding: 16, gap: 10, marginBottom: 12 },
  h3: { color: C.fg, fontSize: 20, fontWeight: '700', letterSpacing: -0.4, marginTop: 10, marginBottom: 10 },
  t: { color: C.fg, fontSize: 15 }, mut: { color: C.mut, fontSize: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  btn: { backgroundColor: C.sage, borderRadius: 14, minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', paddingVertical: 9, paddingHorizontal: 14 },
  btnOn: { backgroundColor: C.lime }, dim: { opacity: 0.5 },
  input: { color: C.fg, backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 14, padding: 12, minHeight: 44, fontSize: 16 },
});
