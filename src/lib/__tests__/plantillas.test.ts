// Los servicios de partida de la app (demo) y los de la base de datos tienen que ser los mismos
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { PLANTILLAS, plantillaDe } from '../plantillas';
import { createDemoApi } from '../demo';

const sql = readFileSync(new URL('../../../supabase/migrations/20261217000015_servicios_de_partida.sql', import.meta.url), 'utf8');
const enSql = [...sql.matchAll(/\('([^']+)', (\d+), '([^']+)', '([^']+)', (\d+), (\d+), (true|false)\)/g)]
  .map((m) => ({ kind: m[1], pos: +m[2], name: m[3], category: m[4], minutes: +m[5], euros: +m[6], from: m[7] === 'true' }));

describe('servicios de partida', () => {
  test('coinciden con los de la base de datos, en el mismo orden', () => {
    const enTs = Object.entries(PLANTILLAS).flatMap(([kind, xs]) => xs.map((x, i) => ({ kind, pos: i + 1, name: x.name, category: x.category, minutes: x.minutes, euros: x.euros, from: !!x.from })));
    expect(enSql).toEqual(enTs);
  });
  test('con un tipo que no está en la lista, los de peluquería', () => {
    expect(plantillaDe('Spa')).toBe(PLANTILLAS['Peluquería']);
  });
  test('una barbería nueva empieza con los servicios de barbería', async () => {
    const api = createDemoApi();
    await api.sendCode('612345678'); await api.verifyCode('612345678', '123456'); await api.saveProfile({ name: 'Ramón', email: null });
    await api.createSalon({ name: 'Barbería Nueva', kind: 'Barbería', town: 'Alcoy', address: '', phone: '965000009' });
    const id = (await api.mySalons()).find((s) => s.slug === 'barberia-nueva')!.id;
    const svc = await api.services(id);
    expect(svc.map((s) => s.name)).toEqual(PLANTILLAS['Barbería'].map((p) => p.name));
    expect(svc[0]).toMatchObject({ minutes: 30, price_cents: 1400, visible: true });
  });
});
