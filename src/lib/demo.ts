// Modo demostración: todo funciona en el propio navegador, sin servidor ni SMS.
// Código de acceso: 123456. La misma persona es clienta y peluquera para poder probar las dos partes.
// Datos de ejemplo (servicios, precios, horario, clientas): los pondrá H&G.
import { diaHora as diaHoraCap, hoy, instante, isoDow, sumaDias, telefonoE164 } from './format';
import { freeSlots, overlaps, type Busy } from './slots';
import type { Api, Appointment, Client, Closure, Hours, Notice, Profile, Salon, Service, Status } from './types';

type Store = {
  v: 1;
  user: Profile | null;
  pendingPhone: string | null;
  salon: Salon;
  services: Service[];
  hours: Hours[];
  closures: Closure[];
  clients: Client[];
  appointments: Appointment[];
  notices: (Notice & { user_id: string | null; salon_id: string })[];
  seq: number;
};

const KEY = 'beauty-date-demo-v1';
// En mitad de frase, en minúscula (igual que los avisos del servidor)
const diaHora = (iso: string) => diaHoraCap(iso).replace(/^./, (c) => c.toLowerCase());
const SALON_ID = 'salon-hg';
const ME = 'demo-user';
const ACTIVE: Status[] = ['confirmed', 'change_pending', 'done', 'no_show'];
const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

function seed(): Store {
  const salon: Salon = {
    id: SALON_ID, slug: 'hg', name: 'H&G', phone: '[teléfono de H&G]', address: '[dirección de H&G]', timezone: 'Europe/Madrid',
    slot_minutes: 15, buffer_minutes: 10, min_notice_minutes: 120, max_days: 60, cancel_hours: 24, reminder_hours: 24, sms_reminders: true,
    banner_eyebrow: 'Navidad en H&G', banner_title: 'Peinados de fiesta', banner_text: 'Recogidos y ondas para las cenas de diciembre.',
  };
  const S = (name: string, category: string, minutes: number, euros: number, position: number): Service =>
    ({ id: 'svc-' + position, salon_id: SALON_ID, name, category, minutes, price_cents: euros * 100, price_from: false, position, visible: true });
  const services = [
    S('Corte mujer', 'Corte', 30, 18, 1), S('Corte caballero', 'Corte', 20, 12, 2), S('Arreglo de flequillo', 'Corte', 10, 5, 3),
    S('Tinte de raíz', 'Color', 60, 32, 4), S('Mechas', 'Color', 90, 55, 5), S('Matiz', 'Color', 20, 15, 6),
    S('Lavar y peinar', 'Peinado', 30, 15, 7), S('Recogido de fiesta', 'Peinado', 45, 30, 8),
    S('Hidratación', 'Tratamiento', 20, 12, 9), S('Alisado de keratina', 'Tratamiento', 120, 90, 10),
  ];
  const hours: Hours[] = [];
  for (const d of [2, 3, 4, 5]) hours.push({ salon_id: SALON_ID, weekday: d, opens: '09:30', closes: '14:00' }, { salon_id: SALON_ID, weekday: d, opens: '16:00', closes: '20:00' });
  hours.push({ salon_id: SALON_ID, weekday: 6, opens: '09:00', closes: '14:00' });
  hours.forEach((h, i) => (h.id = i + 1));

  const C = (name: string, phone: string, notes = '', no_shows = 0): Client =>
    ({ id: 'cli-' + name.split(' ')[0].toLowerCase(), salon_id: SALON_ID, user_id: null, name, phone, private_notes: notes, no_shows, created_at: new Date().toISOString() });
  const clients = [
    C('Carmen Ruiz', '+34655118230', 'Tinte 6.1 + 20 vol, 35 min.'), C('Andrés Gil', '+34699402771'), C('Elena Sanz', '+34634902155', 'Primera visita.'),
    C('Pilar Ortega', '+34914562210'), C('Rosa Medina', '+34622870431', 'Prefiere el flequillo largo.', 1),
  ];
  const st: Store = { v: 1, user: null, pendingPhone: null, salon, services, hours, closures: [], clients, appointments: [], notices: [], seq: 1 };

  // Citas de ejemplo en los próximos días de apertura (y hoy, si abre)
  const plan: [string, string, string[], string?][][] = [
    [['cli-carmen', '09:30', ['svc-4', 'svc-6'], ''], ['cli-andrés', '11:15', ['svc-2']], ['cli-elena', '16:00', ['svc-5', 'svc-9'], 'Tengo el pelo muy largo.'], ['cli-pilar', '18:30', ['svc-8'], 'Boda el sábado.']],
    [['cli-rosa', '10:00', ['svc-1', 'svc-7']], ['cli-andrés', '17:00', ['svc-2']]],
    [['cli-elena', '12:00', ['svc-7']], ['cli-carmen', '16:30', ['svc-10']]],
  ];
  let day = hoy(), k = 0;
  for (let i = 0; i < 14 && k < plan.length; i++, day = sumaDias(day, 1)) {
    if (!hours.some((h) => h.weekday === isoDow(day))) continue;
    for (const [cid, t, svc, note] of plan[k]) {
      const start = instante(day, t);
      insertAppt(st, cid, start, svc, note || null, 'client');
    }
    k++;
  }
  st.appointments.forEach((a) => { if (Date.parse(a.starts_at) + a.minutes * 60000 < Date.now()) a.status = 'done'; });
  return st;
}

