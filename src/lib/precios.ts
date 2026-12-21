// Precio de una cita con productos y promociones.
// Es una COPIA del cálculo de la base de datos (_price en supabase/migrations/…09_productos_promociones.sql):
// si cambias una regla, cámbiala en los dos sitios y en sus pruebas (precios.test.ts y promociones_test.sql).
//   1. Packs válidos para el día de la cita, de más a menos ahorro (empate: el más antiguo).
//   2. A cada unidad fuera de un pack, el mejor descuento directo (no se suman entre sí).
//   3. El cupón, al final, sobre lo que quede de las unidades a las que se aplica (nunca las de un pack).
import { euros } from './format';
import type { CartProduct, Product, Promotion, Quote, QuoteLine, Service } from './types';

type Unit = { kind: 's' | 'p'; id: string; price: number; free: boolean; disc: number };

export const vigente = (p: Promotion, day: string) => p.active && (!p.starts_on || p.starts_on <= day) && (!p.ends_on || day <= p.ends_on);
/** Aún no ha caducado (puede empezar más adelante) */
export const noCaducada = (p: Promotion, day: string) => p.active && (!p.ends_on || day <= p.ends_on);
export const normalizaCodigo = (c: string | null | undefined) => (c ?? '').replace(/\s/g, '').toUpperCase();
const pct = (cents: number, percent: number) => Math.floor((cents * percent + 50) / 100);
const toca = (p: Promotion, u: { kind: 's' | 'p'; id: string }) =>
  !p.items.length || p.items.some((it) => (u.kind === 's' ? it.service_id === u.id : it.product_id === u.id));
const antes = (a: Promotion, b: Promotion) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const valor = (p: Promotion, cents: number) => (p.percent != null ? pct(cents, p.percent) : Math.min(p.amount_cents ?? 0, cents));

export type CotizarIn = {
  services: Pick<Service, 'id' | 'price_cents'>[];
  products: (CartProduct & { price_cents: number })[];
  promos: Promotion[];
  /** Día de la cita (AAAA-MM-DD, hora de la peluquería) */
  day: string;
  code?: string | null;
  /** Límites de uso del cupón (los comprueba quien tiene las citas): devuelve el error o null */
  couponCheck?: (p: Promotion) => string | null;
};

export function cotizar(o: CotizarIn): Quote {
  const units: Unit[] = [
    ...o.services.map((s) => ({ kind: 's' as const, id: s.id, price: s.price_cents, free: true, disc: 0 })),
    ...o.products.flatMap((p) => Array.from({ length: p.qty }, () => ({ kind: 'p' as const, id: p.id, price: p.price_cents, free: true, disc: 0 }))),
  ];
  const lines: QuoteLine[] = [];
  const add = (p: Promotion, cents: number, label = p.name) => {
    const l = lines.find((x) => x.promotion_id === p.id);
    if (l) l.cents += cents; else lines.push({ promotion_id: p.id, label, cents, kind: p.kind });
  };
  const itemKey = (it: Promotion['items'][number]) => (it.service_id ? { kind: 's' as const, id: it.service_id } : { kind: 'p' as const, id: it.product_id! });

  // 1 · Packs
  const packs = o.promos
    .filter((p) => p.kind === 'pack' && vigente(p, o.day) && p.items.length >= 2 && p.pack_price_cents != null)
    .map((p) => {
      const prices = p.items.map((it) => { const k = itemKey(it); return units.find((u) => u.kind === k.kind && u.id === k.id)?.price; });
      const total = prices.every((x) => x != null) ? prices.reduce<number>((a, x) => a + x!, 0) : null;
      return { p, sav: total == null ? null : total - p.pack_price_cents! };
    })
    .filter((x): x is { p: Promotion; sav: number } => x.sav != null && x.sav > 0)
    .sort((a, b) => b.sav - a.sav || antes(a.p, b.p));
  for (const { p } of packs) {
    for (;;) {
      const picked: number[] = [];
      let ok = true;
      for (const it of p.items) {
        const k = itemKey(it);
        const j = units.findIndex((u, i) => u.free && u.kind === k.kind && u.id === k.id && !picked.includes(i));
        if (j < 0) { ok = false; break; }
        picked.push(j);
      }
      if (!ok) break;
      const sav = picked.reduce((a, i) => a + units[i].price, 0) - p.pack_price_cents!;
      if (sav <= 0) break;
      picked.forEach((i) => (units[i].free = false));
      add(p, sav);
    }
  }

  // 2 · Descuentos directos
  const discounts = o.promos.filter((p) => p.kind === 'discount' && vigente(p, o.day));
  for (const u of units) {
    if (!u.free) continue;
    let best: { p: Promotion; v: number } | null = null;
    for (const p of discounts) {
      if (!toca(p, u)) continue;
      const v = valor(p, u.price);
      if (!best || v > best.v || (v === best.v && antes(p, best.p) < 0)) best = { p, v };
    }
    if (best && best.v > 0) { u.disc = best.v; add(best.p, best.v); }
  }

  // 3 · Cupón
  let coupon_error: string | null = null, coupon_id: string | null = null, coupon_code: string | null = null;
  const code = normalizaCodigo(o.code);
  if (code) {
    const cp = o.promos.find((p) => p.kind === 'coupon' && p.code === code);
    if (!cp || !cp.active) coupon_error = 'Ese cupón no existe o ya no está activo';
    else if ((cp.starts_on && o.day < cp.starts_on) || (cp.ends_on && o.day > cp.ends_on)) coupon_error = 'Ese cupón no vale para el día de tu cita';
    else coupon_error = o.couponCheck?.(cp) ?? null;
    if (cp && !coupon_error) {
      const base = units.filter((u) => u.free && toca(cp, u)).reduce((a, u) => a + u.price - u.disc, 0);
      if (base <= 0) coupon_error = 'El cupón no se aplica a lo que has elegido';
      else { add(cp, valor(cp, base), 'Cupón ' + code); coupon_id = cp.id; coupon_code = code; }
    }
  }

  const subtotal_cents = units.reduce((a, u) => a + u.price, 0);
  const discount_cents = lines.reduce((a, l) => a + l.cents, 0);
  return { subtotal_cents, discount_cents, total_cents: Math.max(subtotal_cents - discount_cents, 0), lines, coupon_id, coupon_code, coupon_error };
}

