// Varias peluquerías en el modo demostración (mismas reglas que supabase/tests/varias_test.sql)
import { describe, expect, test } from 'vitest';
import { createDemoApi } from '../demo';

async function entrar() {
  const api = createDemoApi();
  await api.sendCode('612345678');
  await api.verifyCode('612345678', '123456');
  await api.saveProfile({ name: 'Lucía', email: null });
  return api;
}

describe('peluquerías', () => {
  test('el buscador encuentra las aprobadas por nombre, pueblo o código, sin acentos', async () => {
    const api = await entrar();
    expect((await api.searchSalons('salon marta')).map((s) => s.slug)).toEqual(['salon-marta']);
    expect((await api.searchSalons('ALCOY')).length).toBe(1);
    expect((await api.searchSalons('hg')).map((s) => s.slug)).toEqual(['hg']);
    expect(await api.searchSalons('m')).toEqual([]);
  });
  test('las pendientes no salen ni admiten reservas', async () => {
    const api = await entrar();
    expect(await api.searchSalons('ramon')).toEqual([]);
    await expect(api.salon('barberia-ramon')).rejects.toThrow('no encontrada');
    await expect(api.book('salon-ramon', ['svc-r1'], new Date(Date.now() + 5 * 864e5).toISOString(), '')).rejects.toThrow('aún no admite reservas');
  });
  test('alta de una peluquería: queda pendiente, con código único, y al aprobarla aparece', async () => {
    const api = await entrar();
    const slug = await api.createSalon({ name: 'Salón Marta', kind: 'Peluquería', town: 'Cocentaina', address: '', phone: '965 000 002' });
    expect(slug).toBe('salon-marta-2');
    const mia = (await api.mySalons()).find((s) => s.slug === slug)!;
    expect(mia).toMatchObject({ status: 'pending', is_admin: true });
    expect(await api.searchSalons('cocentaina')).toEqual([]);
    expect((await api.myNotices()).some((n) => n.kind === 'salon_new' && n.body.includes('Cocentaina'))).toBe(true);
    await api.platformSetStatus(mia.id, 'active');
    expect((await api.searchSalons('cocentaina')).length).toBe(1);
    expect((await api.salonNotices(mia.id)).some((n) => n.kind === 'salon_approved')).toBe(true);
  });
  test('la clienta añade y quita peluquerías de su lista', async () => {
    const api = await entrar();
    const antes = (await api.mySalons()).length;
    await api.addSalon('salon-marta');
    expect((await api.mySalons()).some((s) => s.slug === 'salon-marta')).toBe(true);
    await api.removeSalon('salon-marta');
    expect((await api.mySalons()).length).toBe(antes);
  });
  test('los servicios y la agenda son de cada peluquería', async () => {
    const api = await entrar();
    expect((await api.services('salon-marta')).every((s) => s.salon_id === 'salon-marta')).toBe(true);
    expect((await api.services('salon-hg')).some((s) => s.salon_id === 'salon-marta')).toBe(false);
    expect(await api.agenda('salon-marta', '2000-01-01', '2100-01-01')).toEqual([]);
  });
});
