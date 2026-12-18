// Señal al reservar en la demostración (mismas reglas que supabase/tests/senal_test.sql)
import { describe, expect, test } from 'vitest';
import { createDemoApi } from '../demo';
import { hoy } from '../format';

async function entrar() {
  const api = createDemoApi();
  await api.sendCode('612345678'); await api.verifyCode('612345678', '123456'); await api.saveProfile({ name: 'Ana', email: null });
  const svc = (await api.services('salon-hg')).find((s) => s.visible)!;
  // Huecos a más de 2 días (para poder cancelar a tiempo)
  const huecos = (await api.slots('salon-hg', [svc.id], hoy('Europe/Madrid'), 30)).filter((h) => Date.parse(h) > Date.now() + 2 * 864e5);
  return { api, svc, huecos };
}

describe('señal al reservar', () => {
  test('sin Stripe no se puede pedir; conectado, sí', async () => {
    const { api } = await entrar();
    await expect(api.setDeposit('salon-hg', 30)).rejects.toThrow('conecta tu cuenta de Stripe');
    expect(await api.connectPayments('salon-hg')).toBeNull();
    await expect(api.setDeposit('salon-hg', 25)).rejects.toThrow('10, 20, 30, 50 o 100');
    await api.setDeposit('salon-hg', 30);
    expect(await api.payments('salon-hg')).toMatchObject({ charges_enabled: true, deposit_pct: 30 });
  });
  test('reserva → espera el pago → pagada y confirmada → cancela a tiempo y se devuelve', async () => {
    const { api, svc, huecos } = await entrar();
    await api.connectPayments('salon-hg'); await api.setDeposit('salon-hg', 30);
    const id = await api.book('salon-hg', [svc.id], huecos[0], '');
    let a = (await api.myAppointments('salon-hg')).find((x) => x.id === id)!;
    expect(a).toMatchObject({ status: 'pending_payment', deposit_status: 'pending', deposit_cents: Math.round(a.price_cents * 0.3) });
    expect(await api.slots('salon-hg', [svc.id], hoy('Europe/Madrid'), 30)).not.toContain(huecos[0]);
    expect((await api.salonNotices('salon-hg')).some((n) => n.appointment_id === id)).toBe(false);
    await api.payDeposit(id);
    a = (await api.myAppointments('salon-hg')).find((x) => x.id === id)!;
    expect(a).toMatchObject({ status: 'confirmed', deposit_status: 'paid' });
    expect((await api.salonNotices('salon-hg')).find((n) => n.appointment_id === id)?.title).toBe('Reserva nueva · señal pagada');
    await api.cancel(id);
    a = (await api.myAppointments('salon-hg')).find((x) => x.id === id)!;
    expect(a).toMatchObject({ status: 'cancelled', deposit_status: 'refunded' });
    expect((await api.myNotices()).some((n) => n.title === 'Te hemos devuelto la señal')).toBe(true);
  });
  test('sin señal (0 %) se confirma al momento', async () => {
    const { api, svc, huecos } = await entrar();
    const id = await api.book('salon-hg', [svc.id], huecos[1], '');
    expect((await api.myAppointments('salon-hg')).find((x) => x.id === id)).toMatchObject({ status: 'confirmed' });
  });
});
