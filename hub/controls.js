// Alle valgene en Zigbee-enhet melder til Zigbee2MQTT, og hva som er lov å sende. Brukes av både hub og server.
export function controlsOf(exposes = []) {
  const out = [];
  const walk = (list, parent) => {
    for (const e of list || []) {
      if (e.features && e.type !== 'composite') { walk(e.features, e.type); continue; }
      if (!e.property || !['numeric', 'binary', 'enum', 'text'].includes(e.type) || out.length >= 80) continue;
      out.push({ p: e.property, name: e.label || e.name, desc: e.description?.slice(0, 160), type: e.type, access: e.access ?? 1,
        min: e.value_min, max: e.value_max, step: e.value_step, unit: e.unit, values: e.values, on: e.value_on, off: e.value_off,
        cat: e.category, lock: parent === 'lock' || undefined });
    }
  };
  walk(exposes);
  return out;
}

export function valuesOf(state = {}) {
  const out = {};
  for (const [k, v] of Object.entries(state).slice(0, 100)) out[k] = v && typeof v === 'object' ? JSON.stringify(v).slice(0, 500) : typeof v === 'string' ? v.slice(0, 500) : v;
  return out;
}

export const canSet = c => !!(c && c.access & 2);

// Returnerer verdien som kan sendes, eller undefined.
export function checkValue(c, v) {
  if (!canSet(c)) return undefined;
  if (c.type === 'numeric') {
    if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
    const heat = /heating_setpoint/.test(c.p);
    const min = heat ? Math.max(5, c.min ?? 5) : c.min, max = heat ? Math.min(30, c.max ?? 30) : c.max;
    return (min != null && v < min) || (max != null && v > max) ? undefined : v;
  }
  // Låser kan bare låses herfra.
  if (c.lock && !/^lock$/i.test(String(v))) return undefined;
  if (c.type === 'binary') return v === c.on || v === c.off ? v : undefined;
  if (c.type === 'enum') return c.values?.includes(v) ? v : undefined;
  return typeof v === 'string' && v.length <= 500 ? v : undefined;
}

// MQTT fra admin: bare disse. Utvidelser og konvertere (kjører kode på huben), sikkerhetskopi og
// nettverksinnstillinger (kan vise eller bytte nettverksnøkkelen) er med vilje utelatt.
const REQUESTS = /^bridge\/request\/(permit_join|restart|health_check|networkmap|device\/(configure|interview|rename|remove|options|bind|unbind|reporting\/configure|ota_update\/(check|update))|group\/(add|remove|rename|options|members\/(add|remove|remove_all)))$/;
export function mqttCommand(topic, payload, base = 'zigbee2mqtt') {
  let t = String(topic || '').trim();
  if (t.startsWith(base + '/')) t = t.slice(base.length + 1);
  const body = String(payload ?? '');
  if (!t || t.length > 200 || body.length > 2000 || /[#+]/.test(t) || /unlock/i.test(body)) return null;
  if (t.startsWith('bridge/') ? !REQUESTS.test(t) : !/^[^$].*\/(set|get)(\/[\w-]+)?$/.test(t)) return null;
  return { topic: t, payload: body };
}

export const redact = v => Array.isArray(v) ? v.map(redact) : v && typeof v === 'object'
  ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, /network_key|password|auth_token|install_code|^key$|secret/i.test(k) ? '(skjult)' : redact(x)])) : v;