/** Productos de la cesta con su precio actual (los que ya no existan se quitan) */
export const conPrecio = (cart: CartProduct[], products: Product[]) =>
  cart.map((c) => ({ ...c, price_cents: products.find((p) => p.id === c.id)?.price_cents ?? -1 })).filter((c) => c.price_cents >= 0);

// ───────── textos para enseñar las promociones ─────────
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const fecha = (d: string) => `${+d.slice(8, 10)} de ${MESES[+d.slice(5, 7) - 1]}`;

export function fechasPromo(p: Pick<Promotion, 'starts_on' | 'ends_on'>) {
  if (p.starts_on && p.ends_on) return `Del ${fecha(p.starts_on)} al ${fecha(p.ends_on)}`;
  if (p.ends_on) return `Hasta el ${fecha(p.ends_on)}`;
  if (p.starts_on) return `Desde el ${fecha(p.starts_on)}`;
  return '';
}

export const cuanto = (p: Pick<Promotion, 'percent' | 'amount_cents'>) => (p.percent != null ? `${p.percent} %` : euros(p.amount_cents ?? 0));

export function nombresDe(p: Promotion, services: Pick<Service, 'id' | 'name'>[], products: Pick<Product, 'id' | 'name'>[]) {
  return p.items.map((it) => (it.service_id ? services.find((s) => s.id === it.service_id)?.name : products.find((x) => x.id === it.product_id)?.name)).filter(Boolean) as string[];
}

/** «20 % en Mechas», «Corte + Hidratación por 25 € (antes 30 €)», «10 % en todo» */
export function resumenPromo(p: Promotion, services: Pick<Service, 'id' | 'name' | 'price_cents'>[], products: Pick<Product, 'id' | 'name' | 'price_cents'>[]) {
  if (p.kind === 'highlight') return p.description ?? '';
  const names = nombresDe(p, services, products);
  if (p.kind === 'pack') {
    const before = p.items.reduce((a, it) => a + ((it.service_id ? services.find((s) => s.id === it.service_id) : products.find((x) => x.id === it.product_id))?.price_cents ?? 0), 0);
    return `${names.join(' + ')} por ${euros(p.pack_price_cents ?? 0)}${before > (p.pack_price_cents ?? 0) ? ` (antes ${euros(before)})` : ''}`;
  }
  return `${cuanto(p)} menos en ${names.length ? lista(names) : 'todo'}`;
}

export const lista = (xs: string[]) => (xs.length <= 1 ? xs.join('') : xs.slice(0, -1).join(', ') + ' y ' + xs[xs.length - 1]);

/** Etiqueta de descuento para la tarjeta de un servicio o producto («−20 %»), con el mejor descuento directo de hoy */
export function etiquetaDescuento(kind: 's' | 'p', id: string, price: number, promos: Promotion[], day: string) {
  let best: Promotion | null = null, bv = 0;
  for (const p of promos) {
    if (p.kind !== 'discount' || !vigente(p, day) || !toca(p, { kind, id })) continue;
    const v = valor(p, price);
    if (v > bv) { bv = v; best = p; }
  }
  return best ? `−${cuanto(best)}` : null;
}

/** Señal al reservar: el % del total, redondeado al céntimo; por debajo de 0,50 € (mínimo de Stripe) no se pide.
 *  COPIA de _deposit_for (supabase/migrations/20261218000020_senal.sql). */
export function senal(totalCents: number, pct: number): number | null {
  if (!pct || pct <= 0) return null;
  const c = Math.round(totalCents * pct / 100);
  return c < 50 ? null : c;
}
