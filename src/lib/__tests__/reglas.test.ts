import { describe, expect, it, vi } from 'vitest';
import { diaCorto, diaHora, fechaLarga, duracion, euros, hora, instante, telefonoE164 } from '../format';
import { freeSlots } from '../slots';
import type { Hours } from '../types';

const H: Hours[] = [
  { salon_id: 's', weekday: 2, opens: '09:30', closes: '14:00' },
  { salon_id: 's', weekday: 2, opens: '16:00', closes: '20:00' },
  { salon_id: 's', weekday: 6, opens: '09:00', closes: '14:00' },
];
const rules = { slot: 15, buffer: 10, minNotice: 120, maxDays: 60, tz: 'Europe/Madrid' };
const NOW = Date.parse('2026-12-14T08:00:00Z'); // lunes 14-12-2026, 9:00 en Madrid
const TUE = '2026-12-15';

describe('huecos', () => {
  it('martes: primero a las 9:30 y la keratina (2 h) no pasa de las 12:00 por la mañana', () => {
    const s = freeSlots({ from: TUE, days: 1, minutes: 120, hours: H, busy: [], closures: [], rules, now: NOW });
    expect(hora(s[0])).toBe('9:30');
    expect(s.filter((x) => hora(x) < '15').map((x) => hora(x)).pop()).toBe('12:00');
  });
  it('lunes cerrado y sábado sin tarde', () => {
    expect(freeSlots({ from: '2026-12-21', days: 1, minutes: 30, hours: H, busy: [], closures: [], rules, now: NOW })).toHaveLength(0);
    const sab = freeSlots({ from: '2026-12-19', days: 1, minutes: 30, hours: H, busy: [], closures: [], rules, now: NOW });
    expect(sab.every((x) => +hora(x).split(':')[0] < 14)).toBe(true);
  });
  it('respeta una cita existente con su margen de 10 min', () => {
    const start = Date.parse(instante(TUE, '09:30'));
    const busy = [{ start, end: start + 40 * 60000 }]; // 30 min + 10 de margen
    const s = freeSlots({ from: TUE, days: 1, minutes: 30, hours: H, busy, closures: [], rules, now: NOW }).map((x) => hora(x));
    expect(s[0]).toBe('10:15');
  });
  it('no ofrece huecos con menos de 2 h de antelación', () => {
    const now = Date.parse(instante(TUE, '10:00'));
    const s = freeSlots({ from: TUE, days: 1, minutes: 30, hours: H, busy: [], closures: [], rules, now });
    expect(hora(s[0])).toBe('12:00');
  });
  it('un cierre (formación de 12 a 13) bloquea esas horas', () => {
    const closures = [{ start: Date.parse(instante(TUE, '12:00')), end: Date.parse(instante(TUE, '13:00')) }];
    const s = freeSlots({ from: TUE, days: 1, minutes: 30, hours: H, busy: [], closures, rules, now: NOW }).map((x) => hora(x));
    expect(s).toContain('11:30');
    expect(s).not.toContain('11:45');
    expect(s).not.toContain('12:30');
    expect(s).toContain('13:00');
  });
});

describe('fechas y formatos', () => {
  it('hora local correcta en invierno y en verano', () => {
    expect(instante('2026-12-15', '09:30')).toBe('2026-12-15T08:30:00.000Z');
    expect(instante('2026-07-14', '09:30')).toBe('2026-07-14T07:30:00.000Z');
    expect(instante('2027-03-28', '10:00')).toBe('2027-03-28T08:00:00.000Z'); // día del cambio de hora
  });
  it('textos', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-16T10:00:00Z'));
    expect(diaHora('2026-12-15T08:30:00Z')).toBe('Martes 15 de diciembre, 9:30');
    // Siempre con el mes, y con el año si no es el actual
    expect(diaCorto('2026-12-16T15:00:00Z')).toBe('Miércoles 16 de diciembre');
    expect(diaCorto('2027-01-01T08:30:00Z')).toBe('Viernes 1 de enero de 2027');
    expect(fechaLarga('2027-01-01')).toBe('Viernes 1 de enero de 2027');
    vi.useRealTimers();
    expect(duracion(105)).toBe('1 h 45 min');
    expect(euros(3300)).toBe('33 €');
    expect(euros(1250)).toBe('12,50 €');
  });
  it('teléfonos', () => {
    expect(telefonoE164('600 000 000')).toBe('+34600000000');
    expect(telefonoE164('0034 600000000')).toBe('+34600000000');
    expect(telefonoE164('12')).toBeNull();
  });
});
