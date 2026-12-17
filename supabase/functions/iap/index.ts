// Glam Date · suscripción de las peluquerías con el pago de Apple
// Dos entradas (POST):
//   · { action: 'activar', salon_id, jws } desde la app, con la sesión de la peluquera (Authorization: Bearer …):
//     la transacción firmada que devuelve StoreKit al comprar o al restaurar.
//   · { signedPayload } desde Apple: notificaciones del servidor de App Store (versión 2): renovaciones, bajas, reembolsos…
// Todo se comprueba con la firma de Apple (verificar.ts) antes de tocar la base de datos, y se guarda con _iap_apply.
// verify_jwt = false (Apple no manda sesión); la sesión de la peluquera se comprueba aquí.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { aplicar, verificarJWS, type Notificacion, type Renovacion, type Transaccion } from './verificar.ts';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const SERVER_KEY = Deno.env.get('SUPABASE_SECRET_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const db = createClient(URL_, SERVER_KEY, { auth: { persistSession: false } });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const responder = (cuerpo: unknown, status = 200) => Response.json(cuerpo, { status, headers: CORS });

// Raíz de Apple (Apple Root CA - G3): se descarga de apple.com la primera vez y se guarda en memoria
let RAIZ: Uint8Array | null = null;
async function raiz() {
  if (!RAIZ) {
    const r = await fetch('https://www.apple.com/certificateauthority/AppleRootCA-G3.cer');
    if (!r.ok) throw new Error('No se ha podido descargar la raíz de Apple');
    RAIZ = new Uint8Array(await r.arrayBuffer());
  }
  return RAIZ;
}

async function guardar(salon: string, usuario: string | null, t: Transaccion, r: Renovacion | null, tipo?: string) {
  const { hasta, renueva } = aplicar(t, r, tipo);
  const { data, error } = await db.rpc('_iap_apply', {
    p_salon: salon, p_user: usuario, p_original: t.originalTransactionId, p_product: t.productId,
    p_expires: hasta.toISOString(), p_env: t.environment, p_auto: renueva,
  });
  if (error) throw new Error(error.message);
  return data;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return responder({ error: 'Solo POST' }, 405);
  let cuerpo: Record<string, unknown>;
  try { cuerpo = await req.json(); } catch { return responder({ error: 'Cuerpo no válido' }, 400); }

  try {
    const r = await raiz();

    // ───── Notificación de Apple ─────
    if (typeof cuerpo.signedPayload === 'string') {
      const n = await verificarJWS<Notificacion>(cuerpo.signedPayload, { raiz: r });
      if (n.notificationType === 'TEST' || !n.data?.signedTransactionInfo) return responder({ ok: true });
      const t = await verificarJWS<Transaccion>(n.data.signedTransactionInfo, { raiz: r });
      const ren = n.data.signedRenewalInfo ? await verificarJWS<Renovacion>(n.data.signedRenewalInfo, { raiz: r }) : null;
      // La peluquería: la que se puso al comprar (appAccountToken) o la que ya tiene esa suscripción
      let salon = t.appAccountToken ?? null;
      if (!salon) {
        const { data } = await db.from('salon_billing').select('salon_id').eq('original_transaction_id', t.originalTransactionId).maybeSingle();
        salon = data?.salon_id ?? null;
      }
      if (!salon) { console.error('Notificación sin peluquería', n.notificationType, t.originalTransactionId); return responder({ ok: true }); }
      await guardar(salon, null, t, ren, n.notificationType);
      return responder({ ok: true });
    }

    // ───── Compra o restauración desde la app ─────
    if (cuerpo.action === 'activar') {
      const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
      const { data: u } = await db.auth.getUser(token);
      if (!u?.user) return responder({ error: 'Entra con tu móvil para suscribirte' }, 401);
      const salon = String(cuerpo.salon_id ?? '');
      const t = await verificarJWS<Transaccion>(String(cuerpo.jws ?? ''), { raiz: r });
      if (t.appAccountToken && t.appAccountToken.toLowerCase() !== salon.toLowerCase()) throw new Error('Esa compra es de otra peluquería');
      const res = await guardar(salon, u.user.id, t, null);
      return responder({ ok: true, ...res });
    }
    return responder({ error: 'Acción desconocida' }, 400);
  } catch (e) {
    console.error('iap', String(e));
    return responder({ error: (e as Error).message }, 400);
  }
});
