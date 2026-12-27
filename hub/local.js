// Tidsplaner og forvarming kjøres på huben, så de virker uten internett.
// Serveren sender planene ved hver synkronisering; huben lagrer dem og bruker sine egne målinger.
import fs from 'node:fs';
import path from 'node:path';
import { leadMinutes, minutesOfDay, nextPhase, validPlan } from './plan.js';

const readText = f => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };

export function createScheduler({ file, apply, now = () => new Date(), bootId = readText('/proc/sys/kernel/random/boot_id') || 'ukjent',
  synced = () => fs.existsSync('/run/systemd/timesync/synchronized'), log = console.log }) {
  let data = { devices: {} };
  try { if (file) data = { devices: {}, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { /* ingen lagrede planer */ }
  let written = JSON.stringify(data);
  const save = () => {
    const text = JSON.stringify(data);
    if (!file || text === written) return; // spar lagringsbrikken
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + '.tmp', text); fs.renameSync(file + '.tmp', file); written = text;
  };
  // Uten internett etter et strømbrudd kan klokka gå feil. Da kjøres ingen planer før den er bekreftet.
  const trusted = () => data.boot === bootId || synced();

  return {
    trusted,
    // Kalles når serveren har svart: nye planer, utetemperatur, og klokka regnes som riktig til neste omstart.
    update(plans, outdoor) {
      data.boot = bootId;
      if (typeof outdoor === 'number') data.outdoor = { value: outdoor, at: now().getTime() };
      const next = {};
      for (const p of plans) {
        if (!validPlan(p.plan)?.on) continue;
        const old = data.devices[p.ieee], key = JSON.stringify(p.plan);
        next[p.ieee] = old && old.key === key ? { ...old, rate: p.rate } : { key, plan: p.plan, rate: p.rate, state: p.state || null };
      }
      data.devices = next; save();
    },
    clear() { data = { devices: {}, boot: data.boot }; save(); },
    async tick(list) {
      if (!trusted()) return;
      const out = data.outdoor && now().getTime() - data.outdoor.at < 6 * 3600000 ? data.outdoor.value : undefined;
      for (const [ieee, e] of Object.entries(data.devices)) {
        const d = list.find(x => x.ieee === ieee); if (!d) continue;
        const reported = d.state?.setpoint ?? null;
        const lead = leadMinutes({ temp: d.state?.temp, comfort: e.plan.comfort, rate: e.rate, outdoor: out });
        const next = nextPhase(e.plan, minutesOfDay(now()), lead, e.state);
        try {
          if (next !== e.state) {
            await apply(ieee, e.plan[next]);
            e.state = next; e.wait = { value: e.plan[next], before: reported, at: now().getTime(), tries: 1 };
          } else if (e.wait) {
            // Send på nytt bare hvis termostaten står urørt. Har noen endret den, får det stå.
            if (reported === e.wait.value || (reported !== e.wait.before && reported !== null) || e.wait.tries >= 3) delete e.wait;
            else if (now().getTime() - e.wait.at >= 5 * 60000) { await apply(ieee, e.wait.value); e.wait.at = now().getTime(); e.wait.tries++; }
          }
        } catch (err) { log('Tidsplan ' + ieee + ': ' + err.message); }
      }
      save();
    },
  };
}
