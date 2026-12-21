// Modo demostración: todo funciona en el propio navegador, sin servidor ni SMS.
// Código de acceso: 123456. La misma persona es clienta, peluquera de H&G y administradora de Glam Date,
// para poder probar todas las partes. Hay otra peluquería aprobada (Salón Marta) y una pendiente (Barbería Ramón).
import { diaHora as diaHoraCap, hoy, instante, isoDow, sumaDias, telefonoE164 } from './format';
import { freeSlots, overlaps, type Busy } from './slots';
import { cotizar, normalizaCodigo, senal } from './precios';
import { plantillaDe } from './plantillas';
import { iluServicio } from './ilustraciones';
import { PLAN_ANUAL, PLAN_MENSUAL } from './planes';
import type { Api, Appointment, Billing, Payments, CartProduct, Favorite, Client, Closure, Hours, MySalon, Notice, PlatformSalon, Product, Profile, Promotion, Quote, Salon, SalonStatus, Service, Status } from './types';

type DemoAppt = Appointment & { coupon_id?: string | null };
type DemoSalon = Salon & { created_at: string; created_by: string | null; owner_name: string | null; owner_phone: string | null };
type Store = {
  v: 4;
  user: Profile | null;
  pendingPhone: string | null;
  salons: DemoSalon[];
  admins: { salon_id: string; user_id: string }[];
  /** Peluquerías que la clienta ha añadido a su lista */
  mine: string[];
  services: Service[];
  products: Product[];
  promotions: Promotion[];
  favorites: (Favorite & { salon_id: string })[];
  hours: Hours[];
  closures: Closure[];
  clients: Client[];
  appointments: DemoAppt[];
  notices: (Notice & { user_id: string | null; salon_id: string })[];
  seq: number;
  /** Suscripción (pagada hasta) por peluquería; el periodo gratis son 3 meses desde el alta */
  paid?: Record<string, { until: string; renews: boolean; product?: string }>;
  /** Cobro con tarjeta (Stripe) por centro: en la demostración queda conectado al momento */
  stripe?: Record<string, boolean>;
};

