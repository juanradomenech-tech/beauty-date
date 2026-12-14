// Beauty Date · entrega de avisos: push al iPhone (APNs) y, si no se puede, SMS (Twilio)
// La llama la base de datos (pg_net) con cada fila nueva de public.notifications.
//   · Aviso a una clienta: push si tiene la app con avisos activados; si no, SMS cuando el aviso lo pide
//     (sms_status = 'pending': cambio de cita, rechazo y recordatorio).
//   · Aviso a la peluquería (reserva nueva, cambio, cancelación…): push a las administradoras con la app.
// Seguridad: exige la cabecera x-bd-secret (clave guardada en Vault). No se fía del cuerpo: vuelve a leer el aviso
// y lo reclama (delivered_at) antes de entregarlo, así que una llamada repetida o inventada no entrega nada nuevo.
//
// Secretos (Edge Functions → Secrets):
//   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM (remitente, p. ej. «BeautyDate», o un Messaging Service SID «MG…»)
//   APNS_KEY_P8 (contenido del .p8), APNS_KEY_ID, APNS_TEAM_ID  (la misma clave de avisos que QuedApp)
//   APNS_BUNDLE_ID (opcional, por defecto com.juanradomenech.beautydate)
import { createClient } from 'npm:@supabase/supabase-js@2';
import { importPKCS8, SignJWT } from 'npm:jose@5';

const SERVER_KEY = Deno.env.get('SUPABASE_SECRET_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const db = createClient(Deno.env.get('SUPABASE_URL')!, SERVER_KEY, { auth: { persistSession: false } });
const SID = Deno.env.get('TWILIO_ACCOUNT_SID') ?? '';
const TOKEN = Deno.env.get('TWILIO_AUTH_TOKEN') ?? '';
const FROM = Deno.env.get('TWILIO_FROM') ?? 'BeautyDate';
const KEY_ID = Deno.env.get('APNS_KEY_ID') ?? '';
const TEAM_ID = Deno.env.get('APNS_TEAM_ID') ?? '';
const TOPIC = Deno.env.get('APNS_BUNDLE_ID') ?? 'com.juanradomenech.beautydate';
const APNS = Deno.env.get('APNS_HOST') ?? 'https://api.push.apple.com';

let SECRET = '';
async function secret() {
  if (!SECRET) { const { data } = await db.rpc('_bd_webhook_secret'); SECRET = (data as string) ?? ''; }
  return SECRET;
}

let jwt: { token: string; at: number } | null = null;
async function apnsJwt(): Promise<string | null> {
  const pem = (Deno.env.get('APNS_KEY_P8') ?? '').replace(/\\n/g, '\n').trim();
  if (!pem || !KEY_ID || !TEAM_ID) return null;
  if (jwt && Date.now() - jwt.at < 40 * 60 * 1000) return jwt.token;
  const key = await importPKCS8(pem, 'ES256');
  const token = await new SignJWT({}).setProtectedHeader({ alg: 'ES256', kid: KEY_ID }).setIssuer(TEAM_ID).setIssuedAt().sign(key);
  jwt = { token, at: Date.now() };
  return token;
}

/** Push a una lista de personas. Devuelve cuántos iPhone lo recibieron. */
async function push(users: string[], title: string, body: string, path: string, thread: string) {
  if (!users.length) return 0;
  const { data: tokens } = await db.from('push_tokens').select('token').in('user_id', users);
  if (!tokens?.length) return 0;
  const auth = await apnsJwt();
  if (!auth) { console.error('APNs sin configurar'); return 0; }
  const payload = JSON.stringify({ aps: { alert: { title, body }, sound: 'default', 'thread-id': thread }, path });
  let ok = 0;
  await Promise.all(tokens.map(async ({ token }: { token: string }) => {
    const r = await fetch(`${APNS}/3/device/${token}`, {
      method: 'POST', body: payload,
      headers: { authorization: `bearer ${auth}`, 'apns-topic': TOPIC, 'apns-push-type': 'alert', 'apns-priority': '10', 'content-type': 'application/json' },
    });
    if (r.ok) { ok++; return; }
    const reason = (await r.json().catch(() => ({}))).reason ?? r.status;
    console.error('APNs', r.status, reason);
    if (r.status === 410 || reason === 'BadDeviceToken' || reason === 'Unregistered') await db.from('push_tokens').delete().eq('token', token);
  }));
  return ok;
}

async function sms(to: string, body: string) {
  if (!SID || !TOKEN) throw new Error('Twilio sin configurar');
  const form = new URLSearchParams({ To: to, Body: body });
  if (FROM.startsWith('MG')) form.set('MessagingServiceSid', FROM); else form.set('From', FROM);
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${SID}/Messages.json`, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + btoa(`${SID}:${TOKEN}`), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form,
  });
  if (!r.ok) throw new Error(`Twilio ${r.status}: ${(await r.text()).slice(0, 300)}`);
}

const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
type Notice = { id: number; salon_id: string; audience: 'client' | 'salon'; client_id: string | null; user_id: string | null; title: string; body: string; sms_status: string | null };

async function deliver(n: Notice) {
  const { data: s } = await db.from('salons').select('name').eq('id', n.salon_id).maybeSingle();
  const salon = s?.name ?? 'Tu peluquería';
  if (n.audience === 'salon') {
    const { data: admins } = await db.from('salon_admins').select('user_id').eq('salon_id', n.salon_id);
    return { push: await push((admins ?? []).map((a: { user_id: string }) => a.user_id), n.title, cut(n.body, 180), '/panel/avisos', 'salon') };
  }
  const pushed = n.user_id ? await push([n.user_id], n.title, cut(n.body, 180), '/avisos', 'citas') : 0;
  if (n.sms_status !== 'pending') return { push: pushed };
  if (pushed > 0) { await db.from('notifications').update({ sms_status: 'skipped' }).eq('id', n.id); return { push: pushed, sms: 'skipped' }; }
  const { data: c } = await db.from('clients').select('phone').eq('id', n.client_id).maybeSingle();
  if (!c?.phone) { await db.from('notifications').update({ sms_status: 'skipped' }).eq('id', n.id); return { sms: 'skipped' }; }
  try {
    await sms(c.phone, cut(`${salon}: ${n.body}`, 300));
    await db.from('notifications').update({ sms_status: 'sent' }).eq('id', n.id);
    return { sms: 'sent' };
  } catch (e) {
    console.error('SMS', n.id, String(e));
    await db.from('notifications').update({ sms_status: 'failed' }).eq('id', n.id);
    return { sms: 'failed' };
  }
}

Deno.serve(async (req) => {
  const key = await secret();
  if (!key || req.headers.get('x-bd-secret') !== key) return new Response('no', { status: 401 });
  let id: number | null = null;
  try { id = Number((await req.json())?.record?.id) || null; } catch { /* sin cuerpo: repasa los pendientes recientes */ }

  // Reclama los avisos sin entregar (el indicado o los de los últimos 30 min)
  let q = db.from('notifications').update({ delivered_at: new Date().toISOString() }).is('delivered_at', null)
    .gte('created_at', new Date(Date.now() - 30 * 60000).toISOString());
  if (id) q = q.eq('id', id);
  const { data: rows, error } = await q.select('id, salon_id, audience, client_id, user_id, title, body, sms_status');
  if (error) return new Response(error.message, { status: 500 });

  const out = [];
  for (const n of (rows ?? []) as Notice[]) out.push({ id: n.id, ...(await deliver(n)) });
  return Response.json({ delivered: out });
});
