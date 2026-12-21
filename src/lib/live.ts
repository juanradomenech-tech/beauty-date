// Conexión real con Supabase. Toda la lógica que importa (huecos, solapes, permisos) vive en la base de datos.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Api, Appointment, Billing, CartProduct, Payments, Favorite, Client, Closure, Hours, MySalon, Notice, PlatformSalon, Product, Profile, Promotion, Quote, Salon, SalonHit, Service } from './types';

const APPT = 'id,salon_id,client_id,starts_at,ends_at,minutes,price_cents,subtotal_cents,discount_cents,coupon_code,status,deposit_cents,deposit_status,hold_until,changed_by_salon,prev_starts_at,note,reject_reason,created_by,created_at,'
  + 'services:appointment_services(service_id,name,minutes,price_cents,position),products:appointment_products(product_id,name,price_cents,qty,position),'
  + 'discounts:appointment_discounts(promotion_id,kind,label,cents,position)';
const cart = (p: CartProduct[] | undefined | null) => (p ?? []).map((x) => ({ id: x.id, qty: x.qty }));

function err(e: { message?: string } | null) {
  if (!e) return;
  const m = e.message || 'Algo ha fallado';
  // Mensajes de la base de datos ya vienen en español; los técnicos se traducen
  if (/fetch|network/i.test(m)) throw new Error('Sin conexión. Inténtalo de nuevo.');
  if (/Token has expired|invalid/i.test(m) && /otp|token/i.test(m)) throw new Error('El código no es correcto o ha caducado');
  if (/rate limit|too many/i.test(m)) throw new Error('Demasiados intentos. Espera un minuto.');
  throw new Error(m);
}
const byPos = <T extends { position: number }>(xs: T[] | null | undefined) => [...(xs || [])].sort((x, y) => x.position - y.position);
const sortServices = (a: Appointment) => ({ ...a, services: byPos(a.services), products: byPos(a.products), discounts: byPos(a.discounts) });

