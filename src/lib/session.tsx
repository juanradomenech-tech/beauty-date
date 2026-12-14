import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createDemoApi } from './demo';
import { createLiveApi } from './live';
import type { Api, Profile, Salon, Service } from './types';

const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY_ = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const SALON_SLUG = (import.meta.env.VITE_SALON_SLUG as string | undefined) || 'hg';

// Sin claves, o con ?demo en la dirección: modo demostración
const wantsDemo = typeof location !== 'undefined' && /[?&]demo\b/.test(location.search + location.hash);
export const api: Api = !URL_ || !KEY_ || wantsDemo ? createDemoApi() : createLiveApi(URL_, KEY_);

type Ctx = {
  api: Api;
  user: Profile | null;
  salon: Salon | null;
  services: Service[];
  isAdmin: boolean;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  reloadServices: () => Promise<void>;
};
const SessionCtx = createContext<Ctx>(null as unknown as Ctx);
export const useSession = () => useContext(SessionCtx);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Profile | null>(null);
  const [salon, setSalon] = useState<Salon | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const s = await api.salon(SALON_SLUG);
      const [u, svc] = await Promise.all([api.currentUser(), api.services(s.id)]);
      setSalon(s); setUser(u); setServices(svc);
      setIsAdmin(u ? await api.isAdmin(s.id) : false);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);
  const reloadServices = useCallback(async () => { if (salon) setServices(await api.services(salon.id)); }, [salon]);

  useEffect(() => { reload(); return api.onAuthChange(() => { reload(); }); }, [reload]);

  const value = useMemo(() => ({ api, user, salon, services, isAdmin, loading, error, reload, reloadServices }), [user, salon, services, isAdmin, loading, error, reload, reloadServices]);
  return <SessionCtx.Provider value={value}>{children}</SessionCtx.Provider>;
}

// ───────── reserva en curso (servicios elegidos, hueco, y si es un cambio de una cita) ─────────
type Booking = {
  selected: string[];
  toggle: (id: string) => void;
  setSelected: (ids: string[]) => void;
  start: string | null;
  setStart: (s: string | null) => void;
  note: string;
  setNote: (n: string) => void;
  rescheduleId: string | null;
  beginReschedule: (id: string, ids: string[], note: string | null) => void;
  reset: () => void;
};
const BookingCtx = createContext<Booking>(null as unknown as Booking);
export const useBooking = () => useContext(BookingCtx);

export function BookingProvider({ children }: { children: ReactNode }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [start, setStart] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [rescheduleId, setRescheduleId] = useState<string | null>(null);
  const value = useMemo<Booking>(() => ({
    selected, start, note, rescheduleId,
    toggle: (id) => { setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id])); setStart(null); },
    setSelected, setStart, setNote,
    beginReschedule: (id, ids, n) => { setRescheduleId(id); setSelected(ids); setStart(null); setNote(n ?? ''); },
    reset: () => { setSelected([]); setStart(null); setNote(''); setRescheduleId(null); },
  }), [selected, start, note, rescheduleId]);
  return <BookingCtx.Provider value={value}>{children}</BookingCtx.Provider>;
}
