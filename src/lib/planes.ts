// Planes de la suscripción «Glam Date para centros» (mismo grupo en App Store Connect).
// El servidor (supabase/functions/iap/verificar.ts, PRODUCTOS) acepta los mismos.
export const PLAN_MENSUAL = 'glamdate.peluqueria.mensual';
export const PLAN_ANUAL = 'glamdate.centros.anual';

export type Plan = { id: string; nombre: string; periodo: 'mes' | 'año'; precio: string; nota?: string };

/** Precios por defecto (los de la tienda española); en el iPhone se usan los que da Apple */
export const PLANES: Plan[] = [
  { id: PLAN_ANUAL, nombre: 'Anual', periodo: 'año', precio: '149,99 €', nota: 'Ahorras 2 meses' },
  { id: PLAN_MENSUAL, nombre: 'Mensual', periodo: 'mes', precio: '14,99 €' },
];

export const periodoDe = (productId: string | null | undefined) => (productId === PLAN_ANUAL ? 'año' : 'mes');
