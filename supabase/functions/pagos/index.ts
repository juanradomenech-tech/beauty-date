// Glam Date · señal al reservar con Stripe (cada centro cobra en su propia cuenta de Stripe; Glam Date no se lleva comisión)
//
// Peticiones (POST, JSON):
//   · { action: 'conectar', salon_id }        sesión de la admin del centro → enlace para conectar o terminar su cuenta de Stripe
//   · { action: 'estado', salon_id }          sesión de la admin → pregunta a Stripe si ya puede cobrar y lo guarda
//   · { action: 'pagar', appointment_id }     sesión de la clienta → página de pago (Stripe Checkout) de la señal de su cita
//   · { action: 'comprobar', appointment_id } sesión de la clienta → si Stripe dice que está pagada, la confirma (por si el aviso tarda)
//   · { action: 'devolver' }                  cabecera x-bd-secret (la base de datos, al anularse una cita pagada) → hace las devoluciones
//   · aviso de Stripe (cabecera stripe-signature): pago hecho, página caducada, cuenta actualizada
//
// Secretos: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET (el del punto de conexión «cuentas conectadas»), WEBHOOK_SECRET (opcional, = bd_webhook_secret de Vault),
// WEB_URL (opcional). verify_jwt = false: Stripe no manda sesión; la de la app se comprueba aquí.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { firmaValida as firmaStripe, form } from './stripe.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const STRIPE_KEY = Deno.env.get('STRIPE_SECRET_KEY') ?? '';
const STRIPE_WH = Deno.env.get('STRIPE_WEBHOOK_SECRET') ?? '';
const BD_SECRET = Deno.env.get('WEBHOOK_SECRET') ?? '';
const WEB_URL = Deno.env.get('WEB_URL') ?? 'https://juanradomenech-tech.github.io/beauty-date/bd-7k2m9x/';

const db = createClient(SUPABASE_URL, SERVICE, { auth: { persistSession: false } });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const responder = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
class Fallo extends Error { constructor(msg: string, public status = 400, public detalle = msg) { super(msg); } }
// Los mensajes de Stripe vienen en inglés: a la app solo llega uno en español (el original queda en el registro)
function errorStripe(status: number, original: string) {
  console.error('Stripe', status, original);
  const texto = /activated|activate your account/i.test(original) ? 'Los pagos con tarjeta aún no están activados en Glam Date. Inténtalo más tarde.'
    : /No such|resource_missing/i.test(original) ? 'No encontramos esa cuenta o ese pago en Stripe.'
    : status === 429 ? 'Stripe está muy ocupado ahora mismo. Inténtalo en un minuto.'
    : 'Stripe no ha podido hacerlo ahora. Inténtalo de nuevo en unos minutos.';
  return new Fallo(texto, 502, original);
}

// ───────── Stripe (API REST con formularios, sin librería) ─────────
async function stripe(method: 'GET' | 'POST', path: string, body?: Record<string, unknown>, opts: { account?: string; idem?: string } = {}) {
  if (!STRIPE_KEY) throw new Fallo('Los pagos con tarjeta aún no están configurados en Glam Date', 503);
  const headers: Record<string, string> = { Authorization: `Bearer ${STRIPE_KEY}`, 'Stripe-Version': '2024-06-20' };
  if (opts.account) headers['Stripe-Account'] = opts.account;
  if (opts.idem) headers['Idempotency-Key'] = opts.idem;
  if (body) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  const r = await fetch(`https://api.stripe.com/v1/${path}`, { method, headers, body: body ? form(body) : undefined });
  const j = await r.json();
  if (!r.ok) throw errorStripe(r.status, j?.error?.message ?? `error ${r.status}`);
  return j;
}