function insertAppt(st: Store, clientId: string, start: string, serviceIds: string[], note: string | null, by: 'client' | 'salon'): Appointment {
  const svc = serviceIds.map((id) => st.services.find((s) => s.id === id)!).filter(Boolean);
  const minutes = svc.reduce((a, s) => a + s.minutes, 0);
  const a: Appointment = {
    id: 'apt-' + uid(), salon_id: SALON_ID, client_id: clientId, starts_at: start,
    ends_at: new Date(Date.parse(start) + minutes * 60000).toISOString(), minutes,
    price_cents: svc.reduce((a2, s) => a2 + s.price_cents, 0), status: 'confirmed', changed_by_salon: false, prev_starts_at: null,
    note, reject_reason: null, created_by: by, created_at: new Date().toISOString(),
    services: svc.map((s, i) => ({ service_id: s.id, name: s.name, minutes: s.minutes, price_cents: s.price_cents, position: i + 1 })),
  };
  st.appointments.push(a);
  return a;
}

export function createDemoApi(): Api {
  let st: Store;
  try { st = JSON.parse(localStorage.getItem(KEY) || 'null') as Store; } catch { st = null as unknown as Store; }
  if (!st || st.v !== 1) st = seed();
  const listeners = new Set<() => void>();
  const authListeners = new Set<() => void>();
  // Varias pestañas (clienta y peluquera) comparten los datos: si otra pestaña guarda, esta los vuelve a leer
  try {
    window.addEventListener('storage', (e) => {
      if (e.key !== KEY || !e.newValue) return;
      try { st = JSON.parse(e.newValue) as Store; } catch { return; }
      listeners.forEach((f) => f());
    });
  } catch { /* sin ventana */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* sin almacenamiento: sigue en memoria */ } listeners.forEach((f) => f()); };
  const wait = <T,>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 120));
  const fail = (m: string): never => { throw new Error(m); };

  const busy = (exclude?: string | null): Busy[] => st.appointments
    .filter((a) => ACTIVE.includes(a.status) && a.id !== exclude)
    .map((a) => ({ start: Date.parse(a.starts_at), end: Date.parse(a.starts_at) + (a.minutes + st.salon.buffer_minutes) * 60000 }));
  const closures = (): Busy[] => st.closures.map((c) => ({ start: Date.parse(c.starts_at), end: Date.parse(c.ends_at) }));
  const totals = (ids: string[]) => {
    if (!ids.length) fail('Elige al menos un servicio');
    const svc = ids.map((id) => st.services.find((s) => s.id === id));
    if (svc.some((s) => !s)) fail('Algún servicio ya no está disponible');
    return { minutes: svc.reduce((a, s) => a + s!.minutes, 0) };
  };
  const strictOk = (start: string, minutes: number, exclude?: string | null) =>
    freeSlots({ from: localDay(start), days: 1, minutes, hours: st.hours, busy: busy(exclude), closures: closures(), rules: rules() }).includes(start);
  const localDay = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: st.salon.timezone }).format(new Date(iso));
  const rules = () => ({ slot: st.salon.slot_minutes, buffer: st.salon.buffer_minutes, minNotice: st.salon.min_notice_minutes, maxDays: st.salon.max_days, tz: st.salon.timezone });
  const myClient = () => st.clients.find((c) => c.user_id === ME) ?? null;
  const mine = (id: string) => { const a = st.appointments.find((x) => x.id === id); if (!a || a.client_id !== myClient()?.id) fail('Cita no encontrada'); return a!; };
  const withClient = (a: Appointment): Appointment => {
    const c = st.clients.find((x) => x.id === a.client_id);
    return { ...a, client: c ? { name: c.name, phone: c.phone, no_shows: c.no_shows, user_id: c.user_id } : null };
  };
  const notify = (a: Appointment, audience: 'client' | 'salon', kind: string, title: string, body: string) => {
    const c = st.clients.find((x) => x.id === a.client_id);
    if (audience === 'client' && !c?.user_id) return;
    st.notices.unshift({ id: st.seq++, audience, appointment_id: a.id, kind, title, body, read_at: null, created_at: new Date().toISOString(), user_id: audience === 'client' ? c!.user_id : null, salon_id: SALON_ID });
  };
  const svcText = (a: Appointment) => a.services.map((s) => s.name).join(', ');
  const setServices = (a: Appointment, ids: string[]) => {
    const svc = ids.map((id) => st.services.find((s) => s.id === id)!);
    a.services = svc.map((s, i) => ({ service_id: s.id, name: s.name, minutes: s.minutes, price_cents: s.price_cents, position: i + 1 }));
    a.minutes = svc.reduce((x, s) => x + s.minutes, 0);
    a.price_cents = svc.reduce((x, s) => x + s.price_cents, 0);
  };
  const setStart = (a: Appointment, start: string) => { a.starts_at = start; a.ends_at = new Date(Date.parse(start) + a.minutes * 60000).toISOString(); };

  return {
    demo: true,
    async currentUser() { return wait(st.user); },
    onAuthChange(cb) { authListeners.add(cb); return () => authListeners.delete(cb); },
    async sendCode(phone) { if (!telefonoE164(phone)) fail('Revisa el número'); st.pendingPhone = phone; save(); await wait(0); },
    async verifyCode(phone, code) {
      await wait(0);
      if (code !== '123456') fail('El código no es correcto (en la demostración es 123456)');
      st.user = { id: ME, name: st.user?.name ?? '', email: null, phone };
      save(); authListeners.forEach((f) => f());
    },
    async signOut() { st.user = null; save(); authListeners.forEach((f) => f()); },
    async saveProfile(p) {
      st.user = { ...st.user!, name: p.name.trim(), email: p.email };
      const c = myClient(); if (c) c.name = p.name.trim();
      save(); authListeners.forEach((f) => f());
    },
    async savePushToken() { /* en la demostración no hay avisos push */ },
    async deleteAccount() {
      const c = myClient();
      if (c) { st.appointments = st.appointments.filter((a) => a.client_id !== c.id); st.clients = st.clients.filter((x) => x !== c); st.notices = st.notices.filter((n) => n.user_id !== ME); }
      st.user = null; save(); authListeners.forEach((f) => f());
    },

    async salon() { return wait(st.salon); },
    async services() { return wait([...st.services].sort((a, b) => a.position - b.position)); },
    async hours() { return wait([...st.hours].sort((a, b) => a.weekday - b.weekday || a.opens.localeCompare(b.opens))); },
    async isAdmin() { return wait(true); },

    async slots(_s, serviceIds, from, days, exclude) {
      const { minutes } = totals(serviceIds);
      return wait(freeSlots({ from, days, minutes, hours: st.hours, busy: busy(exclude), closures: closures(), rules: rules() }));
    },
    async book(_s, serviceIds, start, note) {
      await wait(0);
      if (!st.user?.name) fail('Dinos tu nombre antes de reservar');
      const { minutes } = totals(serviceIds);
      let c = myClient();
      if (!c) { c = { id: 'cli-' + uid(), salon_id: SALON_ID, user_id: ME, name: st.user!.name, phone: st.user!.phone, private_notes: '', no_shows: 0, created_at: new Date().toISOString() }; st.clients.push(c); }
      if (st.appointments.filter((a) => a.client_id === c!.id && Date.parse(a.starts_at) > Date.now() && ['confirmed', 'change_pending'].includes(a.status)).length >= 3)
        fail('Ya tienes 3 citas pendientes. Para más, llama a la peluquería.');
      if (!strictOk(start, minutes)) fail('Ese hueco ya no está libre');
      const a = insertAppt(st, c.id, start, serviceIds, note.trim() || null, 'client');
      notify(a, 'salon', 'booked', 'Reserva nueva', `${c.name} · ${diaHora(start)} · ${svcText(a)}`);
      save();
      return a.id;
    },
    async reschedule(id, serviceIds, start, note) {
      await wait(0);
      const a = mine(id);
      if (!['confirmed', 'change_pending'].includes(a.status)) fail('Esta cita ya no se puede cambiar');
      if (a.status === 'confirmed' && Date.parse(a.starts_at) < Date.now() + st.salon.cancel_hours * 3600000) fail(`Faltan menos de ${st.salon.cancel_hours} h: para cambiarla, llama a la peluquería`);
      const { minutes } = totals(serviceIds);
      if (!strictOk(start, minutes, id)) fail('Ese hueco ya no está libre');
      const antes = a.starts_at;
      setServices(a, serviceIds); setStart(a, start);
      Object.assign(a, { status: 'confirmed', changed_by_salon: false, prev_starts_at: null, note: note.trim() || null });
      notify(a, 'salon', 'rescheduled', 'Cita cambiada por la clienta', `${myClient()!.name} · antes ${diaHora(antes)} · ahora ${diaHora(start)}`);
      save();
    },
    async cancel(id) {
      await wait(0);
      const a = mine(id);
      if (!['confirmed', 'change_pending'].includes(a.status)) fail('Esta cita ya no se puede cancelar');
      if (a.status === 'confirmed' && Date.parse(a.starts_at) < Date.now() + st.salon.cancel_hours * 3600000) fail(`Faltan menos de ${st.salon.cancel_hours} h: para cancelarla, llama a la peluquería`);
      const was = a.status;
      a.status = 'cancelled';
      notify(a, 'salon', 'cancelled', was === 'change_pending' ? 'No acepta el cambio y cancela' : 'Cita cancelada', `${myClient()!.name} · ${diaHora(a.starts_at)}`);
      save();
    },
    async acceptChange(id) {
      await wait(0);
      const a = mine(id);
      if (a.status !== 'change_pending') fail('No hay ningún cambio pendiente');
      a.status = 'confirmed';
      notify(a, 'salon', 'accepted', 'Cambio aceptado', `${myClient()!.name} · ${diaHora(a.starts_at)}`);
      save();
    },
    async myAppointments() {
      const c = myClient();
      return wait(c ? st.appointments.filter((a) => a.client_id === c.id).sort((a, b) => b.starts_at.localeCompare(a.starts_at)) : []);
    },
    async myNotices() { return wait(st.notices.filter((n) => n.audience === 'client' && n.user_id === ME)); },
    async markNoticesRead() { st.notices.forEach((n) => { if (n.audience === 'client' && n.user_id === ME && !n.read_at) n.read_at = new Date().toISOString(); }); save(); },

    async agenda(_s, from, to) {
      return wait(st.appointments.filter((a) => a.starts_at >= from && a.starts_at < to).sort((a, b) => a.starts_at.localeCompare(b.starts_at)).map(withClient));
    },
    async salonChange(id, start, serviceIds) {
      await wait(0);
      const a = st.appointments.find((x) => x.id === id) ?? fail('Cita no encontrada');
      if (!['confirmed', 'change_pending'].includes(a.status)) fail('Esta cita ya no se puede cambiar');
      const ids = serviceIds ?? a.services.map((s) => s.service_id!).filter(Boolean);
      const { minutes } = totals(ids);
      if (overlaps(Date.parse(start), minutes, st.salon.buffer_minutes, busy(id))) fail('Ese hueco está ocupado');
      const antes = a.prev_starts_at ?? a.starts_at;
      if (serviceIds) setServices(a, ids);
      a.prev_starts_at = antes; setStart(a, start); a.changed_by_salon = true;
      const c = st.clients.find((x) => x.id === a.client_id)!;
      a.status = c.user_id ? 'change_pending' : 'confirmed';
      notify(a, 'client', 'changed', `${st.salon.name} ha cambiado tu cita`, `Antes: ${diaHora(antes)}. Ahora: ${diaHora(start)} (${svcText(a)}).`);
      save();
    },
    async salonReject(id, reason) {
      await wait(0);
      const a = st.appointments.find((x) => x.id === id) ?? fail('Cita no encontrada');
      if (!['confirmed', 'change_pending'].includes(a.status)) fail('Esta cita ya no se puede rechazar');
      a.status = 'rejected'; a.reject_reason = reason.trim() || null;
      notify(a, 'client', 'rejected', `${st.salon.name} no puede atenderte`, `Tu cita del ${diaHora(a.starts_at)} no se puede hacer.${reason.trim() ? ` Motivo: ${reason.trim()}.` : ''} Puedes reservar otra hora en la app.`);
      save();
    },
    async salonDelete(id, reason) {
      await wait(0);
      const a = st.appointments.find((x) => x.id === id) ?? fail('Cita no encontrada');
      if (['confirmed', 'change_pending'].includes(a.status) && Date.parse(a.starts_at) > Date.now())
        notify(a, 'client', 'rejected', `${st.salon.name} ha anulado tu cita`, `Tu cita del ${diaHora(a.starts_at)} se ha anulado.${reason.trim() ? ` Motivo: ${reason.trim()}.` : ''} Puedes reservar otra hora en la app.`);
      if (a.status === 'no_show') { const c = st.clients.find((x) => x.id === a.client_id); if (c) c.no_shows = Math.max(0, c.no_shows - 1); }
      st.notices.forEach((n) => { if (n.appointment_id === id) n.appointment_id = null; });
      st.appointments = st.appointments.filter((x) => x.id !== id);
      save();
    },
    async salonAppointment(id) { const a = st.appointments.find((x) => x.id === id); return wait(a ? withClient(a) : null); },
    async salonSetStatus(id, status) {
      await wait(0);
      const a = st.appointments.find((x) => x.id === id) ?? fail('Cita no encontrada');
      const c = st.clients.find((x) => x.id === a.client_id)!;
      if (a.status !== 'no_show' && status === 'no_show') c.no_shows++;
      if (a.status === 'no_show' && status !== 'no_show') c.no_shows = Math.max(0, c.no_shows - 1);
      a.status = status; save();
    },
    async salonCreate(_s, who, serviceIds, start, note) {
      await wait(0);
      const { minutes } = totals(serviceIds);
      let c = who.clientId ? st.clients.find((x) => x.id === who.clientId) : undefined;
      if (!c) {
        if (!who.name?.trim()) fail('Escribe el nombre de la clienta');
        const ph = who.phone ? telefonoE164(who.phone) : null;
        c = (ph && st.clients.find((x) => x.phone === ph)) || undefined;
        if (!c) { c = { id: 'cli-' + uid(), salon_id: SALON_ID, user_id: null, name: who.name!.trim(), phone: ph, private_notes: '', no_shows: 0, created_at: new Date().toISOString() }; st.clients.push(c); }
      }
      if (overlaps(Date.parse(start), minutes, st.salon.buffer_minutes, busy())) fail('Ese hueco está ocupado');
      const a = insertAppt(st, c.id, start, serviceIds, note.trim() || null, 'salon');
      if (c.user_id) notify(a, 'client', 'booked_by_salon', `${st.salon.name} te ha reservado una cita`, `${diaHora(start)} · ${svcText(a)}.`);
      save();
      return a.id;
    },
    async clients() { return wait([...st.clients].sort((a, b) => a.name.localeCompare(b.name, 'es'))); },
    async updateClient(id, patch) { Object.assign(st.clients.find((c) => c.id === id)!, patch); save(); },
    async clientAppointments(clientId) { return wait(st.appointments.filter((a) => a.client_id === clientId).sort((a, b) => b.starts_at.localeCompare(a.starts_at))); },
    async saveService(s) {
      if (s.id) Object.assign(st.services.find((x) => x.id === s.id)!, s);
      else st.services.push({ id: 'svc-' + uid(), name: '', category: '', minutes: 30, price_cents: 0, price_from: false, position: st.services.length + 1, visible: true, ...s } as Service);
      save();
    },
    async deleteService(id) { st.services = st.services.filter((s) => s.id !== id); save(); },
    async saveHours(_s, rows) { st.hours = rows.map((r, i) => ({ ...r, id: i + 1, salon_id: SALON_ID })); save(); },
    async closures() { return wait(st.closures.filter((c) => c.ends_at >= new Date().toISOString())); },
    async addClosure(_s, startsAt, endsAt, reason) { st.closures.push({ id: st.seq++, salon_id: SALON_ID, starts_at: startsAt, ends_at: endsAt, reason: reason || null }); save(); },
    async deleteClosure(id) { st.closures = st.closures.filter((c) => c.id !== id); save(); },
    async saveSalon(_id, patch) { Object.assign(st.salon, patch); save(); },
    async salonNotices() { return wait(st.notices.filter((n) => n.audience === 'salon')); },
    async salonMarkRead() { st.notices.forEach((n) => { if (n.audience === 'salon' && !n.read_at) n.read_at = new Date().toISOString(); }); save(); },
    watch(_s, cb) { listeners.add(cb); return () => listeners.delete(cb); },
  };
}

/** Borra los datos de la demostración (botón «Empezar de cero») */
export function resetDemo() { try { localStorage.removeItem(KEY); } catch { /* nada */ } }
