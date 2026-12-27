// E-post når en hub med eier har vært borte i 30 minutter. Bare én e-post per utfall, ingen når den er tilbake.
// Kjøres hvert femte minutt av databasen (pg_cron), for en død hub melder seg ikke selv.
export const createMailer = ({ apiKey, from, fetchFn = fetch }) => (apiKey ? async (to, subject, text) => {
  const r = await fetchFn('https://api.resend.com/emails', { method: 'POST', headers: { authorization: 'Bearer ' + apiKey, 'content-type': 'application/json' },
    body: JSON.stringify({ from, to, subject, text }), signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('resend ' + r.status);
} : null);

const clock = t => new Intl.DateTimeFormat('nb-NO', { timeZone: 'Europe/Oslo', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(t));

export async function checkHubs({ sql, send, emailOf, now = new Date() }) {
  if (!send) return 0;
  const limit = new Date(now - 30 * 60000).toISOString();
  // Er huben tilbake, nullstilles merket, så neste utfall varsles.
  await sql('update hubs set offline_alerted=null where offline_alerted is not null and last_seen >= $1', [limit]);
  const hubs = await sql(`select h.id, h.last_seen, h.features, m.name home, m.owner, m.admin_access from hubs h join homes m on m.id=h.home_id
    where h.offline_alerted is null and h.last_seen < $1`, [limit]);
  const admins = (await sql('select user_id from admins')).map(a => a.user_id);
  let sent = 0;
  for (const h of hubs) {
    // Eieren varsles alltid. Admin bare når hjemmet tillater innsyn.
    const to = [...new Set((await Promise.all([h.owner, ...(h.admin_access === false ? [] : admins)].map(emailOf))).filter(Boolean))];
    if (!to.length) continue;
    const subject = `Huben i «${h.home}» er ikke på nett`;
    const text = `Hub ${h.id} har ikke svart siden ${clock(h.last_seen)}.\n\nSjekk at den har strøm og nettverkskabel, og at internett virker.\n${(h.features || []).includes('plans') ? 'Tidsplanene fortsetter på huben så lenge den har strøm.' : 'Termostatene blir stående på sist satte temperatur så lenge huben er borte.'}\n\nhttps://bruker.smartheat.no`;
    try {
      // Hver mottaker får sin egen e-post, så adressene ikke vises for hverandre.
      for (const address of to) await send([address], subject, text);
      await sql('update hubs set offline_alerted=$2 where id=$1', [h.id, now.toISOString()]); sent++;
    } catch (e) { console.log('Varsel ' + h.id + ': ' + e.message); }
  }
  return sent;
}