// API v2 de Stripe (JSON). Las cuentas de los centros se crean con Accounts v2: las cuentas nuevas de Stripe ya no dejan crearlas con /v1/accounts.
const STRIPE_V2 = '2026-12-16.endive';
async function stripeV2(method: 'GET' | 'POST', path: string, body?: unknown, idem?: string) {
  if (!STRIPE_KEY) throw new Fallo('Los pagos con tarjeta aún no están configurados en Glam Date', 503);
  const headers: Record<string, string> = { Authorization: `Bearer ${STRIPE_KEY}`, 'Stripe-Version': STRIPE_V2 };
  if (body) headers['Content-Type'] = 'application/json';
  if (idem) headers['Idempotency-Key'] = idem;
  const r = await fetch(`https://api.stripe.com/v2/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!r.ok) throw errorStripe(r.status, j?.error?.message ?? `error ${r.status}`);
  return j;
}

// Cuenta del centro (Accounts v2): cobra él (comerciante), con su panel de Stripe completo,
// paga él las comisiones de Stripe y Stripe responde de los saldos negativos. Glam Date no cobra comisión.
async function crearCuenta(salon: string, nombre: string, email: string | null) {
  return await stripeV2('POST', 'core/accounts', {
    display_name: nombre,
    ...(email ? { contact_email: email } : {}),
    identity: { country: 'es' },
    dashboard: 'full',
    defaults: { responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe' } },
    configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
    metadata: { salon_id: salon },
    include: ['configuration.merchant'],
  }, `acct-v2-${salon}`);
}

// Enlace para rellenar sus datos en Stripe
async function enlaceAlta(account: string) {
  const urls = { refresh_url: `${WEB_URL}?stripe=reintentar#/panel/ajustes`, return_url: `${WEB_URL}vuelta.html?stripe=vuelta` };
  try {
    return await stripeV2('POST', 'core/account_links', { account, use_case: { type: 'account_onboarding', account_onboarding: { configurations: ['merchant'], ...urls } } });
  } catch (e) {
    // Por si esta versión de la API no admite «configurations» en el enlace
    if (!/configurations/i.test((e as Fallo).detalle ?? (e as Error).message)) throw e;
    return await stripeV2('POST', 'core/account_links', { account, use_case: { type: 'account_onboarding', account_onboarding: urls } });
  }
}

// ¿Puede cobrar ya? (Accounts v2: la capacidad card_payments de la configuración de comerciante)
async function estadoCuenta(account: string) {
  const a = await stripeV2('GET', `core/accounts/${account}?include=configuration.merchant&include=requirements`);
  const pagos = a?.configuration?.merchant?.capabilities?.card_payments?.status === 'active';
  const pendientes = (a?.requirements?.entries ?? []).filter((x: { minimum_deadline?: { status?: string } }) => x?.minimum_deadline?.status === 'currently_due').length;
  return { id: account, charges_enabled: pagos, details_submitted: pagos || pendientes === 0 };
}

// ───────── ayudas ─────────
async function usuario(req: Request) {
  const auth = req.headers.get('Authorization') ?? '';
  if (!auth.startsWith('Bearer ')) throw new Fallo('Inicia sesión', 401);
  const sb = createClient(SUPABASE_URL, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data, error } = await sb.auth.getUser();
  if (error || !data.user) throw new Fallo('Inicia sesión', 401);
  return { id: data.user.id, sb, email: data.user.email ?? null };
}
// deno-lint-ignore no-explicit-any
async function esAdmin(sb: any, salon: string) {
  const { error } = await sb.rpc('salon_payments_status', { p_salon: salon });
  if (error) throw new Fallo('Sin permiso', 403);
}
const fecha = (iso: string, tz: string) => new Intl.DateTimeFormat('es-ES', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

async function guardarCuenta(acct: { id: string; charges_enabled: boolean; details_submitted: boolean }) {
  const { data } = await db.from('salon_payments').update({ charges_enabled: acct.charges_enabled, details_submitted: acct.details_submitted, updated_at: new Date().toISOString() })
    .eq('stripe_account_id', acct.id).select('salon_id').maybeSingle();
  // Si deja de poder cobrar, el centro deja de pedir señal (no se puede cobrar)
  if (data && !acct.charges_enabled) await db.from('salons').update({ deposit_pct: 0 }).eq('id', data.salon_id);
  return { connected: true, charges_enabled: acct.charges_enabled, details_submitted: acct.details_submitted };
}

// La cita de la clienta (con su centro), comprobando que es suya
async function citaDe(userId: string, id: string) {
  const { data: a } = await db.from('appointments').select('id,salon_id,starts_at,status,deposit_cents,deposit_status,hold_until,stripe_session_id,client:clients(user_id),salon:salons(name,timezone)').eq('id', id).maybeSingle();
  // deno-lint-ignore no-explicit-any
  const x = a as any;
  if (!x || x.client?.user_id !== userId) throw new Fallo('Cita no encontrada', 404);
  return x;
}

// ───────── acciones ─────────
async function conectar(req: Request, salon: string) {
  const { sb, email } = await usuario(req);
  await esAdmin(sb, salon);
  let { data: sp } = await db.from('salon_payments').select('*').eq('salon_id', salon).maybeSingle();
  if (!sp?.stripe_account_id) {
    const { data: s } = await db.from('salons').select('name').eq('id', salon).single();
    const acct = await crearCuenta(salon, s?.name ?? 'Centro', email);
    const { data } = await db.from('salon_payments').upsert({ salon_id: salon, stripe_account_id: acct.id, charges_enabled: false, details_submitted: false }).select('*').single();
    sp = data;
  }
  const link = await enlaceAlta(sp!.stripe_account_id);
  return { url: link.url };
}

async function estado(req: Request, salon: string) {
  const { sb } = await usuario(req);
  await esAdmin(sb, salon);
  const { data: sp } = await db.from('salon_payments').select('*').eq('salon_id', salon).maybeSingle();
  if (!sp?.stripe_account_id) return { connected: false, charges_enabled: false, details_submitted: false };
  return await guardarCuenta(await estadoCuenta(sp.stripe_account_id));
}

async function pagar(req: Request, id: string) {
  const { id: uid } = await usuario(req);
  const a = await citaDe(uid, id);
  if (a.status !== 'pending_payment') throw new Fallo(a.status === 'cancelled' ? 'Se acabó el tiempo para pagar: vuelve a reservar' : 'Esta cita no tiene nada que pagar');
  const { data: sp } = await db.from('salon_payments').select('*').eq('salon_id', a.salon_id).maybeSingle();
  if (!sp?.charges_enabled) throw new Fallo('Este centro no puede cobrar con tarjeta ahora mismo');
  // Stripe pide que la página dure al menos 30 minutos: se guarda el hueco 35
  const ahora = Date.now();
  if (!a.hold_until || Date.parse(a.hold_until) < ahora + 31 * 60000) {
    if (!a.hold_until || Date.parse(a.hold_until) < ahora) throw new Fallo('Se acabó el tiempo para pagar: vuelve a reservar');
    await db.from('appointments').update({ hold_until: new Date(ahora + 35 * 60000).toISOString() }).eq('id', id).eq('status', 'pending_payment');
  }
  // Si ya tiene una página de pago abierta, la misma (así no paga dos veces)
  if (a.stripe_session_id) {
    try {
      const prev = await stripe('GET', `checkout/sessions/${a.stripe_session_id}`, undefined, { account: sp.stripe_account_id });
      if (prev.status === 'open' && prev.expires_at * 1000 > ahora + 5 * 60000) return { url: prev.url };
      if (prev.payment_status === 'paid') { await pagada(prev); return { url: null }; }
    } catch { /* se abre otra */ }
  }
  const cuando = fecha(a.starts_at, a.salon.timezone);
  const session = await stripe('POST', 'checkout/sessions', {
    mode: 'payment', locale: 'es', client_reference_id: id,
    expires_at: Math.floor(ahora / 1000) + 30 * 60 + 30,
    line_items: [{ quantity: 1, price_data: { currency: 'eur', unit_amount: a.deposit_cents, product_data: { name: `Señal · ${a.salon.name}`, description: `Cita del ${cuando}. El resto se paga en el centro.` } } }],
    payment_intent_data: { description: `Señal · ${a.salon.name} · ${cuando}`, metadata: { appointment_id: id } },
    metadata: { appointment_id: id },
    success_url: `${WEB_URL}vuelta.html?pago=${id}`, cancel_url: `${WEB_URL}vuelta.html?pago=${id}&c=1`,
  }, { account: sp.stripe_account_id });
  await db.from('appointments').update({ stripe_session_id: session.id }).eq('id', id);
  return { url: session.url };
}

async function comprobar(req: Request, id: string) {
  const { id: uid } = await usuario(req);
  const a = await citaDe(uid, id);
  if (a.status === 'pending_payment' && a.stripe_session_id) {
    const { data: sp } = await db.from('salon_payments').select('stripe_account_id').eq('salon_id', a.salon_id).maybeSingle();
    if (sp?.stripe_account_id) {
      const s = await stripe('GET', `checkout/sessions/${a.stripe_session_id}`, undefined, { account: sp.stripe_account_id });
      if (s.payment_status === 'paid') await pagada(s);
    }
  }
  const { data } = await db.from('appointments').select('status,deposit_status').eq('id', id).single();
  return data;
}

// deno-lint-ignore no-explicit-any
async function pagada(s: any) {
  const id = s.metadata?.appointment_id ?? s.client_reference_id;
  if (!id) return;
  const pi = typeof s.payment_intent === 'string' ? s.payment_intent : s.payment_intent?.id;
  const { error } = await db.rpc('_deposit_paid', { p_appt: id, p_session: s.id, p_intent: pi, p_amount: s.amount_total });
  if (error) throw new Fallo(error.message, 500);
}

async function devolver(req: Request) {
  // No recibe datos: solo hace las devoluciones que la base de datos ya ha apuntado (con clave de idempotencia).
  // Si hay WEBHOOK_SECRET, se exige; si no, cualquiera puede pedir que se procese la cola.
  if (BD_SECRET && req.headers.get('x-bd-secret') !== BD_SECRET) throw new Fallo('Sin permiso', 403);
  const { data: pend } = await db.from('deposit_refunds').select('*').eq('status', 'pending').lt('attempts', 6).order('id').limit(20);
  let hechas = 0;
  for (const r of pend ?? []) {
    try {
      const ref = await stripe('POST', 'refunds', { payment_intent: r.payment_intent, amount: r.amount_cents, metadata: { appointment_id: r.appointment_id } },
        { account: r.stripe_account, idem: `refund-${r.payment_intent}` });
      await db.from('deposit_refunds').update({ status: 'done', stripe_refund_id: ref.id, done_at: new Date().toISOString(), attempts: r.attempts + 1 }).eq('id', r.id);
      // Devuelta: se apunta y se avisa a la clienta
      if (r.appointment_id) await db.rpc('_deposit_refunded', { p_appt: r.appointment_id });
      hechas++;
    } catch (e) {
      const fin = r.attempts + 1 >= 6;
      await db.from('deposit_refunds').update({ attempts: r.attempts + 1, last_error: (e as Fallo).detalle ?? (e as Error).message, status: fin ? 'failed' : 'pending' }).eq('id', r.id);
      if (fin && r.appointment_id) await db.from('appointments').update({ deposit_status: 'refund_failed' }).eq('id', r.appointment_id);
      console.error('Devolución fallida', r.payment_intent, (e as Error).message);
    }
  }
  return { ok: true, hechas };
}

// Prueba de la conexión con Stripe sin sesión, con una clave de un solo uso que solo se puede apuntar desde la base de datos
async function diagnostico(token: string, slug: string) {
  if (!token) throw new Fallo('Sin permiso', 403);
  const { data: t } = await db.from('pagos_diagnostico').delete().eq('token', token).gt('expires_at', new Date().toISOString()).select('token').maybeSingle();
  if (!t) throw new Fallo('Sin permiso', 403);
  const { data: s } = await db.from('salons').select('id,name').eq('slug', slug).single();
  let { data: sp } = await db.from('salon_payments').select('*').eq('salon_id', s!.id).maybeSingle();
  const pasos: string[] = [];
  if (!sp?.stripe_account_id) {
    const acct = await crearCuenta(s!.id, s!.name, null);
    pasos.push(`cuenta creada ${acct.id}`);
    ({ data: sp } = await db.from('salon_payments').upsert({ salon_id: s!.id, stripe_account_id: acct.id }).select('*').single());
  } else pasos.push(`cuenta ya existía ${sp.stripe_account_id}`);
  const link = await enlaceAlta(sp!.stripe_account_id);
  pasos.push(`enlace de alta ${link?.url ? 'creado' : 'SIN url'}`);
  const est = await guardarCuenta(await estadoCuenta(sp!.stripe_account_id));
  pasos.push(`puede cobrar: ${est.charges_enabled}`);
  return { ok: true, pasos };
}

async function avisoDeStripe(body: string, firma: string) {
  if (!(await firmaStripe(body, firma, STRIPE_WH, Date.now()))) throw new Fallo('Firma no válida', 400);
  const ev = JSON.parse(body);
  const o = ev.data?.object ?? {};
  switch (ev.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
      if (o.payment_status === 'paid') await pagada(o);
      break;
    case 'checkout.session.expired': {
      const id = o.metadata?.appointment_id ?? o.client_reference_id;
      if (id) await db.rpc('_deposit_expired', { p_appt: id, p_session: o.id });
      break;
    }
    case 'account.updated':
      // Aviso v1 de una cuenta v2: se pregunta a Stripe su estado real
      if (o.id) await guardarCuenta(await estadoCuenta(o.id).catch(() => ({ id: o.id, charges_enabled: !!o.charges_enabled, details_submitted: !!o.details_submitted })));
      break;
  }
  return { received: true };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return responder({ error: 'Solo POST' }, 405);
  try {
    const body = await req.text();
    const firma = req.headers.get('stripe-signature');
    if (firma) return responder(await avisoDeStripe(body, firma));
    const p = JSON.parse(body || '{}');
    switch (p.action) {
      case 'conectar': return responder(await conectar(req, p.salon_id));
      case 'estado': return responder(await estado(req, p.salon_id));
      case 'pagar': return responder(await pagar(req, p.appointment_id));
      case 'comprobar': return responder(await comprobar(req, p.appointment_id));
      case 'devolver': return responder(await devolver(req));
      case 'diagnostico': return responder(await diagnostico(p.token, p.slug));
      default: return responder({ error: 'Acción desconocida' }, 400);
    }
  } catch (e) {
    const st = e instanceof Fallo ? e.status : 500;
    if (st >= 500) console.error(e);
    return responder({ error: e instanceof Fallo ? e.message : 'Algo ha fallado. Inténtalo de nuevo en unos minutos.' }, st);
  }
});
