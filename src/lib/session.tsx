import { createContext, useRef, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createDemoApi } from './demo';
import { createLiveApi } from './live';
import type { Api, CartProduct, Favorite, MySalon, Product, Profile, Promotion, Salon, Service } from './types';

const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY_ = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

// ───────── peluquería elegida (se recuerda en el dispositivo) ─────────
const STORE = 'bd-salon';
const LINK = 'bd-salon-enlace';
const readStored = () => { try { return localStorage.getItem(STORE); } catch { return null; } };
const writeStored = (slug: string | null) => { try { if (slug) localStorage.setItem(STORE, slug); else localStorage.removeItem(STORE); } catch { /* sin almacenamiento */ } };
/** Dirección pública de la web (también desde la app del iPhone, que no tiene una propia) */
export const WEB_URL = 'https://juanradomenech-tech.github.io/beauty-date/bd-7k2m9x/';
/** Enlace de una peluquería: lo comparte la peluquera (y es lo que lleva su QR) */
export const salonLink = (slug: string) => `${WEB_URL}#/p/${slug}`;
// Si se entra con el enlace de una peluquería (#/p/código o ?p=código), queda elegida
(function takeLink() {
  if (typeof location === 'undefined') return;
  const m = location.hash.match(/^#\/p\/([a-z0-9-]{2,40})\/?$/i);
  const q = new URLSearchParams(location.search).get('p');
  const slug = (m?.[1] ?? q ?? '').toLowerCase();
  // Se guarda aparte: si el enlace no lleva a ninguna peluquería disponible, se sigue con la que tenía elegida
  if (/^[a-z0-9-]{2,40}$/.test(slug)) { try { sessionStorage.setItem(LINK, slug); } catch { /* sin almacenamiento */ } }
  if (m) history.replaceState(null, '', location.pathname + location.search + '#/');
})();

// Sin claves, o con ?demo en la dirección: modo demostración
const wantsDemo = typeof location !== 'undefined' && /[?&]demo\b/.test(location.search + location.hash);
export const api: Api = !URL_ || !KEY_ || wantsDemo ? createDemoApi() : createLiveApi(URL_, KEY_);

type Ctx = {
  api: Api;
  user: Profile | null;
  salon: Salon | null;
  /** Peluquerías de la clienta (y las que administra) */
  mySalons: MySalon[];
  /** Cambia de peluquería (la añade a su lista si no estaba) */
  chooseSalon: (slug: string) => Promise<void>;
  /** El enlace con el que entró no lleva a ninguna peluquería disponible */
  missing: string | null;
  isPlatformAdmin: boolean;
  services: Service[];
  products: Product[];
  promotions: Promotion[];
  favorites: Favorite[];
  isFav: (kind: 's' | 'p', id: string) => boolean;
  toggleFav: (kind: 's' | 'p', id: string) => Promise<void>;
  isAdmin: boolean;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  reloadServices: () => Promise<void>;
  reloadCatalog: () => Promise<void>;
};
const SessionCtx = createContext<Ctx>(null as unknown as Ctx);
export const useSession = () => useContext(SessionCtx);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Profile | null>(null);
  const [salon, setSalon] = useState<Salon | null>(null);
  const [mySalons, setMySalons] = useState<MySalon[]>([]);
  const [missing, setMissing] = useState<string | null>(null);
  const [isPlatformAdmin, setPlatform] = useState(false);
  const [services, setServices] = useState<Service[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [favorites, setFavorites] = useState<Favorite[]>([]);
  // Si la clienta toca un corazón mientras se carga la cuenta, la carga no debe pisar ese cambio
  const favVersion = useRef(0);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const v0 = favVersion.current;
    try {
      const u = await api.currentUser();
      let list = u ? await api.mySalons() : [];
      // 1) la elegida en este dispositivo (o la del enlace); 2) si no, una de su lista (primero la que administra)
      let s: Salon | null = null;
      // El enlace con el que entró (si lleva a una peluquería disponible, queda elegida)
      let link: string | null = null;
      try { link = sessionStorage.getItem(LINK); } catch { /* nada */ }
      if (link) {
        try { s = await api.salon(link); writeStored(link); setMissing(null); } catch (e) {
          if (!/no encontrad[ao]/i.test((e as Error).message)) throw e;
          setMissing(link);
        }
        try { sessionStorage.removeItem(LINK); } catch { /* nada */ }
      }
      const stored = readStored();
      if (!s && stored) {
        try { s = await api.salon(stored); } catch (e) {
          if (!/no encontrad[ao]/i.test((e as Error).message)) throw e;
          writeStored(null); setMissing(stored);
        }
      }
      if (!s && u && list.length) {
        const pick = list.find((x) => x.is_admin) ?? list[0];
        s = await api.salon(pick.slug); writeStored(pick.slug);
      }
      // Entró con el enlace de una peluquería nueva para ella: se añade a su lista
      if (s && u && s.status === 'active' && !list.some((x) => x.id === s!.id)) { await api.addSalon(s.id); list = await api.mySalons(); }
      setUser(u); setMySalons(list); setSalon(s);
      setPlatform(u ? await api.isPlatformAdmin() : false);
      if (s) {
        setServices(await api.services(s.id));
        setIsAdmin(u ? await api.isAdmin(s.id) : false);
      } else { setServices([]); setIsAdmin(false); }
      // Productos y promociones solo con sesión (sin sesión no se ven)
      if (u && s) { const [pr, pm, fv] = await Promise.all([api.products(s.id), api.promotions(s.id), api.favorites(s.id)]); setProducts(pr); setPromotions(pm); if (favVersion.current === v0) setFavorites(fv); }
      else { setProducts([]); setPromotions([]); setFavorites([]); }
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);
  const chooseSalon = useCallback(async (slug: string) => { writeStored(slug); setMissing(null); await reload(); }, [reload]);
  const reloadServices = useCallback(async () => { if (salon) setServices(await api.services(salon.id)); }, [salon]);
  const reloadCatalog = useCallback(async () => {
    if (!salon) return;
    const [svc, pr, pm] = await Promise.all([api.services(salon.id), api.products(salon.id), api.promotions(salon.id)]);
    setServices(svc); setProducts(pr); setPromotions(pm);
  }, [salon]);

  useEffect(() => { reload(); return api.onAuthChange(() => { reload(); }); }, [reload]);

  const isFav = useCallback((kind: 's' | 'p', id: string) => favorites.some((f) => (kind === 's' ? f.service_id === id : f.product_id === id)), [favorites]);
  // Se marca al momento y se guarda detrás; si falla, se deshace
  const toggleFav = useCallback(async (kind: 's' | 'p', id: string) => {
    if (!salon) return;
    const on = !isFav(kind, id);
    const same = (f: Favorite) => (kind === 's' ? f.service_id === id : f.product_id === id);
    const before = favorites;
    favVersion.current++;
    setFavorites(on ? [{ service_id: kind === 's' ? id : null, product_id: kind === 'p' ? id : null }, ...favorites] : favorites.filter((f) => !same(f)));
    try { await api.setFavorite(salon.id, kind, id, on); } catch (e) { setFavorites(before); throw e; }
  }, [salon, favorites, isFav]);
  const value = useMemo(() => ({ api, user, salon, mySalons, chooseSalon, missing, isPlatformAdmin, services, products, promotions, favorites, isFav, toggleFav, isAdmin, loading, error, reload, reloadServices, reloadCatalog }),
    [user, salon, mySalons, chooseSalon, missing, isPlatformAdmin, services, products, promotions, favorites, isFav, toggleFav, isAdmin, loading, error, reload, reloadServices, reloadCatalog]);
  return <SessionCtx.Provider value={value}>{children}</SessionCtx.Provider>;
}

// ───────── reserva en curso (servicios elegidos, hueco, y si es un cambio de una cita) ─────────
type Booking = {
  selected: string[];
  /** Productos de la cesta (se pagan en la peluquería) */
  products: CartProduct[];
  setQty: (id: string, qty: number) => void;
  /** Cupón aplicado (ya comprobado) */
  code: string | null;
  setCode: (c: string | null) => void;
  toggle: (id: string) => void;
  setSelected: (ids: string[]) => void;
  start: string | null;
  setStart: (s: string | null) => void;
  note: string;
  setNote: (n: string) => void;
  rescheduleId: string | null;
  beginReschedule: (id: string, ids: string[], note: string | null, products?: CartProduct[], code?: string | null) => void;
  reset: () => void;
};
const BookingCtx = createContext<Booking>(null as unknown as Booking);
export const useBooking = () => useContext(BookingCtx);

export function BookingProvider({ children }: { children: ReactNode }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [start, setStart] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [rescheduleId, setRescheduleId] = useState<string | null>(null);
  const [products, setProducts] = useState<CartProduct[]>([]);
  const [code, setCode] = useState<string | null>(null);
  // La reserva en curso es de una peluquería: al cambiar de peluquería empieza de cero
  const salonId = useContext(SessionCtx)?.salon?.id ?? null;
  useEffect(() => { setSelected([]); setStart(null); setNote(''); setRescheduleId(null); setProducts([]); setCode(null); }, [salonId]);
  const value = useMemo<Booking>(() => ({
    selected, start, note, rescheduleId, products, code, setCode,
    setQty: (id, qty) => setProducts((ps) => {
      const q = Math.max(0, Math.min(10, qty));
      if (!q) return ps.filter((p) => p.id !== id);
      return ps.some((p) => p.id === id) ? ps.map((p) => (p.id === id ? { ...p, qty: q } : p)) : [...ps, { id, qty: q }];
    }),
    toggle: (id) => { setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id])); setStart(null); },
    setSelected, setStart, setNote,
    beginReschedule: (id, ids, n, prods, c) => { setRescheduleId(id); setSelected(ids); setStart(null); setNote(n ?? ''); setProducts(prods ?? []); setCode(c ?? null); },
    reset: () => { setSelected([]); setStart(null); setNote(''); setRescheduleId(null); setProducts([]); setCode(null); },
  }), [selected, start, note, rescheduleId, products, code]);
  return <BookingCtx.Provider value={value}>{children}</BookingCtx.Provider>;
}
