// Modo demostración: todo funciona en el propio navegador, sin servidor ni SMS.
// Código de acceso: 123456. La misma persona es clienta y peluquera para poder probar las dos partes.
// Datos de ejemplo (servicios, precios, horario, clientas): los pondrá H&G.
import { diaHora as diaHoraCap, hoy, instante, isoDow, sumaDias, telefonoE164 } from './format';
import { freeSlots, overlaps, type Busy } from './slots';
import { cotizar, normalizaCodigo } from './precios';
import type { Api, Appointment, CartProduct, Favorite, Client, Closure, Hours, Notice, Product, Profile, Promotion, Quote, Salon, Service, Status } from './types';

type DemoAppt = Appointment & { coupon_id?: string | null };
type Store = {
  v: 3;
  user: Profile | null;
  pendingPhone: string | null;
  salon: Salon;
  services: Service[];
  products: Product[];
  promotions: Promotion[];
  favorites?: Favorite[];
  hours: Hours[];
  closures: Closure[];
  clients: Client[];
  appointments: DemoAppt[];
  notices: (Notice & { user_id: string | null; salon_id: string })[];
  seq: number;
};

const KEY = 'beauty-date-demo-v3';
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
    banner_eyebrow: null, banner_title: null, banner_text: null, // el destacado es ahora una promoción («highlight»)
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
  const Pr = (name: string, brand: string, category: string, euros: number, position: number, description: string, in_stock = true): Product =>
    ({ id: 'prod-' + position, salon_id: SALON_ID, name, brand, category, description, price_cents: Math.round(euros * 100), in_stock, visible: true, position, image_url: null });
  const products = [
    Pr('Champú hidratante', 'H&G', 'Cuidado', 14, 1, 'Para pelo seco o teñido. 300 ml.'),
    Pr('Mascarilla reparadora', 'H&G', 'Cuidado', 20, 2, 'Una vez por semana, 5 minutos. 200 ml.'),
    Pr('Aceite de argán', 'H&G', 'Cuidado', 25, 3, 'Unas gotas en medios y puntas. 100 ml.'),
    Pr('Protector térmico', 'H&G', 'Peinado', 16.5, 4, 'Antes del secador o la plancha. 150 ml.'),
    Pr('Laca fijación fuerte', 'H&G', 'Peinado', 9, 5, 'Para recogidos de fiesta. 400 ml.', false),
  ];
  const at = (sec: number) => new Date(Date.UTC(2026, 11, 14, 9, 0, sec)).toISOString();
  const Pm = (o: Partial<Promotion> & Pick<Promotion, 'id' | 'kind' | 'name'>, sec: number): Promotion => ({
    salon_id: SALON_ID, description: null, code: null, percent: null, amount_cents: null, pack_price_cents: null, starts_on: null, ends_on: null,
    max_uses: null, once_per_client: true, active: true, created_at: at(sec), items: [], ...o,
  });
  const fin = sumaDias(hoy(), 30);
  const promotions = [
    Pm({ id: 'promo-fiesta', kind: 'highlight', name: 'Peinados de fiesta', eyebrow: 'Navidad en H&G', description: 'Recogidos y ondas para las cenas de diciembre.',
      items: [{ service_id: 'svc-7', product_id: null }, { service_id: 'svc-8', product_id: null }] }, 0),
    Pm({ id: 'promo-mechas', kind: 'discount', name: 'Mechas de invierno', description: 'Luz para el pelo en los meses oscuros.', percent: 20, ends_on: fin, items: [{ service_id: 'svc-5', product_id: null }] }, 1),
    Pm({ id: 'promo-pack', kind: 'pack', name: 'Corte + hidratación', description: 'El cuidado completo en una sola cita.', pack_price_cents: 2500, items: [{ service_id: 'svc-1', product_id: null }, { service_id: 'svc-9', product_id: null }] }, 2),
    Pm({ id: 'promo-argan', kind: 'discount', name: 'Aceite de argán', amount_cents: 500, items: [{ service_id: null, product_id: 'prod-3' }] }, 3),
    Pm({ id: 'promo-bienvenida', kind: 'coupon', name: 'Bienvenida', description: 'Para la primera cita.', code: 'BIENVENIDA', percent: 10, max_uses: 100 }, 4),
  ];
  const st: Store = { v: 3, user: null, pendingPhone: null, salon, services, products, promotions, hours, closures: [], clients, appointments: [], notices: [], seq: 1 };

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
      insertAppt(st, cid, start, svc, note || null, 'client', cid === 'cli-elena' && k === 0 ? [{ id: 'prod-2', qty: 1 }] : []);
    }
    k++;
  }
  st.appointments.forEach((a) => { if (Date.parse(a.starts_at) + a.minutes * 60000 < Date.now()) a.status = 'done'; });
  return st;
}