const KEY = 'beauty-date-demo-v4';
// En mitad de frase, en minúscula (igual que los avisos del servidor)
const diaHora = (iso: string) => diaHoraCap(iso).replace(/^./, (c) => c.toLowerCase());
const SALON_ID = 'salon-hg';
const ME = 'demo-user';
const ACTIVE: Status[] = ['confirmed', 'change_pending', 'done', 'no_show'];
const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
const plain = (t: string | null | undefined) => (t ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const DEFAULT_HOURS: [number, string, string][] = [[2, '09:30', '14:00'], [2, '16:00', '20:00'], [3, '09:30', '14:00'], [3, '16:00', '20:00'],
  [4, '09:30', '14:00'], [4, '16:00', '20:00'], [5, '09:30', '14:00'], [5, '16:00', '20:00'], [6, '09:00', '14:00']];

function newSalon(o: Partial<DemoSalon> & Pick<DemoSalon, 'id' | 'slug' | 'name'>): DemoSalon {
  return {
    phone: null, address: null, timezone: 'Europe/Madrid', kind: 'Peluquería', town: null, status: 'active',
    slot_minutes: 15, buffer_minutes: 10, min_notice_minutes: 120, max_days: 60, cancel_hours: 24, reminder_hours: 24, sms_reminders: true,
    banner_eyebrow: null, banner_title: null, banner_text: null, deposit_pct: 0,
    created_at: new Date().toISOString(), created_by: null, owner_name: null, owner_phone: null, ...o,
  };
}

function seed(): Store {
  const hg = newSalon({ id: SALON_ID, slug: 'hg', name: 'H&G', phone: null, address: null, owner_name: 'Juanra', owner_phone: '+34624737735' });
  const marta = newSalon({ id: 'salon-marta', slug: 'salon-marta', name: 'Salón Marta', town: 'Alcoy', address: 'C/ Mayor 3, Alcoy', phone: '965 000 000', owner_name: 'Marta', owner_phone: '+34600000005' });
  const ramon = newSalon({ id: 'salon-ramon', slug: 'barberia-ramon', name: 'Barbería Ramón', kind: 'Barbería', town: 'Muro de Alcoy', phone: '965 000 001', status: 'pending', owner_name: 'Ramón', owner_phone: '+34600000006' });
  const S = (sid: string, name: string, category: string, minutes: number, euros: number, position: number, id = 'svc-' + position): Service =>
    ({ id, salon_id: sid, name, category, minutes, price_cents: euros * 100, price_from: false, position, visible: true, image_url: iluServicio(name, category) });
  const services = [
    S(SALON_ID, 'Corte mujer', 'Corte', 30, 18, 1), S(SALON_ID, 'Corte caballero', 'Corte', 20, 12, 2), S(SALON_ID, 'Arreglo de flequillo', 'Corte', 10, 5, 3),
    S(SALON_ID, 'Tinte de raíz', 'Color', 60, 32, 4), S(SALON_ID, 'Mechas', 'Color', 90, 55, 5), S(SALON_ID, 'Matiz', 'Color', 20, 15, 6),
    S(SALON_ID, 'Lavar y peinar', 'Peinado', 30, 15, 7), S(SALON_ID, 'Recogido de fiesta', 'Peinado', 45, 30, 8),
    S(SALON_ID, 'Hidratación', 'Tratamiento', 20, 12, 9), S(SALON_ID, 'Alisado de keratina', 'Tratamiento', 120, 90, 10),
    S('salon-marta', 'Corte y peinado', 'Corte', 45, 22, 1, 'svc-m1'), S('salon-marta', 'Color completo', 'Color', 75, 40, 2, 'svc-m2'),
    S('salon-marta', 'Manicura', 'Tratamiento', 30, 15, 3, 'svc-m3'),
    S('salon-ramon', 'Corte de barbería', 'Corte', 30, 14, 1, 'svc-r1'), S('salon-ramon', 'Arreglo de barba', 'Corte', 20, 8, 2, 'svc-r2'),
  ];
  const hours: Hours[] = [];
  for (const sid of [SALON_ID, 'salon-marta', 'salon-ramon']) for (const [d, o, c] of DEFAULT_HOURS) hours.push({ salon_id: sid, weekday: d, opens: o, closes: c });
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
    Pm({ id: 'promo-marta', salon_id: 'salon-marta', kind: 'highlight', name: 'Uñas de fiesta', eyebrow: 'Nuevo en Salón Marta', description: 'Manicura con brillo para Nochevieja.',
      items: [{ service_id: 'svc-m3', product_id: null }] }, 5),
  ];
  const st: Store = {
    v: 4, user: null, pendingPhone: null, salons: [hg, marta, ramon],
    admins: [{ salon_id: SALON_ID, user_id: ME }, { salon_id: 'salon-marta', user_id: 'marta' }, { salon_id: 'salon-ramon', user_id: 'ramon' }],
    mine: [], services, products, promotions, favorites: [], hours, closures: [], clients, appointments: [], seq: 1,
    notices: [{ id: 0, audience: 'client', appointment_id: null, kind: 'salon_new', title: 'Centro nuevo por aprobar', body: 'Barbería Ramón · Muro de Alcoy · alta de Ramón (+34600000006)',
      read_at: null, created_at: new Date().toISOString(), user_id: ME, salon_id: 'salon-ramon' }],
  };

  // Citas de ejemplo de H&G en los próximos días de apertura (y hoy, si abre)
  const plan: [string, string, string[], string?][][] = [
    [['cli-carmen', '09:30', ['svc-4', 'svc-6'], ''], ['cli-andrés', '11:15', ['svc-2']], ['cli-elena', '16:00', ['svc-5', 'svc-9'], 'Tengo el pelo muy largo.'], ['cli-pilar', '18:30', ['svc-8'], 'Boda el sábado.']],
    [['cli-rosa', '10:00', ['svc-1', 'svc-7']], ['cli-andrés', '17:00', ['svc-2']]],
    [['cli-elena', '12:00', ['svc-7']], ['cli-carmen', '16:30', ['svc-10']]],
  ];
  let day = hoy(), k = 0;
  for (let i = 0; i < 14 && k < plan.length; i++, day = sumaDias(day, 1)) {
    if (!hours.some((h) => h.salon_id === SALON_ID && h.weekday === isoDow(day))) continue;
    for (const [cid, t, svc, note] of plan[k]) {
      const start = instante(day, t);
      insertAppt(st, SALON_ID, cid, start, svc, note || null, 'client', cid === 'cli-elena' && k === 0 ? [{ id: 'prod-2', qty: 1 }] : []);
    }
    k++;
  }
  st.appointments.forEach((a) => { if (Date.parse(a.starts_at) + a.minutes * 60000 < Date.now()) a.status = 'done'; });
  return st;
}

const salonOf = (st: Store, id: string) => st.salons.find((s) => s.id === id) ?? (() => { throw new Error('Centro no encontrado'); })();
const localDay = (st: Store, sid: string, iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: salonOf(st, sid).timezone }).format(new Date(iso));
const ACTIVE_USE: Status[] = ['confirmed', 'change_pending', 'done', 'no_show'];

