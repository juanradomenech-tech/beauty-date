import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { diaNum, diaSemanaCorto, hora, hoy, mesDe, parts, sumaDias, TZ } from '../lib/format';
import { useSession } from '../lib/session';
import { shareIcs } from '../lib/native';
import { imagenServicio } from '../lib/ilustraciones';

/** «GLAM DATE» y debajo la peluquería elegida (si se pasa onSub, tocarla abre el cambio de peluquería) */
export function Logo({ to = '/', sub, onSub }: { to?: string; sub?: string; onSub?: () => void }) {
  const { salon } = useSession();
  const text = sub ?? (salon ? `${salon.name} · ${salon.kind}` : 'Reserva en tu centro de belleza');
  return (
    <div className="logo">
      <Link to={to} className="logo-w" aria-label="Glam Date, inicio"><p className="w">GLAM<span>DATE</span></p></Link>
      {onSub
        ? <button type="button" className="ey s logo-sub" onClick={onSub} aria-label={`${text}. Cambiar de centro`}><span className="logo-t">{text}</span><span aria-hidden>▾</span></button>
        : <p className="ey s">{text}</p>}
    </div>
  );
}

const PATHS: Record<string, string> = {
  Corte: 'M3.5 7a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0M3.5 17a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0M8 8.5L20 16M8 15.5L20 8',
  Color: 'M12 3c3 4 6 7.5 6 11a6 6 0 0 1-12 0c0-3.5 3-7 6-11z',
  Peinado: 'M4 9h16v3H4zM6 12v6M9 12v6M12 12v6M15 12v6M18 12v6',
  Tratamiento: 'M12 3v4M12 17v4M3 12h4M17 12h4M12 8l1.5 2.5L16 12l-2.5 1.5L12 16l-1.5-2.5L8 12l2.5-1.5z',
  _: 'M12 4l2 5 5 .5-4 3.5 1.2 5L12 15.5 7.8 18l1.2-5-4-3.5L10 9z',
  Producto: 'M10 2.5h4v3h-4zM9.5 5.5h5l1.5 3v12a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1v-12zM7 12h10',
  Promo: 'M3 12V4h8l10 10-8 8zM7.5 8a.5.5 0 1 0 1 0a.5.5 0 1 0 -1 0',
};
const TILES: Record<string, string> = { Corte: '#F3EAE5', Color: '#EFE6EC', Peinado: '#E9EDEE', Tratamiento: '#EDEFE6' };
const EXTRA = ['#F1ECE4', '#ECE8F0', '#E8EEEA'];
export const tileColor = (cat: string) => TILES[cat] ?? EXTRA[[...cat].reduce((a, c) => a + c.charCodeAt(0), 0) % EXTRA.length];

export function CatIcon({ cat, size = 40, stroke = 1 }: { cat: string; size?: number; stroke?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[cat] ?? PATHS._} />
    </svg>
  );
}

/** Imagen de un servicio en su tarjeta: la ilustración de la app, la foto del centro o, si no tiene, el icono de su categoría */
export function ServiceArt({ image, cat, size = 40 }: { image?: string | null; cat: string; size?: number }) {
  const src = imagenServicio(image);
  if (!src) return <CatIcon cat={cat} size={size} />;
  return <img src={src} alt="" className={'svcimg' + (image!.startsWith('ilu:') ? ' ilu' : '')} loading="lazy" />;
}

/** Corazón para guardar en favoritos (esquina de la tarjeta) */
export function FavButton({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" className={'fav' + (on ? ' on' : '')} aria-pressed={on} aria-label={on ? `Quitar ${label} de favoritos` : `Guardar ${label} en favoritos`}
      onClick={(e) => { e.stopPropagation(); onClick(); }}>
      <Icon n="heart" size={18} />
    </button>
  );
}

/** − 2 + (unidades de un producto) */
export function Stepper({ value, onChange, label, max = 10, small }: { value: number; onChange: (n: number) => void; label: string; max?: number; small?: boolean }) {
  return (
    <div className={'stepper' + (small ? ' sm' : '')} role="group" aria-label={`Unidades de ${label}`}>
      <button type="button" onClick={() => onChange(value - 1)} aria-label={value === 1 ? `Quitar ${label}` : `Una menos de ${label}`}>−</button>
      <span aria-live="polite">{value}</span>
      <button type="button" onClick={() => onChange(value + 1)} disabled={value >= max} aria-label={`Una más de ${label}`}>+</button>
    </div>
  );
}