const localDay = (st: Store, iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: st.salon.timezone }).format(new Date(iso));
const ACTIVE_USE: Status[] = ['confirmed', 'change_pending', 'done', 'no_show'];

/** Mismas comprobaciones que _price en la base de datos */
function quoteFor(st: Store, serviceIds: string[], cart: CartProduct[], start: string, code: string | null, clientId: string | null, exclude: string | null, admin: boolean): Quote {
  if (cart.length > 10) throw new Error('Como máximo 10 productos distintos por cita');
  if (new Set(cart.map((c) => c.id)).size !== cart.length) throw new Error('Producto repetido');
  const products = cart.map((c) => {
    const p = st.products.find((x) => x.id === c.id && ((x.visible && x.in_stock) || admin));
    if (!p) throw new Error('Algún producto ya no está disponible');
    if (!(c.qty >= 1 && c.qty <= 10)) throw new Error('De cada producto, entre 1 y 10 unidades');
    return { id: p.id, qty: c.qty, price_cents: p.price_cents };
  });
  const services = serviceIds.map((id) => st.services.find((s) => s.id === id)!).filter(Boolean);
  const uses = (pid: string, client?: string) => st.appointments.filter((a) => a.coupon_id === pid && ACTIVE_USE.includes(a.status) && a.id !== exclude && (!client || a.client_id === client)).length;
  return cotizar({
    services, products, promos: st.promotions, day: localDay(st, start), code,
    couponCheck: (p) => (p.max_uses != null && uses(p.id) >= p.max_uses ? 'Ese cupón ya se ha agotado'
      : p.once_per_client && clientId && uses(p.id, clientId) > 0 ? 'Ya has usado ese cupón' : null),
  });
}

/** Guarda en la cita los servicios, los productos y el precio */
function applyQuote(st: Store, a: DemoAppt, serviceIds: string[], cart: CartProduct[], q: Quote) {
  const svc = serviceIds.map((id) => st.services.find((s) => s.id === id)!).filter(Boolean);
  a.services = svc.map((s, i) => ({ service_id: s.id, name: s.name, minutes: s.minutes, price_cents: s.price_cents, position: i + 1 }));
  a.minutes = svc.reduce((x, s) => x + s.minutes, 0);
  a.products = cart.map((c, i) => { const p = st.products.find((x) => x.id === c.id)!; return { product_id: p.id, name: p.name, price_cents: p.price_cents, qty: c.qty, position: i + 1 }; });
  a.discounts = q.lines.map((l, i) => ({ promotion_id: l.promotion_id, kind: l.kind, label: l.label, cents: l.cents, position: i + 1 }));
  a.subtotal_cents = q.subtotal_cents; a.discount_cents = q.discount_cents; a.price_cents = q.total_cents;
  a.coupon_id = q.coupon_id; a.coupon_code = q.coupon_code;
}

function insertAppt(st: Store, clientId: string, start: string, serviceIds: string[], note: string | null, by: 'client' | 'salon', cart: CartProduct[] = [], q?: Quote): DemoAppt {
  const a: DemoAppt = {
    id: 'apt-' + uid(), salon_id: SALON_ID, client_id: clientId, starts_at: start, ends_at: start, minutes: 0,
    price_cents: 0, subtotal_cents: 0, discount_cents: 0, coupon_code: null, status: 'confirmed', changed_by_salon: false, prev_starts_at: null,
    note, reject_reason: null, created_by: by, created_at: new Date().toISOString(), services: [], products: [], discounts: [],
  };
  applyQuote(st, a, serviceIds, cart, q ?? quoteFor(st, serviceIds, cart, start, null, clientId, null, true));
  a.ends_at = new Date(Date.parse(start) + a.minutes * 60000).toISOString();
  st.appointments.push(a);
  return a;
}

