// Suscripción de la peluquería: avisos del panel y la demostración
import { describe, expect, test } from 'vitest';
import { avisoSuscripcion } from '../../screens/admin/Panel';
import { createDemoApi } from '../demo';
import type { Billing } from '../types';

const dia = (n: number) => new Date(Date.now() + n * 864e5).toISOString();
const b = (o: Partial<Billing>): Billing => ({ state: 'free', free_until: dia(60), paid_until: null, auto_renew: null, environment: null, enforced: true, ...o });

describe('avisos de la suscripción', () => {
  test('en el periodo gratis, sin aviso hasta las dos últimas semanas', () => {
    expect(avisoSuscripcion(b({}))).toBeNull();
    expect(avisoSuscripcion(b({ free_until: dia(10) }))?.texto).toMatch(/periodo gratis termina/);
  });
  test('vencida: aviso fuerte si el cobro está encendido', () => {
    expect(avisoSuscripcion(b({ state: 'expired', free_until: dia(-1) }))).toMatchObject({ fuerte: true });
    expect(avisoSuscripcion(b({ state: 'expired', free_until: dia(-1), enforced: false }))).toMatchObject({ fuerte: false });
  });
  test('pagada: solo avisa si no se va a renovar y acaba pronto', () => {
    expect(avisoSuscripcion(b({ state: 'paid', paid_until: dia(20), auto_renew: true }))).toBeNull();
    expect(avisoSuscripcion(b({ state: 'paid', paid_until: dia(3), auto_renew: false }))?.texto).toMatch(/no se renovará/);
  });
});

describe('suscripción en la demostración', () => {
  test('3 meses gratis desde el alta y, al suscribirse, pagada un mes', async () => {
    const api = createDemoApi();
    await api.sendCode('612345678'); await api.verifyCode('612345678', '123456'); await api.saveProfile({ name: 'Ana', email: null });
    const antes = await api.billing('salon-hg');
    expect(antes.state).toBe('free');
    expect(Date.parse(antes.free_until)).toBeGreaterThan(Date.now() + 80 * 864e5);
    await api.activateSubscription('salon-hg', 'demo');
    const despues = await api.billing('salon-hg');
    expect(despues).toMatchObject({ state: 'paid', auto_renew: true });
    await expect(api.activateSubscription('salon-marta', 'demo')).rejects.toThrow('Solo quien administra');
  });
});
