// Los mismos casos que supabase/tests/promociones_test.sql: el cálculo de la app y el de la base de datos dan lo mismo.
import { describe, expect, it } from 'vitest';
import { cotizar, etiquetaDescuento, fechasPromo, resumenPromo } from '../precios';
import type { Promotion } from '../types';

const S = { corte: 1800, caballero: 1200, hidratacion: 1200, mechas: 5500, matiz: 1500, lavar: 1500, recogido: 3000 };
const svc = (...ids: (keyof typeof S)[]) => ids.map((id) => ({ id, price_cents: S[id] }));
let n = 0;
const P = (o: Partial<Promotion> & Pick<Promotion, 'kind' | 'name'>): Promotion => ({
  id: 'p' + String(++n).padStart(2, '0'), salon_id: 's', description: null, code: null, percent: null, amount_cents: null, pack_price_cents: null,
  starts_on: null, ends_on: null, max_uses: null, once_per_client: true, active: true, created_at: `2026-12-14T10:00:${String(n).padStart(2, '0')}Z`, items: [], ...o,
});
const items = (...ids: string[]) => ids.map((id) => (id.startsWith('prod-') ? { service_id: null, product_id: id } : { service_id: id, product_id: null }));

const d1 = P({ kind: 'discount', name: 'Mechas −20 %', percent: 20, items: items('mechas') });
const d2 = P({ kind: 'discount', name: 'Champú −3 €', amount_cents: 300, items: items('prod-champu') });
const d3 = P({ kind: 'discount', name: 'Todo −10 %', percent: 10 });
const pk = P({ kind: 'pack', name: 'Corte + hidratación', pack_price_cents: 2500, items: items('corte', 'hidratacion') });
const caro = P({ kind: 'pack', name: 'Pack caro', pack_price_cents: 9000, items: items('matiz', 'lavar') });
const c1 = P({ kind: 'coupon', name: 'Bienvenida', code: 'BIENVENIDA', percent: 10, max_uses: 2 });
const fiesta = P({ kind: 'coupon', name: 'Fiesta', code: 'FIESTA5', amount_cents: 500, ends_on: '2026-12-14', items: items('recogido') });
const matiz2 = P({ kind: 'coupon', name: 'Matiz', code: 'MATIZ2', amount_cents: 200, items: items('matiz') });
const pausa = P({ kind: 'coupon', name: 'Pausado', code: 'PAUSA', percent: 50, active: false });
const promos = [d1, d2, d3, pk, caro, c1, fiesta, matiz2, pausa];
const DAY = '2026-12-22';
const champu = (qty: number) => [{ id: 'prod-champu', qty, price_cents: 1400 }];

describe('precio con promociones', () => {
  it('caso completo: pack, el mejor descuento a cada cosa y nada más al pack', () => {
    const q = cotizar({ services: svc('corte', 'hidratacion', 'mechas'), products: champu(2), promos, day: DAY });
    expect(q.subtotal_cents).toBe(11300);
    expect(q.lines).toEqual([
      { promotion_id: pk.id, label: 'Corte + hidratación', cents: 500, kind: 'pack' },
      { promotion_id: d1.id, label: 'Mechas −20 %', cents: 1100, kind: 'discount' },
      { promotion_id: d2.id, label: 'Champú −3 €', cents: 600, kind: 'discount' },
    ]);
    expect(q.total_cents).toBe(9100);
    expect(q.coupon_error).toBeNull();
  });
  it('cupón del 10 % sobre lo que queda fuera del pack', () => {
    const q = cotizar({ services: svc('corte', 'hidratacion', 'mechas'), products: champu(2), promos, day: DAY, code: ' bienvenida' });
    expect(q.lines[3]).toEqual({ promotion_id: c1.id, label: 'Cupón BIENVENIDA', cents: 660, kind: 'coupon' });
    expect(q.total_cents).toBe(8440);
    expect(q.coupon_code).toBe('BIENVENIDA');
  });
  it('un pack más caro que sus elementos no se aplica', () => {
    expect(cotizar({ services: svc('matiz', 'lavar'), products: [], promos, day: DAY }).total_cents).toBe(2700);
  });
  it('errores del cupón', () => {
    const e = (code: string, s = svc('corte')) => cotizar({ services: s, products: [], promos, day: DAY, code }).coupon_error;
    expect(e('NOEXISTE')).toMatch(/no existe/);
    expect(e('PAUSA')).toMatch(/no existe o ya no está activo/);
    expect(e('FIESTA5', svc('recogido'))).toMatch(/día de tu cita/);
    expect(e('MATIZ2')).toMatch(/no se aplica/);
    expect(cotizar({ services: svc('corte'), products: [], promos, day: DAY, code: 'BIENVENIDA', couponCheck: () => 'Ya has usado ese cupón' }).coupon_error).toBe('Ya has usado ese cupón');
  });
  it('Carmen: 12 € − 10 % − 10 % del resto = 9,72 €', () => {
    expect(cotizar({ services: svc('caballero'), products: [], promos, day: DAY, code: 'BIENVENIDA' }).total_cents).toBe(972);
  });
  it('sin la hidratación ni los champús ya no hay pack', () => {
    const base = 1800 - 180 + 5500 - 1100;
    expect(cotizar({ services: svc('corte', 'mechas'), products: [], promos, day: DAY, code: 'BIENVENIDA' }).total_cents).toBe(base - Math.floor((base * 10 + 50) / 100));
  });
  it('dos packs con el mismo producto se reparten las unidades', () => {
    const duo = P({ kind: 'pack', name: '2 champús', pack_price_cents: 2000, items: items('prod-champu', 'prod-mascarilla') });
    const q = cotizar({ services: [], products: [{ id: 'prod-champu', qty: 2, price_cents: 1400 }, { id: 'prod-mascarilla', qty: 2, price_cents: 2000 }], promos: [duo], day: DAY });
    expect(q.lines).toEqual([{ promotion_id: duo.id, label: '2 champús', cents: 2 * 1400, kind: 'pack' }]);
  });
  it('fuera de fechas no se aplica', () => {
    const navidad = P({ kind: 'discount', name: 'Navidad', percent: 50, starts_on: '2026-12-20', ends_on: '2026-12-24' });
    expect(cotizar({ services: svc('corte'), products: [], promos: [navidad], day: '2026-12-19' }).total_cents).toBe(1800);
    expect(cotizar({ services: svc('corte'), products: [], promos: [navidad], day: '2026-12-24' }).total_cents).toBe(900);
  });
});

describe('textos', () => {
  const services = [{ id: 'corte', name: 'Corte mujer', price_cents: 1800 }, { id: 'hidratacion', name: 'Hidratación', price_cents: 1200 }, { id: 'mechas', name: 'Mechas', price_cents: 5500 }];
  it('resúmenes', () => {
    expect(resumenPromo(pk, services, [])).toBe('Corte mujer + Hidratación por 25 € (antes 30 €)');
    expect(resumenPromo(d1, services, [])).toBe('20 % menos en Mechas');
    expect(resumenPromo(d3, services, [])).toBe('10 % menos en todo');
    expect(fechasPromo({ starts_on: null, ends_on: '2027-01-06' })).toBe('Hasta el 6 de enero');
    expect(etiquetaDescuento('s', 'mechas', 5500, promos, DAY)).toBe('−20 %');
    expect(etiquetaDescuento('p', 'prod-champu', 1400, promos, DAY)).toBe('−3 €');
  });
});
