// Inngangen på Supabase Edge Functions. Alle miljøvariablene under settes av Supabase selv.
import pg from 'npm:pg@8.13.1';
import WebSocket from 'npm:ws@8.18.0';
import { createApp } from './app.js';
import { createReviewer } from './claude.js';
import { createMailer } from './varsel.js';
import { createVault } from './integrations.js';

const env = k => Deno.env.get(k) || '';
const pool = new pg.Pool({ connectionString: env('SUPABASE_DB_URL'), max: 2 });
const sql = async (query, params = []) => (await pool.query(query, params)).rows;

// Supabase sjekker innloggingen for oss: gyldig nøkkel gir brukeren tilbake.
async function verify(token) {
  if (!token) return null;
  const r = await fetch(env('SUPABASE_URL') + '/auth/v1/user', { headers: { apikey: env('SUPABASE_ANON_KEY'), authorization: 'Bearer ' + token } });
  if (!r.ok) return null;
  const u = await r.json();
  return u.id ? { sub: u.id, email: u.email } : null;
}

const origins = (env('ALLOWED_ORIGINS') || 'https://bruker.smartheat.no,https://hans593.github.io,http://localhost:8081').split(',').map(x => x.trim()).filter(Boolean);
const mail = createMailer({ apiKey: env('RESEND_API_KEY'), from: env('ALERT_FROM') || 'SmartHeat Cube <varsel@smartheat.no>' });
const emailOf = async id => (await sql('select email from auth.users where id::text=$1', [id]))[0]?.email;
const vault = await createVault(env('SUPABASE_SERVICE_ROLE_KEY'));
const app = createApp({ sql, verify, vault, connect: (url, headers) => new WebSocket(url, { headers }), mail, emailOf, background: work => { EdgeRuntime.waitUntil(work); }, origins, idleSeconds: Number(env('IDLE_SECONDS')) || 60, review: createReviewer({ apiKey: env('ANTHROPIC_API_KEY') }) });

// Stien begynner med funksjonsnavnet (/api/...). Resten er den samme som før.
Deno.serve(req => {
  const url = new URL(req.url);
  url.pathname = url.pathname.replace(/^\/api(?=\/)/, '');
  return app(new Request(url, req));
});