/** Mismas comprobaciones que _price en la base de datos */
function quoteFor(st: Store, sid: string, serviceIds: string[], cart: CartProduct[], start: string, code: string | null, clientId: string | null, exclude: string | null, admin: boolean): Quote {
  if (cart.length > 10) throw new Error('Como máximo 10 productos distintos por cita');
  if (new Set(cart.map((c) => c.id)).size !== cart.length) throw new Error('Producto repetido');
  const products = cart.map((c) => {
    const p = st.products.find((x) => x.id === c.id && x.salon_id === sid && ((x.visible && x.in_stock) || admin));
    if (!p) throw new Error('Algún producto ya no está disponible');
    if (!(c.qty >= 1 && c.qty <= 10)) throw new Error('De cada producto, entre 1 y 10 unidades');
    return { id: p.id, qty: c.qty, price_cents: p.price_cents };
  });
  const services = serviceIds.map((id) => st.services.find((s) => s.id === id && s.salon_id === sid)!).filter(Boolean);
  const uses = (pid: string, client?: string) => st.appointments.filter((a) => a.coupon_id === pid && ACTIVE_USE.includes(a.status) && a.id !== exclude && (!client || a.client_id === client)).length;
  return cotizar({
    services, products, promos: st.promotions.filter((p) => p.salon_id === sid), day: localDay(st, sid, start), code,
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

function insertAppt(st: Store, sid: string, clientId: string, start: string, serviceIds: string[], note: string | null, by: 'client' | 'salon', cart: CartProduct[] = [], q?: Quote): DemoAppt {
  const a: DemoAppt = {
    id: 'apt-' + uid(), salon_id: sid, client_id: clientId, starts_at: start, ends_at: start, minutes: 0,
    price_cents: 0, subtotal_cents: 0, discount_cents: 0, coupon_code: null, status: 'confirmed', changed_by_salon: false, prev_starts_at: null,
    note, reject_reason: null, created_by: by, created_at: new Date().toISOString(), services: [], products: [], discounts: [],
  };
  applyQuote(st, a, serviceIds, cart, q ?? quoteFor(st, sid, serviceIds, cart, start, null, clientId, null, true));
  a.ends_at = new Date(Date.parse(start) + a.minutes * 60000).toISOString();
  st.appointments.push(a);
  return a;
}

export function createDemoApi(): Api {
  let st: Store;
  try { st = JSON.parse(localStorage.getItem(KEY) || 'null') as Store; } catch { st = null as unknown as Store; }
  if (!st || st.v !== 4) st = seed();
  // Datos guardados antes de la 1.2: los servicios reciben su ilustración (como la migración 23)
  for (const s of st.services) if (s.image_url === undefined) s.image_url = iluServicio(s.name, s.category);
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
  const sal = (sid: string) => salonOf(st, sid);
  const isAdminOf = (sid: string) => st.admins.some((a) => a.salon_id === sid && a.user_id === ME);
  const visibleSalon = (s: DemoSalon) => s.status === 'active' || isAdminOf(s.id);

  // % de señal que pide de verdad el centro (solo si puede cobrar)
  const depositPct = (sid: string) => (st.stripe?.[sid] ? sal(sid).deposit_pct ?? 0 : 0);
  const payInfo = (sid: string): Payments => ({ connected: !!st.stripe?.[sid], charges_enabled: !!st.stripe?.[sid], details_submitted: !!st.stripe?.[sid], deposit_pct: sal(sid).deposit_pct ?? 0 });
  const busy = (sid: string, exclude?: string | null): Busy[] => st.appointments
    .filter((a) => a.salon_id === sid && (ACTIVE.includes(a.status) || (a.status === 'pending_payment' && Date.parse(a.hold_until ?? '') > Date.now())) && a.id !== exclude)
    .map((a) => ({ start: Date.parse(a.starts_at), end: Date.parse(a.starts_at) + (a.minutes + sal(sid).buffer_minutes) * 60000 }));
  const closures = (sid: string): Busy[] => st.closures.filter((c) => c.salon_id === sid).map((c) => ({ start: Date.parse(c.starts_at), end: Date.parse(c.ends_at) }));
  const hoursOf = (sid: string) => st.hours.filter((h) => h.salon_id === sid);
  const totals = (sid: string, ids: string[]) => {
    if (!ids.length) fail('Elige al menos un servicio');
    const svc = ids.map((id) => st.services.find((s) => s.id === id && s.salon_id === sid));
    if (svc.some((s) => !s)) fail('Algún servicio ya no está disponible');
    return { minutes: svc.reduce((a, s) => a + s!.minutes, 0) };
  };
  const rules = (sid: string) => { const s = sal(sid); return { slot: s.slot_minutes, buffer: s.buffer_minutes, minNotice: s.min_notice_minutes, maxDays: s.max_days, tz: s.timezone }; };
  const strictOk = (sid: string, start: string, minutes: number, exclude?: string | null) =>
    freeSlots({ from: localDay(st, sid, start), days: 1, minutes, hours: hoursOf(sid), busy: busy(sid, exclude), closures: closures(sid), rules: rules(sid) }).includes(start);
  const myClient = (sid: string) => st.clients.find((c) => c.user_id === ME && c.salon_id === sid) ?? null;
  const mine = (id: string) => { const a = st.appointments.find((x) => x.id === id); if (!a || a.client_id !== myClient(a.salon_id)?.id) fail('Cita no encontrada'); return a!; };
  const withClient = (a: Appointment): Appointment => {
    const c = st.clients.find((x) => x.id === a.client_id);
    return { ...a, client: c ? { name: c.name, phone: c.phone, no_shows: c.no_shows, user_id: c.user_id } : null };
  };
  const notify = (a: Appointment, audience: 'client' | 'salon', kind: string, title: string, body: string) => {
    const c = st.clients.find((x) => x.id === a.client_id);
    if (audience === 'client' && !c?.user_id) return;
    st.notices.unshift({ id: st.seq++, audience, appointment_id: a.id, kind, title, body, read_at: null, created_at: new Date().toISOString(), user_id: audience === 'client' ? c!.user_id : null, salon_id: a.salon_id });
  };
  const notifySalon = (sid: string, kind: string, title: string, body: string) =>
    st.notices.unshift({ id: st.seq++, audience: 'salon', appointment_id: null, kind, title, body, read_at: null, created_at: new Date().toISOString(), user_id: null, salon_id: sid });
  const svcText = (a: Appointment) => [a.services.map((s) => s.name).join(', '), a.products.map((p) => p.name + (p.qty > 1 ? ' ×' + p.qty : '')).join(', ')].filter(Boolean).join(' + ');
  const cartOf = (a: Appointment): CartProduct[] => a.products.filter((p) => p.product_id).map((p) => ({ id: p.product_id!, qty: p.qty }));
  const setStart = (a: Appointment, start: string) => { a.starts_at = start; a.ends_at = new Date(Date.parse(start) + a.minutes * 60000).toISOString(); };
  const appt = (id: string) => st.appointments.find((x) => x.id === id) ?? fail('Cita no encontrada');
  const toMy = (s: DemoSalon): MySalon => ({ id: s.id, slug: s.slug, name: s.name, kind: s.kind, town: s.town, address: s.address, phone: s.phone, status: s.status, is_admin: isAdminOf(s.id) });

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
      st.clients.forEach((c) => { if (c.user_id === ME) c.name = p.name.trim(); });
      save(); authListeners.forEach((f) => f());
    },
    async savePushToken() { /* en la demostración no hay avisos push */ },
    async deleteAccount() {
      const ids = new Set(st.clients.filter((c) => c.user_id === ME).map((c) => c.id));
      st.appointments = st.appointments.filter((a) => !ids.has(a.client_id));
      st.clients = st.clients.filter((c) => !ids.has(c.id));
      st.notices = st.notices.filter((n) => n.user_id !== ME);
      st.mine = []; st.favorites = [];
      st.user = null; save(); authListeners.forEach((f) => f());
    },

    // ───── peluquerías ─────
    async salon(slug) {
      const s = st.salons.find((x) => x.slug === slug);
      if (!s || !visibleSalon(s)) fail('Centro no encontrado');
      return wait(s as Salon);
    },
    async mySalons() {
      if (!st.user) return wait([]);
      const ids = new Set([...st.mine, ...st.clients.filter((c) => c.user_id === ME).map((c) => c.salon_id), ...st.admins.filter((a) => a.user_id === ME).map((a) => a.salon_id)]);
      return wait(st.salons.filter((s) => ids.has(s.id) && visibleSalon(s)).map(toMy).sort((a, b) => a.name.localeCompare(b.name, 'es')));
    },
    async searchSalons(q) {
      const t = plain(q.trim());
      if (t.length < 2) return wait([]);
      return wait(st.salons.filter((s) => s.status === 'active' && (plain(s.name).includes(t) || plain(s.town).includes(t) || plain(s.address).includes(t) || s.slug === t))
        .map(({ id, slug, name, kind, town, address }) => ({ id, slug, name, kind, town, address })));
    },
    async addSalon(sid) {
      if (sal(sid).status !== 'active') fail('Este centro aún no está disponible');
      if (!st.mine.includes(sid)) st.mine.push(sid);
      save();
    },
    async removeSalon(sid) { st.mine = st.mine.filter((x) => x !== sid); save(); },
    async createSalon(n) {
      await wait(0);
      if (!st.user?.name) fail('Dinos tu nombre antes de dar de alta tu centro');
      if (n.name.trim().length < 2) fail('Escribe el nombre del centro');
      if (n.town.trim().length < 2) fail('Escribe el pueblo o la ciudad');
      if (n.phone.trim().length < 9) fail('Escribe el teléfono del centro');
      if (st.salons.filter((s) => s.created_by === ME).length >= 3) fail('Ya has dado de alta 3 centros. Para más, escribe a Glam Date.');
      const base = plain(n.name.trim()).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30).replace(/-+$/, '') || 'peluqueria';
      let slug = base.length < 2 ? 'peluqueria' : base, i = 1;
      while (st.salons.some((s) => s.slug === slug)) slug = `${base}-${++i}`;
      const id = 'salon-' + uid();
      st.salons.push(newSalon({ id, slug, name: n.name.trim(), kind: n.kind || 'Peluquería', town: n.town.trim(), address: n.address.trim() || null, phone: n.phone.trim(),
        status: 'pending', created_by: ME, owner_name: st.user!.name, owner_phone: st.user!.phone }));
      st.admins.push({ salon_id: id, user_id: ME });
      for (const [d, o, c] of DEFAULT_HOURS) st.hours.push({ id: st.seq++, salon_id: id, weekday: d, opens: o, closes: c });
      // Servicios de partida según el tipo (como _plantilla_servicios en la base de datos)
      plantillaDe(n.kind || 'Peluquería').forEach((t, i) => st.services.push({ id: 'svc-' + uid(), salon_id: id, name: t.name, category: t.category, minutes: t.minutes,
        price_cents: t.euros * 100, price_from: !!t.from, position: i + 1, visible: true, image_url: iluServicio(t.name, t.category) }));
      // En la demostración, la misma persona es la administradora de Glam Date
      st.notices.unshift({ id: st.seq++, audience: 'client', appointment_id: null, kind: 'salon_new', title: 'Centro nuevo por aprobar',
        body: `${n.name.trim()} · ${n.town.trim()} · alta de ${st.user!.name} (${st.user!.phone ?? 'sin móvil'})`, read_at: null, created_at: new Date().toISOString(), user_id: ME, salon_id: id });
      save();
      return slug;
    },
    async isPlatformAdmin() { return wait(!!st.user); },
    async platformSalons() {
      if (!st.user) fail('Sin permiso');
      const rank = (s: DemoSalon) => (s.status === 'pending' ? 0 : 1);
      return wait(st.salons.map((s): PlatformSalon => ({
        id: s.id, slug: s.slug, name: s.name, kind: s.kind, town: s.town, address: s.address, phone: s.phone, status: s.status,
        created_at: s.created_at, owner_name: s.owner_name, owner_phone: s.owner_phone,
        clients: st.clients.filter((c) => c.salon_id === s.id).length, appointments: st.appointments.filter((a) => a.salon_id === s.id).length,
        free_until: ((f) => (f.setMonth(f.getMonth() + 3), f.toISOString()))(new Date(s.created_at)), paid_until: st.paid?.[s.id]?.until ?? null,
      })).sort((a, b) => rank(st.salons.find((x) => x.id === a.id)!) - rank(st.salons.find((x) => x.id === b.id)!) || b.created_at.localeCompare(a.created_at)));
    },
    async platformSetStatus(sid, status: SalonStatus) {
      await wait(0);
      const s = sal(sid);
      if (s.status === status) return;
      s.status = status;
      if (status === 'active') notifySalon(sid, 'salon_approved', 'Tu centro ya está en Glam Date', `${s.name} ya aparece en el buscador y tus clientas pueden reservar. Comparte tu enlace o tu QR desde Ajustes.`);
      if (status === 'suspended') notifySalon(sid, 'salon_suspended', 'Tu centro está en pausa', `${s.name} no aparece en el buscador y las clientas no pueden reservar. Escribe a Glam Date si es un error.`);
      save();
    },

    async billing(sid) {
      if (!isAdminOf(sid) && !st.user) fail('Sin permiso');
      const s = sal(sid);
      const f = new Date(s.created_at); f.setMonth(f.getMonth() + 3); const free = f.toISOString();
      const p = st.paid?.[sid];
      const now = new Date().toISOString();
      return wait<Billing>({ state: p && p.until > now ? 'paid' : free > now ? 'free' : 'expired', free_until: free, paid_until: p?.until ?? null,
        auto_renew: p ? p.renews : null, environment: p ? 'Sandbox' : null, enforced: false, product_id: p?.product ?? null });
    },
    async activateSubscription(sid, jws) {
      // En la demostración no hay Apple: «demo:<producto>» da por pagado un mes o un año
      await wait(0);
      if (!isAdminOf(sid)) fail('Solo quien administra el centro puede activar su suscripción');
      const product = jws.startsWith('demo:') ? jws.slice(5) : PLAN_MENSUAL;
      const dias = product === PLAN_ANUAL ? 365 : 30;
      st.paid = { ...(st.paid ?? {}), [sid]: { until: new Date(Date.now() + dias * 864e5).toISOString(), renews: true, product } };
      save();
    },
    async payments(sid) { if (!isAdminOf(sid)) fail('Sin permiso'); return wait(payInfo(sid)); },
    async connectPayments(sid) {
      // En la demostración no hay Stripe: la cuenta queda conectada y puede cobrar
      await wait(0);
      if (!isAdminOf(sid)) fail('Sin permiso');
      st.stripe = { ...(st.stripe ?? {}), [sid]: true }; save();
      return null;
    },
    async refreshPayments(sid) { if (!isAdminOf(sid)) fail('Sin permiso'); return wait(payInfo(sid)); },
    async setDeposit(sid, pct) {
      await wait(0);
      if (!isAdminOf(sid)) fail('Sin permiso');
      if (![0, 10, 20, 30, 50, 100].includes(pct)) fail('Elige 10, 20, 30, 50 o 100 %');
      if (pct > 0 && !st.stripe?.[sid]) fail('Primero conecta tu cuenta de Stripe para poder cobrar');
      sal(sid).deposit_pct = pct; save();
    },
    async payDeposit(id) {
      // En la demostración se da por pagada al momento
      await wait(0);
      const a = mine(id);
      if (a.status !== 'pending_payment') fail(a.status === 'cancelled' ? 'Se acabó el tiempo para pagar: vuelve a reservar' : 'Esta cita no tiene nada que pagar');
      Object.assign(a, { status: 'confirmed', deposit_status: 'paid', hold_until: null });
      notify(a, 'salon', 'booked', 'Reserva nueva · señal pagada', `${myClient(a.salon_id)!.name} · ${diaHora(a.starts_at)} · ${svcText(a)} · señal ${(a.deposit_cents! / 100).toFixed(2).replace('.', ',')} €`);
      save();
      return null;
    },
    async checkDeposit() { await wait(0); },
    async services(sid) { return wait(st.services.filter((s) => s.salon_id === sid).sort((a, b) => a.position - b.position)); },
    async hours(sid) { return wait(hoursOf(sid).sort((a, b) => a.weekday - b.weekday || a.opens.localeCompare(b.opens))); },
    async isAdmin(sid) { return wait(isAdminOf(sid)); },

    async slots(sid, serviceIds, from, days, exclude) {
      const { minutes } = totals(sid, serviceIds);
      return wait(freeSlots({ from, days, minutes, hours: hoursOf(sid), busy: busy(sid, exclude), closures: closures(sid), rules: rules(sid) }));
    },
    async products(sid) { return wait(st.products.filter((p) => p.salon_id === sid).sort((a, b) => a.position - b.position)); },
    async favorites(sid) { return wait(st.favorites.filter((f) => f.salon_id === sid).map(({ service_id, product_id }) => ({ service_id, product_id }))); },
    async setFavorite(sid, kind, id, on) {
      const same = (f: Favorite) => (kind === 's' ? f.service_id === id : f.product_id === id);
      const rest = st.favorites.filter((f) => !same(f));
      st.favorites = on ? [{ salon_id: sid, service_id: kind === 's' ? id : null, product_id: kind === 'p' ? id : null }, ...rest] : rest;
      save();
    },
    async promotions(sid) { return wait(st.promotions.filter((p) => p.salon_id === sid).sort((a, b) => a.created_at.localeCompare(b.created_at))); },
    async quote(sid, serviceIds, products, start, code, exclude) {
      await wait(0);
      totals(sid, serviceIds);
      return quoteFor(st, sid, serviceIds, products, start, code, myClient(sid)?.id ?? null, exclude ?? null, false);
    },
    async book(sid, serviceIds, start, note, products = [], code = null) {
      await wait(0);
      if (!st.user?.name) fail('Dinos tu nombre antes de reservar');
      if (sal(sid).status !== 'active') fail('Este centro aún no admite reservas');
      const { minutes } = totals(sid, serviceIds);
      let c = myClient(sid);
      if (!c) { c = { id: 'cli-' + uid(), salon_id: sid, user_id: ME, name: st.user!.name, phone: st.user!.phone, private_notes: '', no_shows: 0, created_at: new Date().toISOString() }; st.clients.push(c); }
      if (st.appointments.filter((a) => a.client_id === c!.id && Date.parse(a.starts_at) > Date.now() && ['confirmed', 'change_pending'].includes(a.status)).length >= 3)
        fail('Ya tienes 3 citas pendientes. Para más, llama al centro.');
      if (!strictOk(sid, start, minutes)) fail('Ese hueco ya no está libre');
      const q = quoteFor(st, sid, serviceIds, products, start, code, c.id, null, false);
      if (q.coupon_error) fail(q.coupon_error);
      const a = insertAppt(st, sid, c.id, start, serviceIds, note.trim() || null, 'client', products, q);
      // Señal: la cita espera el pago 35 minutos (el aviso al centro llega al pagar)
      const dep = senal(q.total_cents, depositPct(sid));
      if (dep) Object.assign(a, { status: 'pending_payment', deposit_cents: dep, deposit_status: 'pending', hold_until: new Date(Date.now() + 35 * 60000).toISOString() });
      else notify(a, 'salon', 'booked', 'Reserva nueva', `${c.name} · ${diaHora(start)} · ${svcText(a)}`);
      save();
      return a.id;
    },
    async reschedule(id, serviceIds, start, note, products, code) {
      await wait(0);
      const a = mine(id), s = sal(a.salon_id);
      if (!['confirmed', 'change_pending'].includes(a.status)) fail('Esta cita ya no se puede cambiar');
      if (a.status === 'confirmed' && Date.parse(a.starts_at) < Date.now() + s.cancel_hours * 3600000) fail(`Faltan menos de ${s.cancel_hours} h: para cambiarla, llama al centro`);
      const { minutes } = totals(a.salon_id, serviceIds);
      if (!strictOk(a.salon_id, start, minutes, id)) fail('Ese hueco ya no está libre');
      const cart = products ?? cartOf(a);
      let q = quoteFor(st, a.salon_id, serviceIds, cart, start, code ?? a.coupon_code, a.client_id, a.id, false);
      if (q.coupon_error) {
        if (normalizaCodigo(code)) fail(q.coupon_error);
        q = quoteFor(st, a.salon_id, serviceIds, cart, start, null, a.client_id, a.id, false);
      }
      const antes = a.starts_at;
      applyQuote(st, a, serviceIds, cart, q); setStart(a, start);
      Object.assign(a, { status: 'confirmed', changed_by_salon: false, prev_starts_at: null, note: note.trim() || null });
      notify(a, 'salon', 'rescheduled', 'Cita cambiada por la clienta', `${myClient(a.salon_id)!.name} · antes ${diaHora(antes)} · ahora ${diaHora(start)}`);
      save();
    },
    async cancel(id) {
      await wait(0);
      const a = mine(id), s = sal(a.salon_id);
      if (a.status === 'pending_payment') { Object.assign(a, { status: 'cancelled', deposit_status: 'expired' }); save(); return; }
      if (!['confirmed', 'change_pending'].includes(a.status)) fail('Esta cita ya no se puede cancelar');
      if (a.status === 'confirmed' && Date.parse(a.starts_at) < Date.now() + s.cancel_hours * 3600000) fail(`Faltan menos de ${s.cancel_hours} h: para cancelarla, llama al centro`);
      const was = a.status;
      a.status = 'cancelled';
      const devolver = a.deposit_status === 'paid';
      if (devolver) {
        a.deposit_status = 'refunded';
        notify(a, 'client', 'deposit_refunded', 'Te hemos devuelto la señal', `${(a.deposit_cents! / 100).toFixed(2).replace('.', ',')} € de tu cita del ${diaHora(a.starts_at)} en ${s.name}. Llegará a tu tarjeta en unos días.`);
      }
      notify(a, 'salon', 'cancelled', was === 'change_pending' ? 'No acepta el cambio y cancela' : 'Cita cancelada', `${myClient(a.salon_id)!.name} · ${diaHora(a.starts_at)}${devolver ? ' · se le devuelve la señal' : ''}`);
      save();
    },
    async acceptChange(id) {
      await wait(0);
      const a = mine(id);
      if (a.status !== 'change_pending') fail('No hay ningún cambio pendiente');
      a.status = 'confirmed';
      notify(a, 'salon', 'accepted', 'Cambio aceptado', `${myClient(a.salon_id)!.name} · ${diaHora(a.starts_at)}`);
      save();
    },
    async myAppointments(sid) {
      const c = myClient(sid);
      return wait(c ? st.appointments.filter((a) => a.client_id === c.id).sort((a, b) => b.starts_at.localeCompare(a.starts_at)) : []);
    },
    async myNotices() { return wait(st.notices.filter((n) => n.audience === 'client' && n.user_id === ME)); },
    async markNoticesRead() { st.notices.forEach((n) => { if (n.audience === 'client' && n.user_id === ME && !n.read_at) n.read_at = new Date().toISOString(); }); save(); },

    async agenda(sid, from, to) {
      return wait(st.appointments.filter((a) => a.salon_id === sid && a.starts_at >= from && a.starts_at < to).sort((a, b) => a.starts_at.localeCompare(b.starts_at)).map(withClient));
    },
    async salonChange(id, start, serviceIds, products) {
      await wait(0);
      const a = appt(id), s = sal(a.salon_id);
      if (!['confirmed', 'change_pending'].includes(a.status)) fail('Esta cita ya no se puede cambiar');
      const ids = serviceIds ?? a.services.map((x) => x.service_id!).filter(Boolean);
      const { minutes } = totals(a.salon_id, ids);
      if (overlaps(Date.parse(start), minutes, s.buffer_minutes, busy(a.salon_id, id))) fail('Ese hueco está ocupado');
      const antes = a.prev_starts_at ?? a.starts_at;
      const cart = products ?? cartOf(a);
      let q = quoteFor(st, a.salon_id, ids, cart, start, a.coupon_code, a.client_id, a.id, true);
      if (q.coupon_error) q = quoteFor(st, a.salon_id, ids, cart, start, null, a.client_id, a.id, true);
      applyQuote(st, a, ids, cart, q);
      a.prev_starts_at = antes; setStart(a, start); a.changed_by_salon = true;
      const c = st.clients.find((x) => x.id === a.client_id)!;
      a.status = c.user_id ? 'change_pending' : 'confirmed';
      notify(a, 'client', 'changed', `${s.name} ha cambiado tu cita`, `Antes: ${diaHora(antes)}. Ahora: ${diaHora(start)} (${svcText(a)}).`);
      save();
    },
    async salonReject(id, reason) {
      await wait(0);
      const a = appt(id);
      if (!['confirmed', 'change_pending'].includes(a.status)) fail('Esta cita ya no se puede rechazar');
      a.status = 'rejected'; a.reject_reason = reason.trim() || null;
      if (a.deposit_status === 'paid') a.deposit_status = 'refunded';
      notify(a, 'client', 'rejected', `${sal(a.salon_id).name} no puede atenderte`, `Tu cita del ${diaHora(a.starts_at)} no se puede hacer.${reason.trim() ? ` Motivo: ${reason.trim()}.` : ''} Puedes reservar otra hora en la app.`);
      save();
    },
    async salonDelete(id, reason) {
      await wait(0);
      const a = appt(id);
      if (['confirmed', 'change_pending'].includes(a.status) && Date.parse(a.starts_at) > Date.now())
        notify(a, 'client', 'rejected', `${sal(a.salon_id).name} ha anulado tu cita`, `Tu cita del ${diaHora(a.starts_at)} se ha anulado.${reason.trim() ? ` Motivo: ${reason.trim()}.` : ''} Puedes reservar otra hora en la app.`);
      if (a.status === 'no_show') { const c = st.clients.find((x) => x.id === a.client_id); if (c) c.no_shows = Math.max(0, c.no_shows - 1); }
      st.notices.forEach((n) => { if (n.appointment_id === id) n.appointment_id = null; });
      st.appointments = st.appointments.filter((x) => x.id !== id);
      save();
    },
    async salonAppointment(id) { const a = st.appointments.find((x) => x.id === id); return wait(a ? withClient(a) : null); },
    async salonSetStatus(id, status) {
      await wait(0);
      const a = appt(id);
      const c = st.clients.find((x) => x.id === a.client_id)!;
      if (a.status !== 'no_show' && status === 'no_show') c.no_shows++;
      if (a.status === 'no_show' && status !== 'no_show') c.no_shows = Math.max(0, c.no_shows - 1);
      a.status = status; save();
    },
    async salonCreate(sid, who, serviceIds, start, note, products = []) {
      await wait(0);
      const { minutes } = totals(sid, serviceIds);
      let c = who.clientId ? st.clients.find((x) => x.id === who.clientId && x.salon_id === sid) : undefined;
      if (!c) {
        if (!who.name?.trim()) fail('Escribe el nombre de la clienta');
        const ph = who.phone ? telefonoE164(who.phone) : null;
        c = (ph && st.clients.find((x) => x.salon_id === sid && x.phone === ph)) || undefined;
        if (!c) { c = { id: 'cli-' + uid(), salon_id: sid, user_id: null, name: who.name!.trim(), phone: ph, private_notes: '', no_shows: 0, created_at: new Date().toISOString() }; st.clients.push(c); }
      }
      if (overlaps(Date.parse(start), minutes, sal(sid).buffer_minutes, busy(sid))) fail('Ese hueco está ocupado');
      const a = insertAppt(st, sid, c.id, start, serviceIds, note.trim() || null, 'salon', products, quoteFor(st, sid, serviceIds, products, start, null, c.id, null, true));
      if (c.user_id) notify(a, 'client', 'booked_by_salon', `${sal(sid).name} te ha reservado una cita`, `${diaHora(start)} · ${svcText(a)}.`);
      save();
      return a.id;
    },
    async clients(sid) { return wait(st.clients.filter((c) => c.salon_id === sid).sort((a, b) => a.name.localeCompare(b.name, 'es'))); },
    async updateClient(id, patch) { Object.assign(st.clients.find((c) => c.id === id)!, patch); save(); },
    async clientAppointments(clientId) { return wait(st.appointments.filter((a) => a.client_id === clientId).sort((a, b) => b.starts_at.localeCompare(a.starts_at))); },
    async saveService(s) {
      if (s.id) Object.assign(st.services.find((x) => x.id === s.id)!, s);
      else st.services.push({ id: 'svc-' + uid(), name: '', category: '', minutes: 30, price_cents: 0, price_from: false, position: st.services.filter((x) => x.salon_id === s.salon_id).length + 1, visible: true, ...s,
        image_url: s.image_url !== undefined ? s.image_url : iluServicio(s.name ?? '', s.category ?? '') } as Service);
      save();
    },
    async deleteService(id) {
      st.services = st.services.filter((s) => s.id !== id);
      st.promotions.forEach((p) => (p.items = p.items.filter((it) => it.service_id !== id)));
      save();
    },
    async saveProduct(p) {
      if (p.id) Object.assign(st.products.find((x) => x.id === p.id)!, p);
      else st.products.push({ id: 'prod-' + uid(), name: '', brand: null, category: '', description: null, price_cents: 0, in_stock: true, visible: true, position: st.products.filter((x) => x.salon_id === p.salon_id).length + 1, image_url: null, ...p } as Product);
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
        if (st.promotions.some((x) => x.salon_id === p.salon_id && x.kind === 'coupon' && x.code === code && x.id !== p.id)) fail(`Ya hay un cupón con el código ${code}`);
      }
      if (p.starts_on && p.ends_on && p.starts_on > p.ends_on) fail('La fecha de fin es anterior a la de inicio');
      const row: Promotion = {
        id: p.id ?? 'promo-' + uid(), salon_id: p.salon_id, kind: p.kind, name: p.name!.trim(), description: p.description?.trim() || null, code,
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
    async couponUses(sid) {
      const out: Record<string, number> = {};
      st.appointments.forEach((a) => { if (a.salon_id === sid && a.coupon_id && ACTIVE_USE.includes(a.status)) out[a.coupon_id] = (out[a.coupon_id] ?? 0) + 1; });
      return wait(out);
    },
    async saveHours(sid, rows) { st.hours = [...st.hours.filter((h) => h.salon_id !== sid), ...rows.map((r) => ({ ...r, id: st.seq++, salon_id: sid }))]; save(); },
    async closures(sid) { return wait(st.closures.filter((c) => c.salon_id === sid && c.ends_at >= new Date().toISOString())); },
    async addClosure(sid, startsAt, endsAt, reason) { st.closures.push({ id: st.seq++, salon_id: sid, starts_at: startsAt, ends_at: endsAt, reason: reason || null }); save(); },
    async deleteClosure(id) { st.closures = st.closures.filter((c) => c.id !== id); save(); },
    async saveSalon(id, patch) {
      const { status: _s, id: _i, slug: _g, ...rest } = patch; void _s; void _i; void _g; // el estado lo cambia solo Glam Date
      Object.assign(sal(id), rest); save();
    },
    async salonNotices(sid) { return wait(st.notices.filter((n) => n.audience === 'salon' && n.salon_id === sid)); },
    async salonMarkRead(sid) { st.notices.forEach((n) => { if (n.audience === 'salon' && n.salon_id === sid && !n.read_at) n.read_at = new Date().toISOString(); }); save(); },
    watch(_s, cb) { listeners.add(cb); return () => listeners.delete(cb); },
  };
}

/** Borra los datos de la demostración (botón «Empezar de cero») */
export function resetDemo() { try { localStorage.removeItem(KEY); } catch { /* nada */ } }