export function createDemoApi(): Api {
  let st: Store;
  try { st = JSON.parse(localStorage.getItem(KEY) || 'null') as Store; } catch { st = null as unknown as Store; }
  if (!st || st.v !== 3) st = seed();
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
    freeSlots({ from: localDay(st, start), days: 1, minutes, hours: st.hours, busy: busy(exclude), closures: closures(), rules: rules() }).includes(start);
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
  const svcText = (a: Appointment) => [a.services.map((s) => s.name).join(', '), a.products.map((p) => p.name + (p.qty > 1 ? ' ×' + p.qty : '')).join(', ')].filter(Boolean).join(' + ');
  const cartOf = (a: Appointment): CartProduct[] => a.products.filter((p) => p.product_id).map((p) => ({ id: p.product_id!, qty: p.qty }));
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
    async products() { return wait([...st.products].sort((a, b) => a.position - b.position)); },
    async favorites() { return wait([...(st.favorites ?? [])]); },
    async setFavorite(_s, kind, id, on) {
      const same = (f: Favorite) => (kind === 's' ? f.service_id === id : f.product_id === id);
      const rest = (st.favorites ?? []).filter((f) => !same(f));
      st.favorites = on ? [{ service_id: kind === 's' ? id : null, product_id: kind === 'p' ? id : null }, ...rest] : rest;
      save();
    },
    async promotions() { return wait([...st.promotions].sort((a, b) => a.created_at.localeCompare(b.created_at))); },
    async quote(_s, serviceIds, products, start, code, exclude) {
      await wait(0);
      totals(serviceIds);
      return quoteFor(st, serviceIds, products, start, code, myClient()?.id ?? null, exclude ?? null, false);
    },
    async book(_s, serviceIds, start, note, products = [], code = null) {
      await wait(0);
      if (!st.user?.name) fail('Dinos tu nombre antes de reservar');
      const { minutes } = totals(serviceIds);
      let c = myClient();
      if (!c) { c = { id: 'cli-' + uid(), salon_id: SALON_ID, user_id: ME, name: st.user!.name, phone: st.user!.phone, private_notes: '', no_shows: 0, created_at: new Date().toISOString() }; st.clients.push(c); }
      if (st.appointments.filter((a) => a.client_id === c!.id && Date.parse(a.starts_at) > Date.now() && ['confirmed', 'change_pending'].includes(a.status)).length >= 3)
        fail('Ya tienes 3 citas pendientes. Para más, llama a la peluquería.');
      if (!strictOk(start, minutes)) fail('Ese hueco ya no está libre');
      const q = quoteFor(st, serviceIds, products, start, code, c.id, null, false);
      if (q.coupon_error) fail(q.coupon_error);
      const a = insertAppt(st, c.id, start, serviceIds, note.trim() || null, 'client', products, q);
      notify(a, 'salon', 'booked', 'Reserva nueva', `${c.name} · ${diaHora(start)} · ${svcText(a)}`);
      save();
      return a.id;
    },
    async reschedule(id, serviceIds, start, note, products, code) {
      await wait(0);
      const a = mine(id);
      if (!['confirmed', 'change_pending'].includes(a.status)) fail('Esta cita ya no se puede cambiar');
      if (a.status === 'confirmed' && Date.parse(a.starts_at) < Date.now() + st.salon.cancel_hours * 3600000) fail(`Faltan menos de ${st.salon.cancel_hours} h: para cambiarla, llama a la peluquería`);
      const { minutes } = totals(serviceIds);
      if (!strictOk(start, minutes, id)) fail('Ese hueco ya no está libre');
      const cart = products ?? cartOf(a);
      let q = quoteFor(st, serviceIds, cart, start, code ?? a.coupon_code, a.client_id, a.id, false);
      if (q.coupon_error) {
        if (normalizaCodigo(code)) fail(q.coupon_error);
        q = quoteFor(st, serviceIds, cart, start, null, a.client_id, a.id, false);
      }
      const antes = a.starts_at;
      applyQuote(st, a, serviceIds, cart, q); setStart(a, start);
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
    async salonChange(id, start, serviceIds, products) {
      await wait(0);
      const a = st.appointments.find((x) => x.id === id) ?? fail('Cita no encontrada');
      if (!['confirmed', 'change_pending'].includes(a.status)) fail('Esta cita ya no se puede cambiar');
      const ids = serviceIds ?? a.services.map((s) => s.service_id!).filter(Boolean);
      const { minutes } = totals(ids);
      if (overlaps(Date.parse(start), minutes, st.salon.buffer_minutes, busy(id))) fail('Ese hueco está ocupado');
      const antes = a.prev_starts_at ?? a.starts_at;
      const cart = products ?? cartOf(a);
      let q = quoteFor(st, ids, cart, start, a.coupon_code, a.client_id, a.id, true);
      if (q.coupon_error) q = quoteFor(st, ids, cart, start, null, a.client_id, a.id, true);
      applyQuote(st, a, ids, cart, q);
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
    async salonCreate(_s, who, serviceIds, start, note, products = []) {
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
      const a = insertAppt(st, c.id, start, serviceIds, note.trim() || null, 'salon', products, quoteFor(st, serviceIds, products, start, null, c.id, null, true));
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
    async deleteService(id) {
      st.services = st.services.filter((s) => s.id !== id);
      st.promotions.forEach((p) => (p.items = p.items.filter((it) => it.service_id !== id)));
      save();
    },
    async saveProduct(p) {
      if (p.id) Object.assign(st.products.find((x) => x.id === p.id)!, p);
      else st.products.push({ id: 'prod-' + uid(), name: '', brand: null, category: '', description: null, price_cents: 0, in_stock: true, visible: true, position: st.products.length + 1, image_url: null, ...p } as Product);
      save();
    },
    async uploadProductImage(_s, image) {
      // En la demostración la foto se guarda en el propio navegador
      return new Promise<string>((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = () => ko(new Error('No se ha podido leer la foto')); r.readAsDataURL(image); });
    },
    async deleteProduct(id) {
      st.products = st.products.filter((x) => x.id !== id);
      st.promotions.forEach((p) => (p.items = p.items.filter((it) => it.product_id !== id)));
      st.appointments.forEach((a) => a.products.forEach((x) => { if (x.product_id === id) x.product_id = null; }));
      save();
    },
    async savePromotion(p) {
      await wait(0);
      if (!p.name?.trim()) fail('Escribe el nombre de la promoción');
      const items = p.items ?? [];
      if (p.kind === 'pack') {
        if (items.length < 2) fail('Un pack lleva al menos 2 servicios o productos');
        if (p.pack_price_cents == null) fail('Escribe el precio del pack');
      } else if (p.kind !== 'highlight' && (p.percent == null) === (p.amount_cents == null)) fail('Elige un descuento en % o en euros');
      let code: string | null = null;
      if (p.kind === 'coupon') {
        code = normalizaCodigo(p.code);
        if (!/^[A-Z0-9-]{3,20}$/.test(code)) fail('El código lleva de 3 a 20 letras (sin acentos ni ñ), números o guiones');
        if (st.promotions.some((x) => x.kind === 'coupon' && x.code === code && x.id !== p.id)) fail(`Ya hay un cupón con el código ${code}`);
      }
      if (p.starts_on && p.ends_on && p.starts_on > p.ends_on) fail('La fecha de fin es anterior a la de inicio');
      const row: Promotion = {
        id: p.id ?? 'promo-' + uid(), salon_id: SALON_ID, kind: p.kind, name: p.name!.trim(), description: p.description?.trim() || null, code,
        percent: p.kind === 'discount' || p.kind === 'coupon' ? p.percent ?? null : null, amount_cents: p.kind === 'discount' || p.kind === 'coupon' ? p.amount_cents ?? null : null,
        eyebrow: p.kind === 'coupon' ? null : p.eyebrow?.trim() || null, image_url: p.kind === 'coupon' ? null : p.image_url || null,
        pack_price_cents: p.kind === 'pack' ? p.pack_price_cents! : null, starts_on: p.starts_on || null, ends_on: p.ends_on || null,
        max_uses: p.kind === 'coupon' ? p.max_uses ?? null : null, once_per_client: p.kind === 'coupon' ? p.once_per_client ?? true : true,
        active: p.active ?? true, created_at: st.promotions.find((x) => x.id === p.id)?.created_at ?? new Date().toISOString(), items: items.map((it) => ({ service_id: it.service_id ?? null, product_id: it.product_id ?? null })),
      };
      st.promotions = [...st.promotions.filter((x) => x.id !== row.id), row];
      save();
    },
    async deletePromotion(id) {
      st.promotions = st.promotions.filter((x) => x.id !== id);
      st.appointments.forEach((a) => { if (a.coupon_id === id) a.coupon_id = null; a.discounts.forEach((d) => { if (d.promotion_id === id) d.promotion_id = null; }); });
      save();
    },
    async couponUses() {
      const out: Record<string, number> = {};
      st.appointments.forEach((a) => { if (a.coupon_id && ACTIVE_USE.includes(a.status)) out[a.coupon_id] = (out[a.coupon_id] ?? 0) + 1; });
      return wait(out);
    },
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