export function createLiveApi(url: string, key: string): Api {
  const sb: SupabaseClient = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });

  const uid = async () => (await sb.auth.getSession()).data.session?.user.id ?? null;

  // Función «pagos» (Stripe): el servidor explica el motivo del error en el cuerpo
  async function pagos(body: Record<string, unknown>) {
    const { data, error } = await sb.functions.invoke('pagos', { body });
    if (error) {
      let msg = 'No se ha podido conectar con los pagos';
      try { msg = (await (error as { context?: Response }).context?.json())?.error ?? msg; } catch { /* nada */ }
      throw new Error(msg);
    }
    if (data?.error) throw new Error(data.error);
    return data;
  }

  return {
    demo: false,

    async currentUser() {
      const id = await uid();
      if (!id) return null;
      const { data, error } = await sb.from('profiles').select('id,name,email,phone').eq('id', id).maybeSingle();
      err(error);
      return (data as Profile) ?? { id, name: '', email: null, phone: null };
    },
    onAuthChange(cb) {
      const { data } = sb.auth.onAuthStateChange(() => cb());
      return () => data.subscription.unsubscribe();
    },
    async sendCode(phone) { const { error } = await sb.auth.signInWithOtp({ phone }); err(error); },
    async verifyCode(phone, code) { const { error } = await sb.auth.verifyOtp({ phone, token: code, type: 'sms' }); err(error); },
    async signOut() { await sb.auth.signOut(); },
    async saveProfile(p) {
      const id = await uid();
      const { error } = await sb.from('profiles').update({ name: p.name.trim(), email: p.email?.trim() || null }).eq('id', id!);
      err(error);
    },
    async savePushToken(token) { const { error } = await sb.rpc('save_push_token', { tok: token }); err(error); },
    async deleteAccount() { const { error } = await sb.rpc('delete_my_account'); err(error); await sb.auth.signOut(); },

    async salon(slug) {
      const { data, error } = await sb.from('salons').select('*').eq('slug', slug).maybeSingle();
      err(error);
      if (!data) throw new Error('Centro no encontrado');
      return data as Salon;
    },
    async mySalons() {
      if (!(await uid())) return [];
      const { data, error } = await sb.rpc('my_salons');
      err(error);
      return data as MySalon[];
    },
    async searchSalons(q) {
      const { data, error } = await sb.rpc('search_salons', { q });
      err(error);
      return data as SalonHit[];
    },
    async addSalon(salonId) {
      const { error } = await sb.from('client_salons').insert({ salon_id: salonId });
      if (error && error.code !== '23505') err(error); // ya estaba
    },
    async removeSalon(salonId) { const { error } = await sb.from('client_salons').delete().eq('salon_id', salonId); err(error); },
    async createSalon(s) {
      const { data, error } = await sb.rpc('create_salon', { p_name: s.name, p_kind: s.kind, p_town: s.town, p_address: s.address || null, p_phone: s.phone });
      err(error);
      return data as string;
    },
    async isPlatformAdmin() {
      if (!(await uid())) return false;
      const { data } = await sb.rpc('is_platform_admin');
      return data === true;
    },
    async platformSalons() {
      const { data, error } = await sb.rpc('platform_salons');
      err(error);
      return data as PlatformSalon[];
    },
    async billing(salonId) {
      const { data, error } = await sb.rpc('salon_billing_status', { p_salon: salonId });
      err(error);
      return data as Billing;
    },
    async activateSubscription(salonId, jws) {
      const { data, error } = await sb.functions.invoke('iap', { body: { action: 'activar', salon_id: salonId, jws } });
      if (error) {
        // El servidor explica el motivo en el cuerpo de la respuesta
        let msg = 'No se ha podido activar la suscripción';
        try { msg = (await (error as { context?: Response }).context?.json())?.error ?? msg; } catch { /* nada */ }
        throw new Error(msg);
      }
      if (data?.error) throw new Error(data.error);
    },
    async payments(salonId) {
      const { data, error } = await sb.rpc('salon_payments_status', { p_salon: salonId });
      err(error);
      return data as Payments;
    },
    async connectPayments(salonId) { return (await pagos({ action: 'conectar', salon_id: salonId })).url as string; },
    async refreshPayments(salonId) { return await pagos({ action: 'estado', salon_id: salonId }) as Payments; },
    async setDeposit(salonId, pct) { const { error } = await sb.rpc('salon_set_deposit', { p_salon: salonId, p_pct: pct }); err(error); },
    async payDeposit(id) { return (await pagos({ action: 'pagar', appointment_id: id })).url as string; },
    async checkDeposit(id) { await pagos({ action: 'comprobar', appointment_id: id }); },
    async platformSetStatus(salonId, status) { const { error } = await sb.rpc('platform_set_salon_status', { p_id: salonId, p_status: status }); err(error); },
    async services(salonId) {
      const { data, error } = await sb.from('services').select('*').eq('salon_id', salonId).order('position');
      err(error);
      return data as Service[];
    },
    async hours(salonId) {
      const { data, error } = await sb.from('opening_hours').select('*').eq('salon_id', salonId).order('weekday').order('opens');
      err(error);
      return (data as Hours[]).map((h) => ({ ...h, opens: h.opens.slice(0, 5), closes: h.closes.slice(0, 5) }));
    },
    async isAdmin(salonId) {
      if (!(await uid())) return false;
      const { data } = await sb.rpc('is_salon_admin', { s: salonId });
      return data === true;
    },

    async slots(salonId, serviceIds, from, days, exclude) {
      const { data, error } = await sb.rpc('available_slots', { p_salon: salonId, p_services: serviceIds, p_from: from, p_days: days, p_exclude: exclude ?? null });
      err(error);
      return (data as { starts_at: string }[]).map((r) => new Date(r.starts_at).toISOString());
    },
    async products(salonId) {
      const { data, error } = await sb.from('products').select('*').eq('salon_id', salonId).order('position');
      err(error);
      return data as Product[];
    },
    async favorites(salonId) {
      const { data, error } = await sb.from('favorites').select('service_id,product_id').eq('salon_id', salonId).order('created_at', { ascending: false });
      err(error);
      return data as Favorite[];
    },
    async setFavorite(salonId, kind, id, on) {
      const col = kind === 's' ? 'service_id' : 'product_id';
      const { error } = on ? await sb.from('favorites').insert({ salon_id: salonId, [col]: id }) : await sb.from('favorites').delete().eq(col, id);
      // Ya estaba guardado (otro dispositivo): no es un error
      if (error && !(on && error.code === '23505')) err(error);
    },
    async promotions(salonId) {
      const { data, error } = await sb.from('promotions').select('*,items:promotion_items(service_id,product_id)').eq('salon_id', salonId).order('created_at');
      err(error);
      return data as Promotion[];
    },
    async quote(salonId, serviceIds, products, start, code, exclude) {
      const { data, error } = await sb.rpc('quote_appointment', { p_salon: salonId, p_services: serviceIds, p_products: cart(products), p_start: start, p_code: code || null, p_exclude: exclude ?? null });
      err(error);
      return data as Quote;
    },
    async book(salonId, serviceIds, start, note, products, code) {
      const { data, error } = await sb.rpc('book_appointment', { p_salon: salonId, p_services: serviceIds, p_start: start, p_note: note || null, p_products: cart(products), p_code: code || null, p_deposit_ok: true });
      err(error);
      return data as string;
    },
    async reschedule(id, serviceIds, start, note, products, code) {
      // Se mandan siempre: «''» quita el cupón y [] quita los productos
      const { error } = await sb.rpc('reschedule_appointment', { p_id: id, p_services: serviceIds, p_start: start, p_note: note || null, p_products: cart(products), p_code: code ?? '' });
      err(error);
    },
    async cancel(id) { const { error } = await sb.rpc('cancel_appointment', { p_id: id }); err(error); },
    async acceptChange(id) { const { error } = await sb.rpc('accept_change', { p_id: id }); err(error); },
    async myAppointments(salonId) {
      const { data, error } = await sb.from('appointments').select(APPT).eq('salon_id', salonId)
        .in('client_id', (await sb.rpc('my_client_ids')).data ?? []).order('starts_at', { ascending: false }).limit(50);
      err(error);
      return (data as unknown as Appointment[]).map(sortServices);
    },
    async myNotices() {
      const id = await uid();
      const { data, error } = await sb.from('notifications').select('id,audience,appointment_id,kind,title,body,read_at,created_at')
        .eq('audience', 'client').eq('user_id', id!).order('created_at', { ascending: false }).limit(30);
      err(error);
      return data as Notice[];
    },
    async markNoticesRead() { await sb.rpc('mark_notifications_read'); },

    async agenda(salonId, from, to) {
      const { data, error } = await sb.from('appointments').select(APPT + ',client:clients(name,phone,no_shows,user_id)')
        .eq('salon_id', salonId).gte('starts_at', from).lt('starts_at', to).order('starts_at');
      err(error);
      return (data as unknown as Appointment[]).map(sortServices);
    },
    async salonChange(id, start, serviceIds, products) {
      const { error } = await sb.rpc('salon_change', { p_id: id, p_start: start, p_services: serviceIds, p_products: products ? cart(products) : null });
      err(error);
    },
    async salonReject(id, reason) { const { error } = await sb.rpc('salon_reject', { p_id: id, p_reason: reason || null }); err(error); },
    async salonDelete(id, reason) { const { error } = await sb.rpc('salon_delete', { p_id: id, p_reason: reason || null }); err(error); },
    async salonAppointment(id) {
      const { data, error } = await sb.from('appointments').select(APPT + ',client:clients(name,phone,no_shows,user_id)').eq('id', id).maybeSingle();
      err(error);
      return data ? sortServices(data as unknown as Appointment) : null;
    },
    async salonSetStatus(id, status) { const { error } = await sb.rpc('salon_set_status', { p_id: id, p_status: status }); err(error); },
    async salonCreate(salonId, who, serviceIds, start, note, products) {
      const { data, error } = await sb.rpc('salon_create', { p_salon: salonId, p_client: who.clientId, p_name: who.name ?? null, p_phone: who.phone ?? null, p_services: serviceIds, p_start: start, p_note: note || null, p_products: cart(products) });
      err(error);
      return data as string;
    },
    async clients(salonId) {
      const { data, error } = await sb.from('clients').select('*').eq('salon_id', salonId).order('name');
      err(error);
      return data as Client[];
    },
    async updateClient(id, patch) { const { error } = await sb.from('clients').update(patch).eq('id', id); err(error); },
    async clientAppointments(clientId) {
      const { data, error } = await sb.from('appointments').select(APPT).eq('client_id', clientId).order('starts_at', { ascending: false }).limit(50);
      err(error);
      return (data as unknown as Appointment[]).map(sortServices);
    },
    async saveService(s) {
      const row = { salon_id: s.salon_id, name: s.name, category: s.category, minutes: s.minutes, price_cents: s.price_cents, price_from: s.price_from ?? false, position: s.position ?? 0, visible: s.visible ?? true,
        ...(s.image_url !== undefined ? { image_url: s.image_url } : {}) };
      const { error } = s.id ? await sb.from('services').update(row).eq('id', s.id) : await sb.from('services').insert(row);
      err(error);
    },
    async deleteService(id) { const { error } = await sb.from('services').delete().eq('id', id); err(error); },
    async saveProduct(p) {
      const row = { salon_id: p.salon_id, name: p.name, brand: p.brand || null, category: p.category, description: p.description || null, price_cents: p.price_cents,
        in_stock: p.in_stock ?? true, visible: p.visible ?? true, position: p.position ?? 0, image_url: p.image_url ?? null };
      const { error } = p.id ? await sb.from('products').update(row).eq('id', p.id) : await sb.from('products').insert(row);
      err(error);
    },
    async deleteProduct(id) { const { error } = await sb.from('products').delete().eq('id', id); err(error); },
    async uploadProductImage(salonId, image) {
      const path = `${salonId}/${crypto.randomUUID()}.jpg`;
      const { error } = await sb.storage.from('productos').upload(path, image, { contentType: 'image/jpeg', cacheControl: '31536000', upsert: false });
      err(error);
      return sb.storage.from('productos').getPublicUrl(path).data.publicUrl;
    },
    async savePromotion(p) { const { error } = await sb.rpc('salon_save_promotion', { p }); err(error); },
    async deletePromotion(id) { const { error } = await sb.from('promotions').delete().eq('id', id); err(error); },
    async couponUses(salonId) {
      const { data, error } = await sb.from('appointments').select('coupon_id').eq('salon_id', salonId).not('coupon_id', 'is', null)
        .in('status', ['confirmed', 'change_pending', 'done', 'no_show']);
      err(error);
      const out: Record<string, number> = {};
      (data as { coupon_id: string }[]).forEach((r) => (out[r.coupon_id] = (out[r.coupon_id] ?? 0) + 1));
      return out;
    },
    async saveHours(salonId, rows) {
      const { error: e1 } = await sb.from('opening_hours').delete().eq('salon_id', salonId);
      err(e1);
      if (rows.length) {
        const { error } = await sb.from('opening_hours').insert(rows.map((r) => ({ salon_id: salonId, weekday: r.weekday, opens: r.opens, closes: r.closes })));
        err(error);
      }
    },
    async closures(salonId) {
      const { data, error } = await sb.from('closures').select('*').eq('salon_id', salonId).gte('ends_at', new Date().toISOString()).order('starts_at');
      err(error);
      return data as Closure[];
    },
    async addClosure(salonId, startsAt, endsAt, reason) {
      const { error } = await sb.from('closures').insert({ salon_id: salonId, starts_at: startsAt, ends_at: endsAt, reason: reason || null });
      err(error);
    },
    async deleteClosure(id) { const { error } = await sb.from('closures').delete().eq('id', id); err(error); },
    async saveSalon(id, patch) {
      const allowed = ['name', 'kind', 'town', 'phone', 'address', 'slot_minutes', 'buffer_minutes', 'min_notice_minutes', 'max_days', 'cancel_hours',
        'reminder_hours', 'sms_reminders', 'banner_eyebrow', 'banner_title', 'banner_text'] as const;
      const row = Object.fromEntries(allowed.filter((k) => k in patch).map((k) => [k, patch[k]]));
      const { error } = await sb.from('salons').update(row).eq('id', id);
      err(error);
    },
    async salonNotices(salonId) {
      const { data, error } = await sb.from('notifications').select('id,audience,appointment_id,kind,title,body,read_at,created_at')
        .eq('salon_id', salonId).eq('audience', 'salon').order('created_at', { ascending: false }).limit(40);
      err(error);
      return data as Notice[];
    },
    async salonMarkRead(salonId) { await sb.rpc('salon_mark_read', { p_salon: salonId }); },
    watch(salonId, cb) {
      const ch = sb.channel('bd-' + salonId + '-' + Math.random().toString(36).slice(2))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments', filter: `salon_id=eq.${salonId}` }, cb)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `salon_id=eq.${salonId}` }, cb)
        .subscribe();
      return () => { sb.removeChannel(ch); };
    },
  };
}
