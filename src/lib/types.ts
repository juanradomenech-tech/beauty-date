/** pending = recién dada de alta (solo la ve su peluquera); active = aprobada; suspended = en pausa */
export type SalonStatus = 'pending' | 'active' | 'suspended';
export type Salon = {
  id: string;
  slug: string;
  name: string;
  /** Peluquería, Barbería, Centro de estética… (sale bajo el logo) */
  kind: string;
  town: string | null;
  status: SalonStatus;
  phone: string | null;
  address: string | null;
  timezone: string;
  slot_minutes: number;
  buffer_minutes: number;
  min_notice_minutes: number;
  max_days: number;
  cancel_hours: number;
  reminder_hours: number;
  sms_reminders: boolean;
  banner_eyebrow: string | null;
  banner_title: string | null;
  banner_text: string | null;
  /** % de señal al reservar (0 = sin señal); solo se pide si el centro puede cobrar con Stripe */
  deposit_pct: number;
};

export type Service = {
  id: string;
  salon_id: string;
  name: string;
  category: string;
  minutes: number;
  price_cents: number;
  price_from: boolean;
  position: number;
  visible: boolean;
  /** «ilu:<clave>» (ilustración de la app), una foto https del centro o null (icono de la categoría). Las apps antiguas no lo envían. */
  image_url?: string | null;
};

export type Product = {
  id: string;
  salon_id: string;
  name: string;
  brand: string | null;
  category: string;
  description: string | null;
  price_cents: number;
  in_stock: boolean;
  visible: boolean;
  position: number;
  image_url: string | null;
};

/** highlight = destacado: tarjeta de Inicio sin descuento (p. ej. «Peinados de fiesta») */
export type PromoKind = 'discount' | 'pack' | 'coupon' | 'highlight';
export type PromoItem = { service_id: string | null; product_id: string | null };
export type Promotion = {
  id: string;
  salon_id: string;
  kind: PromoKind;
  name: string;
  description: string | null;
  code: string | null;
  percent: number | null;
  amount_cents: number | null;
  pack_price_cents: number | null;
  starts_on: string | null;
  ends_on: string | null;
  max_uses: number | null;
  once_per_client: boolean;
  active: boolean;
  created_at: string;
  eyebrow?: string | null;
  image_url?: string | null;
  items: PromoItem[];
};
/** Producto en la cesta: id y unidades */
export type CartProduct = { id: string; qty: number };
export type QuoteLine = { promotion_id: string | null; label: string; cents: number; kind: PromoKind };
export type Quote = {
  subtotal_cents: number;
  discount_cents: number;
  total_cents: number;
  lines: QuoteLine[];
  coupon_id: string | null;
  coupon_code: string | null;
  coupon_error: string | null;
};

/** Favorito de la clienta: un servicio o un producto */
export type Favorite = { service_id: string | null; product_id: string | null };

export type Hours = { id?: number; salon_id: string; weekday: number; opens: string; closes: string };
export type Closure = { id: number; salon_id: string; starts_at: string; ends_at: string; reason: string | null };

/** pending_payment = reservada, esperando que pague la señal (el hueco se guarda 35 minutos) */
export type Status = 'pending_payment' | 'confirmed' | 'change_pending' | 'rejected' | 'cancelled' | 'done' | 'no_show';

export type DepositStatus = 'pending' | 'paid' | 'expired' | 'refund_pending' | 'refunded' | 'refund_failed';
/** Cobro con tarjeta del centro (Stripe) */
export type Payments = { connected: boolean; charges_enabled: boolean; details_submitted: boolean; deposit_pct?: number };

export type ApptService = { service_id: string | null; name: string; minutes: number; price_cents: number; position: number };

export type ApptProduct = { product_id: string | null; name: string; price_cents: number; qty: number; position: number };
export type ApptDiscount = { promotion_id: string | null; kind: PromoKind; label: string; cents: number; position: number };

