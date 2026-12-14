export type Salon = {
  id: string;
  slug: string;
  name: string;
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
};

export type Hours = { id?: number; salon_id: string; weekday: number; opens: string; closes: string };
export type Closure = { id: number; salon_id: string; starts_at: string; ends_at: string; reason: string | null };

export type Status = 'confirmed' | 'change_pending' | 'rejected' | 'cancelled' | 'done' | 'no_show';

export type ApptService = { service_id: string | null; name: string; minutes: number; price_cents: number; position: number };

export type Appointment = {
  id: string;
  salon_id: string;
  client_id: string;
  starts_at: string;
  ends_at: string;
  minutes: number;
  price_cents: number;
  status: Status;
  changed_by_salon: boolean;
  prev_starts_at: string | null;
  note: string | null;
  reject_reason: string | null;
  created_by: 'client' | 'salon';
  created_at: string;
  services: ApptService[];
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
  // peluquería
  salon(slug: string): Promise<Salon>;
  services(salonId: string, all?: boolean): Promise<Service[]>;
  hours(salonId: string): Promise<Hours[]>;
  isAdmin(salonId: string): Promise<boolean>;
  // clienta
  slots(salonId: string, serviceIds: string[], from: string, days: number, exclude?: string | null): Promise<string[]>;
  book(salonId: string, serviceIds: string[], start: string, note: string): Promise<string>;
  reschedule(id: string, serviceIds: string[], start: string, note: string): Promise<void>;
  cancel(id: string): Promise<void>;
  acceptChange(id: string): Promise<void>;
  myAppointments(salonId: string): Promise<Appointment[]>;
  myNotices(): Promise<Notice[]>;
  markNoticesRead(): Promise<void>;
  // peluquera
  agenda(salonId: string, from: string, to: string): Promise<Appointment[]>;
  salonChange(id: string, start: string, serviceIds: string[] | null): Promise<void>;
  salonReject(id: string, reason: string): Promise<void>;
  salonDelete(id: string, reason: string): Promise<void>;
  salonAppointment(id: string): Promise<Appointment | null>;
  salonSetStatus(id: string, status: 'done' | 'no_show' | 'confirmed'): Promise<void>;
  salonCreate(salonId: string, who: NewClient, serviceIds: string[], start: string, note: string): Promise<string>;
  clients(salonId: string): Promise<Client[]>;
  updateClient(id: string, patch: Partial<Pick<Client, 'name' | 'phone' | 'private_notes'>>): Promise<void>;
  clientAppointments(clientId: string): Promise<Appointment[]>;
  saveService(s: Partial<Service> & { salon_id: string }): Promise<void>;
  deleteService(id: string): Promise<void>;
  saveHours(salonId: string, rows: Hours[]): Promise<void>;
  closures(salonId: string): Promise<Closure[]>;
  addClosure(salonId: string, startsAt: string, endsAt: string, reason: string): Promise<void>;
  deleteClosure(id: number): Promise<void>;
  saveSalon(id: string, patch: Partial<Salon>): Promise<void>;
  salonNotices(salonId: string): Promise<Notice[]>;
  salonMarkRead(salonId: string): Promise<void>;
  watch(salonId: string, cb: () => void): () => void;
}
