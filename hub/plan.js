// Forvarming: når må gulvet begynne å varme for å være varmt til ønsket tid?
export const TZ = 'Europe/Oslo';
export const minutesOfDay = (date, tz = TZ) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date).map(x => [x.type, x.value]));
  return Number(p.hour) * 60 + Number(p.minute);
};
const hm = s => (/^([01]\d|2[0-3]):[0-5]\d$/.test(s || '') ? Number(s.slice(0, 2)) * 60 + Number(s.slice(3)) : null);

export function validPlan(p) {
  if (!p || p.on !== true) return { on: false };
  const ok = t => typeof t === 'number' && t >= 5 && t <= 30;
  if (hm(p.from) === null || hm(p.to) === null || hm(p.from) === hm(p.to) || !ok(p.comfort) || !ok(p.eco) || p.eco > p.comfort) return null;
  return { on: true, from: p.from, to: p.to, comfort: p.comfort, eco: p.eco };
}

// Minutter per grad, lært av egne målinger mens det varmes. Gulvvarme er treg: 60 min/grad uten data.
export function learnRate(readings) {
  let minutes = 0, degrees = 0;
  for (let i = 1; i < readings.length; i++) {
    const a = readings[i - 1], b = readings[i], gap = (new Date(b.at) - new Date(a.at)) / 60000;
    // Sier termostaten ikke selv om den varmer, anslår vi det: minst en halv grad under ønsket temperatur.
    const heating = a.heating ?? (typeof a.setpoint === 'number' && a.setpoint - a.temp >= 0.5);
    if (heating && gap > 0 && gap <= 30) { minutes += gap; degrees += b.temp - a.temp; }
  }
  return minutes >= 120 && degrees >= 1 ? Math.min(240, Math.max(15, minutes / degrees)) : 60;
}
export function leadMinutes({ temp, comfort, rate = 60, outdoor }) {
  if (typeof temp !== 'number') return 0;
  const cold = typeof outdoor === 'number' ? 1 + Math.max(0, 5 - outdoor) * 0.02 : 1;
  return Math.round(Math.min(360, Math.max(0, comfort - temp) * rate * cold));
}
// Hva skal termostaten stå på nå?
export function phase(plan, minute, lead) {
  const day = 1440, from = hm(plan.from), to = hm(plan.to);
  const length = (to - from + day) % day, start = (from - Math.min(lead, day - length) + day) % day;
  return (minute - start + day) % day < (to - start + day) % day ? 'comfort' : 'eco';
}

// Hvilken periode skal gjelde nå, gitt hva som gjaldt sist? Brukes av både server og hub.
export function nextPhase(plan, minute, lead, previous) {
  const next = phase(plan, minute, lead);
  // Har forvarmingen startet, går den ikke tilbake selv om rommet blir varmere.
  if (previous === 'comfort' && next === 'eco' && phase(plan, minute, 360) === 'comfort' && phase(plan, minute, 0) === 'eco') return 'comfort';
  return next;
}
