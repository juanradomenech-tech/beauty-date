// Beauty Date · avisos por SMS (Twilio)
// La llama un Database Webhook de Supabase al insertarse una fila en public.notifications.
// Manda por SMS los avisos a clientas que lo necesitan (sms_status = 'pending'): cambio de cita, rechazo y recordatorio.
// Seguridad: exige la cabecera x-bd-secret; no se fía del cuerpo recibido: vuelve a leer el aviso y lo marca
// como enviado antes de mandarlo, así que una llamada repetida o inventada no manda nada nuevo.
//
// Secretos (Edge Functions → Secrets): TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM (remitente, p. ej. «BeautyDate»,
// o un Messaging Service SID que empiece por MG). La clave de la cabecera x-bd-secret vive en Vault (bd_webhook_secret)
// y se lee con public._bd_webhook_secret(), que solo puede ejecutar el servidor.
import { createClient } from 'npm:@supabase/supabase-js@2';

const SERVER_KEY = Deno.env.get('SUPABASE_SECRET_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const db = createClient(Deno.env.get('SUPABASE_URL')!, SERVER_KEY, { auth: { persistSession: false } });
const SID = Deno.env.get('TWILIO_ACCOUNT_SID') ?? '';
const TOKEN = Deno.env.get('TWILIO_AUTH_TOKEN') ?? '';
const FROM = Deno.env.get('TWILIO_FROM') ?? 'BeautyDate';
let SECRET = '';
async function secret() {
  if (!SECRET) { const { data } = await db.rpc('_bd_webhook_secret'); SECRET = (data as string) ?? ''; }
  return SECRET;
}

async function sendSms(to: string, body: string) {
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

Deno.serve(async (req) => {
  const key = await secret();
  if (!key || req.headers.get('x-bd-secret') !== key) return new Response('no', { status: 401 });
  let id: number | null = null;
  try { id = Number((await req.json())?.record?.id) || null; } catch { /* cuerpo vacío: repasa los pendientes */ }

  // Reclama los avisos pendientes (el indicado o, si no, los de los últimos 30 min) marcándolos antes de enviar
  let q = db.from('notifications').update({ sms_status: 'sent' }).eq('sms_status', 'pending')
    .gte('created_at', new Date(Date.now() - 30 * 60000).toISOString());
  if (id) q = q.eq('id', id);
  const { data: rows, error } = await q.select('id, salon_id, client_id, title, body');
  if (error) return new Response(error.message, { status: 500 });

  let sent = 0;
  for (const n of rows ?? []) {
    const { data: c } = await db.from('clients').select('phone').eq('id', n.client_id).maybeSingle();
    const { data: s } = await db.from('salons').select('name').eq('id', n.salon_id).maybeSingle();
    if (!c?.phone) { await db.from('notifications').update({ sms_status: 'skipped' }).eq('id', n.id); continue; }
    try {
      await sendSms(c.phone, cut(`${s?.name ?? 'Tu peluquería'}: ${n.body}`, 300));
      sent++;
    } catch (e) {
      console.error('SMS', n.id, String(e));
      await db.from('notifications').update({ sms_status: 'failed' }).eq('id', n.id);
    }
  }
  return Response.json({ sent });
});