export type Appointment = {
  id: string;
  salon_id: string;
  client_id: string;
  starts_at: string;
  ends_at: string;
  minutes: number;
  price_cents: number;      // lo que se paga, con descuentos
  subtotal_cents: number;   // sin descuentos
  discount_cents: number;
  coupon_code: string | null;
  status: Status;
  changed_by_salon: boolean;
  prev_starts_at: string | null;
  note: string | null;
  reject_reason: string | null;
  created_by: 'client' | 'salon';
  created_at: string;
  /** Señal: importe, estado y hasta cuándo se guarda el hueco sin pagar */
  deposit_cents?: number | null;
  deposit_status?: DepositStatus | null;
  hold_until?: string | null;
  services: ApptService[];
  products: ApptProduct[];
  discounts: ApptDiscount[];
  client?: { name: string; phone: string | null; no_shows: number; user_id: string | null } | null;
};

export type Client = {
  id: string;
  salon_id: string;
  user_id: string | null;
  name: string;
  phone: string | null;
  private_notes: string;
  no_shows: number;
  created_at: string;
};

export type Notice = {
  id: number;
  audience: 'client' | 'salon';
  appointment_id: string | null;
  kind: string;
  title: string;
  body: string;
  read_at: string | null;
  created_at: string;
};

/** Peluquería de la lista de la clienta (o de la peluquera) */
export type MySalon = Pick<Salon, 'id' | 'slug' | 'name' | 'kind' | 'town' | 'address' | 'phone' | 'status'> & { is_admin: boolean };
/** Resultado del buscador */
export type SalonHit = Pick<Salon, 'id' | 'slug' | 'name' | 'kind' | 'town' | 'address'>;
export type NewSalon = { name: string; kind: string; town: string; address: string; phone: string };
/** Lo que ve Juanra de cada peluquería */
export type PlatformSalon = Pick<Salon, 'id' | 'slug' | 'name' | 'kind' | 'town' | 'address' | 'phone' | 'status'> & {
  created_at: string; owner_name: string | null; owner_phone: string | null; clients: number; appointments: number;
  free_until?: string | null; paid_until?: string | null;
};

/** Suscripción de la peluquería (pago de Apple): free = en sus 3 meses gratis, paid = pagada, expired = sin pagar */
export type Billing = {
  state: 'free' | 'paid' | 'expired'; free_until: string; paid_until: string | null; auto_renew: boolean | null;
  environment: string | null; /** El cobro está encendido (si no, nadie se queda sin reservas) */ enforced: boolean;
  /** Plan pagado (glamdate.peluqueria.mensual o glamdate.centros.anual); el servidor antiguo no lo manda */ product_id?: string | null;
};

export type Profile = { id: string; name: string; email: string | null; phone: string | null };

export type NewClient = { clientId: string | null; name?: string; phone?: string };