const I: Record<string, ReactNode> = {
  home: <path d="M4 11l8-7 8 7v9H4z" />,
  scissors: <path d={PATHS.Corte} />,
  tag: <path d={PATHS.Promo} />,
  bottle: <path d={PATHS.Producto} />,
  cal: <><rect x="4" y="5" width="16" height="15" rx="1" /><path d="M4 10h16M9 3v4M15 3v4" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4.5-6 8-6s7 2 8 6" /></>,
  bell: <><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20a2 2 0 0 0 4 0" /></>,
  back: <path d="M15 5l-7 7 7 7" />,
  next: <path d="M9 5l7 7-7 7" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  phone: <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z" />,
  plus: <path d="M12 5v14M5 12h14" />,
  list: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />,
  grid: <path d="M4 4h16v16H4zM4 10h16M4 16h16M10 4v16" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  heart: <path d="M12 20.5l-1.4-1.3C5.4 14.6 2 11.6 2 7.9 2 5 4.3 2.8 7.2 2.8c1.7 0 3.6.8 4.8 2.2 1.2-1.4 3.1-2.2 4.8-2.2C19.7 2.8 22 5 22 7.9c0 3.7-3.4 6.7-8.6 11.3z" />,
  panel: <><rect x="4" y="4" width="7" height="7" rx="1" /><rect x="13" y="4" width="7" height="7" rx="1" /><rect x="4" y="13" width="7" height="7" rx="1" /><rect x="13" y="13" width="7" height="7" rx="1" /></>,
};
export function Icon({ n, size = 22, stroke = 1.4 }: { n: keyof typeof I | string; size?: number; stroke?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{I[n]}</svg>;
}

export const Spinner = () => <div className="spinner" role="status" aria-label="Cargando" />;

// ───────── avisos cortos ─────────
type ToastCtx = (msg: string, err?: boolean) => void;
const TCtx = createContext<ToastCtx>(() => {});
export const useToast = () => useContext(TCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [t, setT] = useState<{ msg: string; err: boolean; k: number } | null>(null);
  const show = useCallback<ToastCtx>((msg, err = false) => setT({ msg, err, k: Date.now() }), []);
  useEffect(() => { if (!t) return; const id = setTimeout(() => setT(null), t.err ? 5000 : 3500); return () => clearTimeout(id); }, [t]);
  return (
    <TCtx.Provider value={show}>
      {children}
      {t && <div key={t.k} className={'toast' + (t.err ? ' err' : '')} role={t.err ? 'alert' : 'status'}>{t.msg}</div>}
    </TCtx.Provider>
  );
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="sheetbg" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="row between">
          <h2 className="sf" style={{ fontSize: 26 }}>{title}</h2>
          <button className="iconbtn" onClick={onClose} aria-label="Cerrar"><Icon n="close" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Selector de día y hora a partir de una lista de huecos libres */
export function SlotPicker({ slots, value, onChange, from, days, tz = TZ }: {
  slots: string[]; value: string | null; onChange: (s: string) => void; from: string; days: number; tz?: string;
}) {
  const byDay = new Map<string, string[]>();
  for (const s of slots) { const d = parts(s, tz).date; byDay.set(d, [...(byDay.get(d) ?? []), s]); }
  const firstFree = [...byDay.keys()][0] ?? null;
  const [day, setDay] = useState<string | null>(value ? parts(value, tz).date : firstFree);
  useEffect(() => { if (!day || !byDay.has(day)) setDay(value ? parts(value, tz).date : firstFree); }, [slots.join()]); // eslint-disable-line
  const list = Array.from({ length: days }, (_, i) => sumaDias(from, i));
  const daySlots = day ? byDay.get(day) ?? [] : [];
  const man = daySlots.filter((s) => parts(s, tz).h < 15), tar = daySlots.filter((s) => parts(s, tz).h >= 15);
  const months = [...new Set(list.map(mesDe))];
  return (
    <div className="col gap16">
      <p className="ey">{months.join(' · ')}</p>
      <div className="days" role="listbox" aria-label="Día">
        {list.map((d) => {
          const has = byDay.has(d);
          return (
            <button key={d} role="option" aria-selected={d === day} className={'chip' + (!has ? ' off' : d === day ? ' on' : '')}
              disabled={!has} onClick={() => setDay(d)} aria-label={`${diaSemanaCorto(d)} ${diaNum(d)}${has ? '' : ', sin hueco'}`}>
              <span style={{ font: '500 10px var(--sans)', letterSpacing: '.14em' }}>{d === hoy(tz) ? 'HOY' : diaSemanaCorto(d)}</span>
              <span style={{ font: '400 22px var(--serif)' }}>{diaNum(d)}</span>
            </button>
          );
        })}
      </div>
      {!slots.length && <p className="muted">No hay huecos libres en estos días.</p>}
      {day && (
        <>
          {man.length > 0 && <><p className="ey">Mañana</p><div className="grid4">{man.map((s) => <button key={s} className={'chip' + (s === value ? ' on' : '')} onClick={() => onChange(s)}>{hora(s, tz)}</button>)}</div></>}
          {tar.length > 0 && <><p className="ey">Tarde</p><div className="grid4">{tar.map((s) => <button key={s} className={'chip' + (s === value ? ' on' : '')} onClick={() => onChange(s)}>{hora(s, tz)}</button>)}</div></>}
        </>
      )}
    </div>
  );
}

/** Archivo .ics para añadir la cita al calendario del móvil */
export async function downloadIcs(o: { start: string; minutes: number; title: string; where: string; desc: string }) {
  const f = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const s = new Date(o.start), e = new Date(s.getTime() + o.minutes * 60000);
  const esc = (t: string) => t.replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Glam Date//ES', 'BEGIN:VEVENT', `UID:${f(s)}-${Math.random().toString(36).slice(2)}@glamdate`,
    `DTSTAMP:${f(new Date())}`, `DTSTART:${f(s)}`, `DTEND:${f(e)}`, `SUMMARY:${esc(o.title)}`, `LOCATION:${esc(o.where)}`, `DESCRIPTION:${esc(o.desc)}`,
    'BEGIN:VALARM', 'TRIGGER:-PT2H', 'ACTION:DISPLAY', 'DESCRIPTION:Recordatorio de tu cita', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  if (await shareIcs(ics, 'cita.ics')) return;
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  const a = document.createElement('a');
  a.href = url; a.download = 'cita.ics'; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function DemoBar() {
  const { api } = useSession();
  if (!api.demo) return null;
  return <div className="demo-bar">Demostración: los datos son de ejemplo y se guardan solo en este navegador. Código SMS: 123456.</div>;
}
