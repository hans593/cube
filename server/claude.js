// Klargjort for ukentlig gjennomgang med Claude. Gjør ingenting før ANTHROPIC_API_KEY settes i Neon.
// Claude får bare tall (ingen navn eller adresser), og svaret blir et FORSLAG som eieren må godkjenne.
export function reviewPrompt(devices) {
  return 'Du vurderer gulvvarme. For hver enhet ser du døgnsnitt siste uke. Foreslå høyst én endring av ønsket temperatur per enhet, ' +
    'maks 1 grad fra dagens, og bare hvis tallene tilsier det. Svar KUN med JSON: [{"nr":1,"value":21,"reason":"kort, på norsk"}]\n' + JSON.stringify(devices);
}
export function parseSuggestions(text, devices) {
  let list; try { list = JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1)); } catch { return []; }
  return (Array.isArray(list) ? list : []).flatMap(s => {
    const d = devices.find(x => x.nr === s?.nr);
    return d && s.value >= 5 && s.value <= 30 && Math.abs(s.value - d.setpoint) <= 1 && s.value !== d.setpoint ? [{ nr: s.nr, value: s.value, reason: String(s.reason || '').slice(0, 200) }] : [];
  });
}
export const createReviewer = ({ apiKey, model = 'claude-haiku-5-5', fetchFn = fetch }) => (apiKey ? async devices => {
  const r = await fetchFn('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model, max_tokens: 1000, messages: [{ role: 'user', content: reviewPrompt(devices) }] }), signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error('claude ' + r.status);
  return parseSuggestions((await r.json()).content?.find(c => c.type === 'text')?.text || '', devices);
} : null);