export interface Api {
  readonly demo: boolean;
  // sesión
  currentUser(): Promise<Profile | null>;
  onAuthChange(cb: () => void): () => void;
  sendCode(phone: string): Promise<void>;
  verifyCode(phone: string, code: string): Promise<void>;
  signOut(): Promise<void>;
  saveProfile(p: { name: string; email: string | null }): Promise<void>;
  deleteAccount(): Promise<void>;
  savePushToken(token: string): Promise<void>;
  // peluquerías (elegir, buscar, dar de alta)
  salon(slug: string): Promise<Salon>;
  mySalons(): Promise<MySalon[]>;
  searchSalons(q: string): Promise<SalonHit[]>;
  addSalon(salonId: string): Promise<void>;
  removeSalon(salonId: string): Promise<void>;
  /** Da de alta una peluquería (queda pendiente de aprobar) y devuelve su código */
  createSalon(s: NewSalon): Promise<string>;
  isPlatformAdmin(): Promise<boolean>;
  platformSalons(): Promise<PlatformSalon[]>;
  platformSetStatus(salonId: string, status: SalonStatus): Promise<void>;
  // suscripción de la peluquería
  billing(salonId: string): Promise<Billing>;
  /** Manda al servidor la compra firmada por Apple (al suscribirse o al restaurar) */
  activateSubscription(salonId: string, jws: string): Promise<void>;
  // señal al reservar (Stripe)
  payments(salonId: string): Promise<Payments>;
  /** Enlace de Stripe para conectar o terminar la cuenta del centro (null en la demostración: queda conectada) */
  connectPayments(salonId: string): Promise<string | null>;
  /** Pregunta a Stripe si la cuenta ya puede cobrar */
  refreshPayments(salonId: string): Promise<Payments>;
  setDeposit(salonId: string, pct: number): Promise<void>;
  /** Página de pago de la señal (null en la demostración: queda pagada) */
  payDeposit(appointmentId: string): Promise<string | null>;
  /** Si Stripe ya la cobró, la confirma (por si su aviso tarda) */
  checkDeposit(appointmentId: string): Promise<void>;
  // peluquería
  services(salonId: string, all?: boolean): Promise<Service[]>;
  hours(salonId: string): Promise<Hours[]>;
  isAdmin(salonId: string): Promise<boolean>;
  // clienta
  slots(salonId: string, serviceIds: string[], from: string, days: number, exclude?: string | null): Promise<string[]>;
  products(salonId: string): Promise<Product[]>;
  favorites(salonId: string): Promise<Favorite[]>;
  setFavorite(salonId: string, kind: 's' | 'p', id: string, on: boolean): Promise<void>;
  promotions(salonId: string): Promise<Promotion[]>;
  quote(salonId: string, serviceIds: string[], products: CartProduct[], start: string, code: string | null, exclude?: string | null): Promise<Quote>;
  book(salonId: string, serviceIds: string[], start: string, note: string, products?: CartProduct[], code?: string | null): Promise<string>;
  reschedule(id: string, serviceIds: string[], start: string, note: string, products?: CartProduct[], code?: string | null): Promise<void>;
  cancel(id: string): Promise<void>;
  acceptChange(id: string): Promise<void>;
  myAppointments(salonId: string): Promise<Appointment[]>;
  myNotices(): Promise<Notice[]>;
  markNoticesRead(): Promise<void>;
  // peluquera
  agenda(salonId: string, from: string, to: string): Promise<Appointment[]>;
  salonChange(id: string, start: string, serviceIds: string[] | null, products?: CartProduct[] | null): Promise<void>;
  salonReject(id: string, reason: string): Promise<void>;
  salonDelete(id: string, reason: string): Promise<void>;
  salonAppointment(id: string): Promise<Appointment | null>;
  salonSetStatus(id: string, status: 'done' | 'no_show' | 'confirmed'): Promise<void>;
  salonCreate(salonId: string, who: NewClient, serviceIds: string[], start: string, note: string, products?: CartProduct[]): Promise<string>;
  clients(salonId: string): Promise<Client[]>;
  updateClient(id: string, patch: Partial<Pick<Client, 'name' | 'phone' | 'private_notes'>>): Promise<void>;
  clientAppointments(clientId: string): Promise<Appointment[]>;
  saveService(s: Partial<Service> & { salon_id: string }): Promise<void>;
  deleteService(id: string): Promise<void>;
  saveProduct(p: Partial<Product> & { salon_id: string }): Promise<void>;
  deleteProduct(id: string): Promise<void>;
  /** Sube la foto (ya reducida) y devuelve su dirección pública */
  uploadProductImage(salonId: string, image: Blob): Promise<string>;
  savePromotion(p: Partial<Promotion> & { salon_id: string; kind: PromoKind }): Promise<void>;
  deletePromotion(id: string): Promise<void>;
  /** Citas activas que usan cada cupón */
  couponUses(salonId: string): Promise<Record<string, number>>;
  saveHours(salonId: string, rows: Hours[]): Promise<void>;
  closures(salonId: string): Promise<Closure[]>;
  addClosure(salonId: string, startsAt: string, endsAt: string, reason: string): Promise<void>;
  deleteClosure(id: number): Promise<void>;
  saveSalon(id: string, patch: Partial<Salon>): Promise<void>;
  salonNotices(salonId: string): Promise<Notice[]>;
  salonMarkRead(salonId: string): Promise<void>;
  watch(salonId: string, cb: () => void): () => void;
}
