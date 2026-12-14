// Cálculo de huecos para el modo demostración. Sigue las mismas reglas que available_slots() de la base de datos.
import { instante, isoDow, parts, sumaDias } from './format';
import type { Hours } from './types';

export type Busy = { start: number; end: number }; // ms; end ya incluye el margen
export type Rules = { slot: number; buffer: number; minNotice: number; maxDays: number; tz: string };

const toMin = (hm: string) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export function freeSlots(opts: {
  from: string; days: number; minutes: number; hours: Hours[]; busy: Busy[]; closures: Busy[]; rules: Rules; now?: number;
}): string[] {
  const { from, days, minutes, hours, busy, closures, rules } = opts;
  const now = opts.now ?? Date.now();
  const out: string[] = [];
  for (let i = 0; i < days; i++) {
    const date = sumaDias(from, i);
    for (const h of hours.filter((x) => x.weekday === isoDow(date))) {
      const o = toMin(h.opens), c = toMin(h.closes);
      for (let m = o; m + minutes <= c; m += rules.slot) {
        const startIso = instante(date, hm(m), rules.tz);
        const s = Date.parse(startIso);
        if (s < now + rules.minNotice * 60000 || s > now + rules.maxDays * 86400000) continue;
        const blockEnd = s + (minutes + rules.buffer) * 60000;
        const svcEnd = s + minutes * 60000;
        if (busy.some((b) => s < b.end && blockEnd > b.start)) continue;
        if (closures.some((b) => s < b.end && svcEnd > b.start)) continue;
        out.push(startIso);
      }
    }
  }
  return out;
}

/** ¿Está libre (solo solapes)? Lo usa la peluquera, que puede dar citas fuera de horario. */
export const overlaps = (start: number, minutes: number, buffer: number, busy: Busy[]) =>
  busy.some((b) => start < b.end && start + (minutes + buffer) * 60000 > b.start);

export const localDate = (iso: string, tz: string) => parts(iso, tz).date;
