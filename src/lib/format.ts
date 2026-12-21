// Formatos en español de España, siempre en la hora de la peluquería
export const TZ = 'Europe/Madrid';

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const DIAS_C = ['DOM', 'LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** Partes de una fecha en la zona de la peluquería */
export function parts(iso: string | Date, tz = TZ) {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' });
  const o: Record<string, string> = {};
  for (const p of f.formatToParts(d)) o[p.type] = p.value;
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(o.weekday);
  return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour, min: +o.minute, wd, date: `${o.year}-${o.month}-${o.day}` };
}

export const hora = (iso: string, tz = TZ) => { const p = parts(iso, tz); return `${p.h}:${String(p.min).padStart(2, '0')}`; };
// Siempre con el mes (y el año si no es el actual): «Viernes 1» solo no dice de qué mes es
const anoSiOtro = (y: number, tz: string) => (y !== parts(new Date(), tz).y ? ` de ${y}` : '');
export const diaLargo = (iso: string, tz = TZ) => { const p = parts(iso, tz); return `${DIAS[p.wd]} ${p.d} de ${MESES[p.m - 1]}${anoSiOtro(p.y, tz)}`; };
export const diaCorto = (iso: string, tz = TZ) => cap(diaLargo(iso, tz));
export const diaHora = (iso: string, tz = TZ) => `${cap(diaLargo(iso, tz))}, ${hora(iso, tz)}`;
export const diaSemanaCorto = (date: string) => DIAS_C[new Date(date + 'T12:00:00Z').getUTCDay()];
export const diaNum = (date: string) => +date.slice(8, 10);
export const mesDe = (date: string) => cap(MESES[+date.slice(5, 7) - 1]);
export const fechaLarga = (date: string) => { const d = new Date(date + 'T12:00:00Z'); return `${cap(DIAS[d.getUTCDay()])} ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}${anoSiOtro(d.getUTCFullYear(), TZ)}`; };
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const euros = (cents: number) => {
  const e = cents / 100;
  return (Number.isInteger(e) ? String(e) : e.toFixed(2).replace('.', ',')) + ' €';
};
export const precio = (cents: number, desde: boolean) => (desde ? 'desde ' : '') + euros(cents);

export const duracion = (m: number) => {
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return `${h} h${r ? ` ${r} min` : ''}`;
};

export const duracionCorta = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ' ' + (m % 60) : ''}`);

/** Hoy (YYYY-MM-DD) en la zona de la peluquería */
export const hoy = (tz = TZ) => parts(new Date(), tz).date;
export const sumaDias = (date: string, n: number) => {
  const d = new Date(date + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** Lunes = 1 … domingo = 7 */
export const isoDow = (date: string) => { const w = new Date(date + 'T12:00:00Z').getUTCDay(); return w === 0 ? 7 : w; };

/** Instante (ISO UTC) de una fecha y hora locales de la peluquería */
export function instante(date: string, hm: string, tz = TZ): string {
  const [h, m] = hm.split(':').map(Number);
  const guess = Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), h, m);
  // ajusta por la diferencia horaria de ese día (verano/invierno)
  for (let off = 0, i = 0; i < 3; i++) {
    const p = parts(new Date(guess - off), tz);
    const shown = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min);
    const diff = shown - guess;
    if (diff === 0) return new Date(guess - off).toISOString();
    off += diff;
  }
  return new Date(guess).toISOString();
}

/** +34 por defecto; acepta 600 000 000, 600000000, +34 600…, 0034… */
export function telefonoE164(input: string): string | null {
  let t = input.replace(/[^\d+]/g, '');
  if (t.startsWith('00')) t = '+' + t.slice(2);
  if (!t.startsWith('+')) t = '+34' + t;
  return /^\+\d{9,15}$/.test(t) ? t : null;
}
export const telefonoBonito = (e164: string | null) => {
  if (!e164) return '';
  const m = e164.match(/^\+34(\d{3})(\d{3})(\d{3})$/);
  return m ? `${m[1]} ${m[2]} ${m[3]}` : e164;
};

export const ESTADO: Record<string, string> = {
  pending_payment: 'Falta pagar la señal',
  confirmed: 'Confirmada',
  change_pending: 'Cambio pendiente',
  rejected: 'Rechazada',
  cancelled: 'Cancelada',
  done: 'Atendida',
  no_show: 'No se presentó',
};

/** Estado de la señal en palabras (para la clienta y el centro) */
export const SENAL: Record<string, string> = {
  pending: 'Señal sin pagar',
  paid: 'Señal pagada',
  expired: 'Señal sin pagar',
  refund_pending: 'Devolviendo la señal',
  refunded: 'Señal devuelta',
  refund_failed: 'No se pudo devolver la señal',
};
