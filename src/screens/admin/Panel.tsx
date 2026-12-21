import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import { diaHora, duracion, duracionCorta, ESTADO, euros, fechaLarga, hora, hoy, instante, isoDow, parts, SENAL, sumaDias, telefonoBonito, telefonoE164 } from '../../lib/format';
import { salonLink, useSession } from '../../lib/session';
import { abrirFuera, isNative, shareLink } from '../../lib/native';
import { comprar, EULA, gestionar, precios, puedeComprar, restaurar } from '../../lib/compras';
import { PLAN_ANUAL, PLAN_MENSUAL, PLANES, periodoDe } from '../../lib/planes';
import { TIPOS as TIPOS_SALON } from '../client/Salones';
import QRCode from 'qrcode';
import type { Appointment, Billing, CartProduct, Payments, Client, Closure, Hours, Notice, Product, PromoItem, PromoKind, Promotion, Service } from '../../lib/types';
import { cotizar, conPrecio, fechasPromo, normalizaCodigo, resumenPromo } from '../../lib/precios';
import { CatIcon, DemoBar, Icon, Logo, ServiceArt, Sheet, SlotPicker, Spinner, Stepper, tileColor, useToast } from '../../components/ui';
import { ILUSTRACIONES, iluServicio } from '../../lib/ilustraciones';
import { reducirFoto } from '../../lib/foto';
import { textoCita } from '../client/Client';

type PanelCtx = { openNew: (date?: string) => void; tick: number };
const usePanel = () => useOutletContext<PanelCtx>();
const ACTIVE = ['confirmed', 'change_pending', 'done', 'no_show'];

export function PanelLayout() {
  const { api, salon, isAdmin, user } = useSession();
  const [notices, setNotices] = useState<Notice[]>([]);
  const [newFor, setNewFor] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [menu, setMenu] = useState(false);
  const loc = useLocation();
  const loadN = useCallback(() => { if (salon) api.salonNotices(salon.id).then(setNotices).catch(() => {}); }, [api, salon]);
  useEffect(() => { loadN(); if (!salon) return; return api.watch(salon.id, () => { loadN(); setTick((t) => t + 1); }); }, [api, salon, loadN]);
  // Suscripción: aviso arriba si se acaba el periodo gratis o si ha vencido
  const [billing, setBilling] = useState<Billing | null>(null);
  useEffect(() => { if (salon && isAdmin) api.billing(salon.id).then(setBilling).catch(() => setBilling(null)); }, [api, salon, isAdmin, loc.pathname]);
  const aviso = avisoSuscripcion(billing);
  if (!salon) return <Spinner />;
  if (!isAdmin) {
    return (
      <div className="app pad col gap16" style={{ paddingTop: 60 }}>
        <h1 className="sf" style={{ fontSize: 32 }}>Panel del centro</h1>
        <p className="muted">{user ? 'Tu cuenta no tiene acceso al panel de este centro. Si es el tuyo y no la ves, escribe a Glam Date.' : 'Entra con tu móvil para abrir el panel.'}</p>
        <Link to="/" className="btn">Ir a la app</Link>
      </div>
    );
  }
  const unread = notices.filter((n) => !n.read_at).length;
  const SECC: Record<string, string> = { '': 'Agenda', avisos: 'Avisos', clientas: 'Clientas', servicios: 'Servicios', productos: 'Productos', promociones: 'Promociones', horario: 'Horario', resumen: 'Resumen', ajustes: 'Ajustes' };
  const actual = SECC[loc.pathname.replace(/^\/panel\/?/, '').split('/')[0]] ?? 'Agenda';
  return (
    <div className="panel">
      <DemoBar />
      <header className="ptop">
        <Logo to="/panel" sub={`${salon.name} · Panel`} />
        <div className="row">
          <Link to="/" className="btn3">Ver la app</Link>
          <button className="btn sm hide-movil" onClick={() => setNewFor(hoy(salon.timezone))}><Icon n="plus" size={16} />Nueva cita</button>
        </div>
      </header>
      <div className="pbody">
        {/* En el móvil, las secciones se abren con este botón (así la agenda empieza arriba) */}
        <button className="pnav-toggle" aria-expanded={menu} aria-controls="secciones" onClick={() => setMenu(!menu)}>
          <span className="row gap8" style={{ alignItems: 'center' }}><Icon n="menu" size={18} />{actual}{unread > 0 && actual !== 'Avisos' && <span className="tag change_pending">{unread} {unread === 1 ? 'aviso' : 'avisos'}</span>}</span>
          <span aria-hidden>{menu ? '▴' : '▾'}</span>
        </button>
        <nav id="secciones" className={'pnav' + (menu ? ' open' : '')} aria-label="Secciones" onClick={() => setMenu(false)}>
          <NavLink to="/panel" end>Agenda</NavLink>
          <NavLink to="/panel/avisos">Avisos{unread > 0 && <span className="tag change_pending" style={{ marginLeft: 8 }}>{unread}</span>}</NavLink>
          <NavLink to="/panel/clientas">Clientas</NavLink>
          <NavLink to="/panel/servicios">Servicios</NavLink>
          <NavLink to="/panel/productos">Productos</NavLink>
          <NavLink to="/panel/promociones">Promociones</NavLink>
          <NavLink to="/panel/horario">Horario</NavLink>
          <NavLink to="/panel/resumen">Resumen</NavLink>
          <NavLink to="/panel/ajustes">Ajustes</NavLink>
        </nav>
        <main className="pmain">
          {salon.status === 'pending' && <div className="salonbanner" role="status"><b>Tu centro está pendiente de aprobación.</b> Ya puedes preparar servicios, horario y productos; las clientas lo verán y podrán reservar cuando Glam Date lo apruebe.</div>}
          {aviso && salon.status === 'active' && <div className={'salonbanner' + (aviso.fuerte ? ' fuerte' : '')} role="status">{aviso.texto} <Link to="/panel/ajustes#suscripcion">Ver mi suscripción</Link></div>}
          {salon.status === 'suspended' && <div className="salonbanner" role="status"><b>Tu centro está en pausa.</b> No sale en el buscador y las clientas no pueden reservar. Si es un error, escribe a Glam Date.</div>}
          <Outlet context={{ openNew: (d?: string) => setNewFor(d ?? hoy(salon.timezone)), tick } satisfies PanelCtx} />
        </main>
      </div>
      <button className="fab" aria-label="Nueva cita" onClick={() => setNewFor(hoy(salon.timezone))}><Icon n="plus" size={22} /></button>
      {newFor && <NewAppointment day={newFor} onClose={() => setNewFor(null)} onDone={() => { setNewFor(null); setTick((t) => t + 1); }} />}
    </div>
  );
}

// ───────── Agenda ─────────
type Vista = 'list' | 'grid';
const DIA1 = ['D', 'L', 'M', 'X', 'J', 'V', 'S'];
const useMovil = () => {
  const q = '(max-width: 760px)';
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => { const mq = window.matchMedia(q); const f = () => setM(mq.matches); mq.addEventListener('change', f); return () => mq.removeEventListener('change', f); }, []);
  return m;
};

export function Agenda() {
  const { api, salon } = useSession();
  const { tick, openNew } = usePanel();
  const [params, setParams] = useSearchParams();
  const tz = salon!.timezone;
  const movil = useMovil();
  // Dos vistas: Lista (desde el día elegido, 30 días, agrupada por días) y Planilla (en el móvil, el día elegido; en el ordenador, la semana)
  const [vista, setVistaRaw] = useState<Vista>(() => { try { return localStorage.getItem('bd-agenda-vista') === 'grid' ? 'grid' : 'list'; } catch { return 'list'; } });
  const setVista = (v: Vista) => { setVistaRaw(v); try { localStorage.setItem('bd-agenda-vista', v); } catch { /* sin almacenamiento */ } };
  const [day, setDay] = useState(hoy(tz));
  const [list, setList] = useState<Appointment[] | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [hours, setHours] = useState<Hours[]>([]);
  const [closures, setClosures] = useState<Closure[]>([]);
  useEffect(() => { Promise.all([api.hours(salon!.id), api.closures(salon!.id)]).then(([h, c]) => { setHours(h); setClosures(c); }).catch(() => {}); }, [api, salon, tick]);
  const today = hoy(tz);
  const monday = sumaDias(day, 1 - isoDow(day));
  const week = Array.from({ length: 7 }, (_, i) => sumaDias(monday, i));
  const from = monday;
  const to = sumaDias(day, 30) > sumaDias(monday, 7) ? sumaDias(day, 30) : sumaDias(monday, 7);
  const load = useCallback(async () => {
    setList(await api.agenda(salon!.id, instante(from, '00:00', tz), instante(to, '00:00', tz)));
  }, [api, salon, from, to, tz]);
  useEffect(() => { load(); }, [load, tick]);
  // Abrir una cita concreta (desde un aviso): ?cita=<id>
  useEffect(() => {
    const id = params.get('cita');
    if (!id) return;
    api.salonAppointment(id).then((a) => {
      if (a) {
        // En la lista solo se mueve si la cita queda fuera de los 30 días que se ven (así no desaparecen las de antes)
        const d = parts(a.starts_at, tz).date;
        if (vista === 'grid' || d < day || d >= sumaDias(day, 30)) setDay(d);
        setShowAll(true); setSel(a.id);
      }
      setParams({}, { replace: true });
    });
  }, [params]); // eslint-disable-line
  const dateOf = (a: Appointment) => parts(a.starts_at, tz).date;
  const visible = (list ?? []).filter((a) => showAll || ACTIVE.includes(a.status) || a.id === sel);
  const activeOn = (d: string) => (list ?? []).filter((a) => dateOf(a) === d && ACTIVE.includes(a.status)).length;
  const selected = list?.find((a) => a.id === sel) ?? null;
  // Lista: desde el día elegido, 30 días
  const listDays = [...new Set(visible.filter((a) => dateOf(a) >= day && dateOf(a) < sumaDias(day, 30)).map(dateOf))].sort();
  const gridDays = movil ? [day] : week.filter((d) => hours.some((h) => h.weekday === isoDow(d)) || visible.some((a) => dateOf(a) === d));
  const inRange = (a: Appointment) => (vista === 'grid' ? gridDays.includes(dateOf(a)) : dateOf(a) >= day && dateOf(a) < sumaDias(day, 30));
  const hidden = (list ?? []).filter((a) => inRange(a) && !ACTIVE.includes(a.status)).length;
  const counted = (list ?? []).filter((a) => inRange(a) && ACTIVE.includes(a.status));
  const total = counted.filter((a) => a.status !== 'no_show').reduce((x, a) => x + a.price_cents, 0);
  const wide = !movil && typeof window !== 'undefined' && window.innerWidth >= 1000;
  const sub = vista === 'grid' && !movil ? `Semana del ${+monday.slice(8)} al ${+sumaDias(monday, 6).slice(8)}` : vista === 'grid' ? (day === today ? 'Hoy' : fechaLarga(day)) : day === today ? 'Desde hoy, 30 días' : `Desde el ${fechaLarga(day).toLowerCase()}, 30 días`;
  // Deslizar en la planilla del móvil: día anterior o siguiente
  const [touchX, setTouchX] = useState<number | null>(null);
  const swipe = {
    onTouchStart: (e: React.TouchEvent) => setTouchX(e.touches[0].clientX),
    onTouchEnd: (e: React.TouchEvent) => {
      if (touchX == null) return;
      const dx = e.changedTouches[0].clientX - touchX;
      if (Math.abs(dx) > 70) setDay(sumaDias(day, dx < 0 ? 1 : -1));
      setTouchX(null);
    },
  };
  return (
    <>
      <div className="ag-head">
        <div className="grow">
          <h1 className="sf" style={{ fontSize: movil ? 28 : 34, lineHeight: 1.05 }}>Agenda</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>{sub} · {counted.length} {counted.length === 1 ? 'cita' : 'citas'} · {euros(total)}</p>
        </div>
        <div className="seg" role="tablist" aria-label="Vista de la agenda">
          <button role="tab" aria-selected={vista === 'list'} className={vista === 'list' ? 'on' : ''} onClick={() => setVista('list')}><Icon n="list" size={16} />Lista</button>
          <button role="tab" aria-selected={vista === 'grid'} className={vista === 'grid' ? 'on' : ''} onClick={() => setVista('grid')}><Icon n="grid" size={16} />Planilla</button>
        </div>
      </div>

      {/* Tira de la semana: toca un día; con ‹ › cambias de semana */}
      <div className="wk" aria-label="Elegir día">
        <button className="wk-arrow" aria-label="Semana anterior" onClick={() => setDay(sumaDias(day, -7))}>‹</button>
        <div className="wk-days">
          {week.map((d) => {
            const n = activeOn(d);
            const closedDay = !hours.some((h) => h.weekday === isoDow(d));
            return (
              <button key={d} className={'wk-day' + (d === day ? ' on' : '') + (d === today ? ' hoy' : '') + (closedDay ? ' off' : '')} aria-pressed={d === day}
                aria-label={`${fechaLarga(d)}${d === today ? ' (hoy)' : ''}, ${n} ${n === 1 ? 'cita' : 'citas'}`} onClick={() => setDay(d)}>
                <span className="wk-l">{DIA1[new Date(d + 'T12:00:00Z').getUTCDay()]}</span>
                <span className="wk-n">{+d.slice(8)}</span>
                <span className="wk-c">{n > 0 ? n : ''}</span>
              </button>
            );
          })}
        </div>
        <button className="wk-arrow" aria-label="Semana siguiente" onClick={() => setDay(sumaDias(day, 7))}>›</button>
      </div>
      <div className="row between" style={{ marginTop: -6 }}>
        <span className="small soft">{MES_ANO(day)}</span>
        <span className="row gap8">
          {day !== today && <button className="btn3" style={{ minHeight: 32 }} onClick={() => setDay(today)}>Hoy</button>}
          <label className="btn3" style={{ minHeight: 32, cursor: 'pointer', position: 'relative' }}>Ir a fecha
            <input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} style={{ position: 'absolute', inset: 0, opacity: 0 }} aria-label="Ir a una fecha" />
          </label>
        </span>
      </div>

      {list === null ? <Spinner /> : vista === 'grid' ? (
        <>
          <div {...(movil ? swipe : {})}>
            <Planilla days={gridDays} list={visible} hours={hours} closures={closures} tz={tz} sel={sel} onSel={setSel} onNew={openNew} one={movil} />
          </div>
          <div className="row wrap between" style={{ gap: 12 }}>
            <div className="row wrap gap12 small soft" aria-label="Leyenda">
              <span className="row gap4" style={{ alignItems: 'center' }}><i className="lg confirmed" />Confirmada</span>
              <span className="row gap4" style={{ alignItems: 'center' }}><i className="lg change_pending" />Cambio pendiente</span>
              <span className="row gap4" style={{ alignItems: 'center' }}><i className="lg done" />Atendida</span>
              <span className="row gap4" style={{ alignItems: 'center' }}><i className="lg cerrado" />Cerrado</span>
            </div>
            {hidden > 0 && <button className="btn3" onClick={() => setShowAll(!showAll)}>{showAll ? 'Ocultar' : 'Ver'} canceladas ({hidden})</button>}
          </div>
          {movil && <p className="small soft" style={{ margin: 0, textAlign: 'center' }}>Desliza a los lados para cambiar de día · toca un hueco para crear una cita</p>}
          {selected && <Sheet title={selected.client?.name ?? 'Cita'} onClose={() => setSel(null)}><Detail a={selected} onChanged={load} onDeleted={() => { setSel(null); load(); }} /></Sheet>}
        </>
      ) : (
        <div className="row wrap" style={{ alignItems: 'flex-start', gap: 18 }}>
          <div className="col gap16" style={{ flex: '1 1 380px', minWidth: 0 }}>
            {!listDays.length && <div className="card"><p className="muted" style={{ margin: 0 }}>No hay citas en estos 30 días.</p></div>}
            {listDays.map((d) => {
              const items = visible.filter((a) => dateOf(a) === d);
              return (
                <div key={d} className="col gap8">
                  <div className="row between"><p className="ey">{d === today ? 'Hoy · ' : ''}{fechaLarga(d)}</p><button className="btn3" style={{ minHeight: 32 }} onClick={() => openNew(d)}>+ cita</button></div>
                  {items.map((a) => (
                    <button key={a.id} className={'cita' + (a.id === sel ? ' on' : '') + (['rejected', 'cancelled'].includes(a.status) ? ' off' : '')} onClick={() => setSel(a.id)}>
                      <span className="t"><span style={{ display: 'block', font: '400 22px var(--serif)' }}>{hora(a.starts_at, tz)}</span><span className="small muted" style={{ whiteSpace: 'nowrap' }}>{duracionCorta(a.minutes)}</span></span>
                      <span className="grow" style={{ minWidth: 0 }}>
                        <span style={{ display: 'block', fontSize: 16, fontWeight: 500 }}>{a.client?.name ?? 'Clienta'}</span>
                        <span style={{ display: 'block', fontSize: 14, color: '#4a4340', marginTop: 2 }}>{textoCita(a)}</span>
                        {a.note && <span className="small soft" style={{ display: 'block', marginTop: 4 }}>«{a.note}»</span>}
                        {a.created_by === 'salon' && <span className="small soft" style={{ display: 'block', marginTop: 2 }}>Cita creada por ti</span>}
                      </span>
                      <span className="col gap8" style={{ alignItems: 'flex-end' }}><span style={{ fontWeight: 600 }}>{euros(a.price_cents)}</span>{a.deposit_cents && a.deposit_status && !['pending', 'expired'].includes(a.deposit_status) ? <span className="small earth" style={{ marginTop: -6, whiteSpace: 'nowrap', textAlign: 'right' }}>{a.deposit_status === 'paid' ? 'Señal' : SENAL[a.deposit_status]} {euros(a.deposit_cents)}{a.deposit_status === 'paid' && <span className="soft" style={{ display: 'block' }}>Queda {euros(Math.max(0, a.price_cents - a.deposit_cents))}</span>}</span> : null}<span className={'tag ' + a.status}>{ESTADO[a.status]}</span></span>
                    </button>
                  ))}
                </div>
              );
            })}
            {hidden > 0 && <button className="btn3" style={{ alignSelf: 'flex-start' }} onClick={() => setShowAll(!showAll)}>{showAll ? 'Ocultar' : 'Ver'} canceladas y rechazadas ({hidden})</button>}
          </div>
          {wide ? (
            <div className="card" style={{ flex: '1 1 320px', minWidth: 0, position: 'sticky', top: 90 }}>
              {selected ? <Detail a={selected} onChanged={load} onDeleted={() => { setSel(null); load(); }} /> : <p className="muted" style={{ margin: 0 }}>Toca una cita para verla, editarla, rechazarla o eliminarla.</p>}
            </div>
          ) : selected && (
            <Sheet title={selected.client?.name ?? 'Cita'} onClose={() => setSel(null)}><Detail a={selected} onChanged={load} onDeleted={() => { setSel(null); load(); }} /></Sheet>
          )}
        </div>
      )}
    </>
  );
}

const MESES_L = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MES_ANO = (d: string) => { const s = MESES_L[+d.slice(5, 7) - 1]; return s[0].toUpperCase() + s.slice(1) + ' de ' + d.slice(0, 4); };

// ───────── Planilla: la semana en una cuadrícula (días en columnas, horas en filas) ─────────
const PX = 1.3; // píxeles por minuto (78 px la hora)
const DIA3 = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const minutos = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);

function Planilla({ days, list, hours, closures, tz, sel, onSel, onNew, one }: {
  days: string[]; list: Appointment[]; hours: Hours[]; closures: Closure[]; tz: string; sel: string | null;
  onSel: (id: string) => void; onNew: (d: string) => void; one?: boolean;
}) {
  const today = hoy(tz);
  const local = (iso: string) => { const p = parts(iso, tz); return { date: p.date, m: p.h * 60 + p.min }; };
  const opens = hours.map((h) => minutos(h.opens)), closes = hours.map((h) => minutos(h.closes));
  const apS = list.map((a) => local(a.starts_at).m), apE = list.map((a) => local(a.starts_at).m + a.minutes);
  const start = Math.floor(Math.min(9 * 60, ...opens, ...apS) / 60) * 60;
  const end = Math.ceil(Math.max(20 * 60, ...closes, ...apE) / 60) * 60;
  const H = (end - start) * PX;
  const nowM = (() => { const p = parts(new Date(), tz); return p.h * 60 + p.min; })();
  // Huecos cerrados de un día: fuera del horario y los cierres (vacaciones, festivos)
  const closed = (d: string) => {
    const open = hours.filter((h) => h.weekday === isoDow(d)).map((h) => [minutos(h.opens), minutos(h.closes)] as const).sort((a, b) => a[0] - b[0]);
    const out: [number, number, string?][] = [];
    let t = start;
    for (const [o, c] of open) { if (o > t) out.push([t, o]); t = Math.max(t, c); }
    if (t < end) out.push([t, end]);
    for (const c of closures) {
      const a = local(c.starts_at), b = local(c.ends_at);
      if (a.date > d || b.date < d) continue;
      out.push([a.date < d ? start : Math.max(start, a.m), b.date > d ? end : Math.min(end, b.m), c.reason ?? 'Cerrado']);
    }
    return out;
  };
  if (!days.length) return <div className="card"><p className="muted" style={{ margin: 0 }}>Esta semana no abre ningún día.</p></div>;
  return (
    <div className={'planilla' + (one ? ' one' : '')} role="grid" aria-label={one ? 'Planilla del día' : 'Planilla de la semana'} style={{ ['--n' as string]: days.length } as React.CSSProperties}>
      <div className="pl-head" role="row">
        <span className="pl-corner" />
        {!one && days.map((d) => (
          <span key={d} role="columnheader" className={'pl-day' + (d === today ? ' hoy' : '')}>
            <b>{DIA3[new Date(d + 'T12:00:00Z').getUTCDay()]}</b> {+d.slice(8)}
            <span className="pl-count">{list.filter((a) => local(a.starts_at).date === d && ACTIVE.includes(a.status)).length || ''}</span>
          </span>
        ))}
      </div>
      <div className="pl-body" style={{ height: H }}>
        <div className="pl-hours">
          {Array.from({ length: (end - start) / 60 }, (_, i) => <span key={i} style={{ top: i * 60 * PX }}>{String(start / 60 + i).padStart(2, '0')}:00</span>)}
        </div>
        {days.map((d) => (
          <div key={d} className={'pl-col' + (d === today ? ' hoy' : '')} role="gridcell"
            onClick={(e) => { if (e.target === e.currentTarget) onNew(d); }} title="Toca un hueco vacío para crear una cita este día">
            {Array.from({ length: (end - start) / 60 }, (_, i) => <i key={i} className="pl-line" style={{ top: i * 60 * PX }} />)}
            {closed(d).map(([a, b, why], i) => b > a && (
              <span key={i} className="pl-closed" style={{ top: (a - start) * PX, height: (b - a) * PX }}>{why && (b - a) * PX > 30 ? why : ''}</span>
            ))}
            {d === today && nowM > start && nowM < end && <i className="pl-now" style={{ top: (nowM - start) * PX }} aria-hidden />}
            {list.filter((a) => local(a.starts_at).date === d).map((a) => {
              const m = local(a.starts_at).m;
              const h = Math.max(a.minutes * PX, 26);
              return (
                <button key={a.id} className={'pl-cita ' + a.status + (a.id === sel ? ' on' : '')} style={{ top: (m - start) * PX, height: h }}
                  onClick={() => onSel(a.id)} aria-label={`${hora(a.starts_at, tz)}, ${a.client?.name ?? 'Clienta'}, ${textoCita(a)}, ${ESTADO[a.status]}`}>
                  {h > 44 ? <>
                    <span className="pl-h">{hora(a.starts_at, tz)} – {hora(a.ends_at, tz)}</span>
                    <span className="pl-t">{a.client?.name ?? 'Clienta'}</span>
                  </> : <span className="pl-t">{hora(a.starts_at, tz)} · {a.client?.name ?? 'Clienta'}</span>}
                  {h > 64 && <span className="pl-s">{textoCita(a)}</span>}
                  {h > 96 && <span className="pl-p">{euros(a.price_cents)}{a.deposit_status === 'paid' && a.deposit_cents ? ` · señal ${euros(a.deposit_cents)}` : ''}{a.status === 'change_pending' ? ' · cambio pendiente' : ''}</span>}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function Detail({ a, onChanged, onDeleted }: { a: Appointment; onChanged: () => void; onDeleted: () => void }) {
  const { api, salon, services } = useSession();
  const toast = useToast();
  const [mode, setMode] = useState<null | 'change' | 'reject' | 'delete'>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const tz = salon!.timezone;
  const active = ['confirmed', 'change_pending'].includes(a.status);
  const name = a.client?.name?.split(' ')[0] ?? 'la clienta';
  const hasApp = !!a.client?.user_id;
  async function run(fn: () => Promise<void>, ok: string) {
    setBusy(true);
    try { await fn(); toast(ok); setMode(null); onChanged(); } catch (e) { toast((e as Error).message, true); } finally { setBusy(false); }
  }
  useEffect(() => { setMode(null); setReason(''); }, [a.id]);
  const phone = a.client?.phone?.replace(/\s/g, '');
  const futureActive = active && Date.parse(a.starts_at) > Date.now();
  return (
    <div className="col gap12">
      <p className="ey">Detalle</p>
      <p className="sf" style={{ fontSize: 28, lineHeight: 1.1 }}>{a.client?.name}</p>
      {phone && <p style={{ margin: 0, fontSize: 15 }}>{telefonoBonito(phone)} · <a href={`tel:${phone}`}>Llamar</a> · <a href={`https://wa.me/${phone.replace('+', '')}`} target="_blank" rel="noreferrer">WhatsApp</a></p>}
      {(a.client?.no_shows ?? 0) > 0 && <p className="small bad" style={{ margin: 0 }}>No se presentó {a.client!.no_shows} {a.client!.no_shows === 1 ? 'vez' : 'veces'}</p>}
      <p style={{ margin: 0, fontSize: 16 }}><b style={{ fontWeight: 600 }}>{diaHora(a.starts_at, tz)}</b> · {duracion(a.minutes)} · <b style={{ fontWeight: 600 }}>{euros(a.price_cents)}</b></p>
      <Desglose a={a} />
      <span className={'tag ' + a.status} style={{ alignSelf: 'flex-start' }}>{ESTADO[a.status]}{a.status === 'change_pending' ? ` (esperando a ${name})` : ''}</span>
      {a.prev_starts_at && <p className="small muted" style={{ margin: 0 }}>Hora anterior: {diaHora(a.prev_starts_at, tz)}</p>}
      {a.note && <div className="nudebox" style={{ padding: '10px 12px', fontSize: 14 }}><b style={{ fontWeight: 600 }}>Nota de la clienta:</b> {a.note}</div>}
      {a.reject_reason && <p className="small muted" style={{ margin: 0 }}>Motivo del rechazo: {a.reject_reason}</p>}
      {a.deposit_cents && a.deposit_status && a.deposit_status !== 'pending' && a.deposit_status !== 'expired' && (
        <p className="small" style={{ margin: 0 }}><b style={{ fontWeight: 600 }}>{SENAL[a.deposit_status]}: {euros(a.deposit_cents)}</b>
          {a.deposit_status === 'paid' ? ` · Queda por cobrar ${euros(Math.max(0, a.price_cents - a.deposit_cents))}.${active ? ' Si la rechazas o la eliminas, se le devuelve; si no viene, te la quedas.' : ''}` : ''}</p>
      )}
      {!hasApp && <p className="small soft" style={{ margin: 0 }}>Esta clienta no usa la app{phone ? ': los avisos le llegan por SMS.' : ' ni tiene móvil guardado: avísala tú.'}</p>}

      {mode === null && (
        <div className="row wrap" style={{ marginTop: 4 }}>
          {active && <button className="btn sm" onClick={() => setMode('change')}>Editar</button>}
          {active && <button className="btn2 sm" onClick={() => setMode('reject')}>Rechazar</button>}
          {active && <button className="btn2 sm" disabled={busy} onClick={() => run(() => api.salonSetStatus(a.id, 'done'), 'Marcada como atendida')}>Atendida</button>}
          {active && <button className="btn2 sm" disabled={busy} onClick={() => run(() => api.salonSetStatus(a.id, 'no_show'), `Apuntado en la ficha de ${name}`)}>No se presentó</button>}
          {['done', 'no_show'].includes(a.status) && <button className="btn2 sm" disabled={busy} onClick={() => run(() => api.salonSetStatus(a.id, 'confirmed'), 'Deshecho')}>Deshacer</button>}
          <button className="btn3" style={{ color: 'var(--bad)' }} onClick={() => setMode('delete')}>Eliminar</button>
        </div>
      )}
      {mode === 'delete' && (
        <div className="col gap8">
          <p style={{ margin: '4px 0 0', fontWeight: 500 }}>¿Eliminar esta cita? No se puede deshacer.</p>
          {futureActive && (hasApp || phone) && <>
            <label htmlFor="motivo-del" className="ey">Motivo (lo verá {name}, opcional)</label>
            <textarea id="motivo-del" className="box" maxLength={300} placeholder="Error al apuntarla" value={reason} onChange={(e) => setReason(e.target.value)} />
            <p className="small soft" style={{ margin: 0 }}>Le avisaremos de que la cita queda anulada.</p>
          </>}
          <div className="row wrap">
            <button className="btn sm danger" disabled={busy} onClick={async () => {
              setBusy(true);
              try { await api.salonDelete(a.id, reason); toast(futureActive && (hasApp || phone) ? `Cita eliminada. Hemos avisado a ${name}.` : 'Cita eliminada'); onDeleted(); }
              catch (e) { toast((e as Error).message, true); setBusy(false); }
            }}>Eliminar cita</button>
            <button className="btn2 sm" onClick={() => setMode(null)}>Volver</button>
          </div>
        </div>
      )}
      {mode === 'reject' && (
        <div className="col gap8">
          <label htmlFor="motivo" className="ey" style={{ marginTop: 4 }}>Motivo (lo verá {name})</label>
          <textarea id="motivo" className="box" maxLength={300} placeholder="Ese día cerramos antes por formación. ¡Perdona!" value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="row wrap">
            <button className="btn sm danger" disabled={busy} onClick={() => run(() => api.salonReject(a.id, reason), `Cita rechazada. ${hasApp || phone ? `Hemos avisado a ${name}.` : ''}`)}>Rechazar{hasApp || phone ? ` y avisar a ${name}` : ''}</button>
            <button className="btn2 sm" onClick={() => setMode(null)}>Volver</button>
          </div>
        </div>
      )}
      {mode === 'change' && <ChangeForm a={a} services={services} busy={busy} onCancel={() => setMode(null)}
        onSave={(start, ids, prods) => run(() => api.salonChange(a.id, start, ids, prods), hasApp ? `Cambio guardado. ${name} puede aceptarlo o cancelar.` : 'Cambio guardado.')} />}
    </div>
  );
}

/** Servicios, productos, descuentos y total de una cita */
function Desglose({ a }: { a: Appointment }) {
  const row = { fontSize: 14, padding: '6px 0' };
  return (
    <div className="col" style={{ borderTop: '1px solid var(--line)' }}>
      {a.services.map((s) => <div key={'s' + s.position} className="line" style={row}><span>{s.name}</span><span>{euros(s.price_cents)}</span></div>)}
      {(a.products ?? []).map((p) => <div key={'p' + p.position} className="line" style={row}><span>{p.name}{p.qty > 1 ? ` ×${p.qty}` : ''} <span className="soft small">· producto</span></span><span>{euros(p.price_cents * p.qty)}</span></div>)}
      {(a.discounts ?? []).map((d) => <div key={'d' + d.position} className="line disc" style={row}><span>{d.kind === 'pack' ? 'Pack · ' : ''}{d.label}</span><span>−{euros(d.cents)}</span></div>)}
      {(a.discounts ?? []).length > 0 && <div className="row between" style={{ fontSize: 14, fontWeight: 600, padding: '6px 0' }}><span>A cobrar</span><span>{euros(a.price_cents)}</span></div>}
    </div>
  );
}

/** Productos con unidades (en el panel se pueden añadir también los ocultos o agotados) */
function ProductPicker({ value, onChange, products }: { value: CartProduct[]; onChange: (v: CartProduct[]) => void; products: Product[] }) {
  if (!products.length) return <p className="muted small" style={{ margin: 0 }}>Aún no hay productos. Créalos en Productos.</p>;
  const set = (id: string, qty: number) => {
    const q = Math.max(0, Math.min(10, qty));
    onChange(!q ? value.filter((x) => x.id !== id) : value.some((x) => x.id === id) ? value.map((x) => (x.id === id ? { ...x, qty: q } : x)) : [...value, { id, qty: q }]);
  };
  return (
    <div className="col">
      {products.map((p) => {
        const qty = value.find((x) => x.id === p.id)?.qty ?? 0;
        return (
          <div key={p.id} className="line" style={{ padding: '8px 0', alignItems: 'center' }}>
            <span>{p.name}{!p.in_stock && <span className="soft small"> (agotado)</span>}{!p.visible && <span className="soft small"> (oculto)</span>}<span className="soft small" style={{ display: 'block' }}>{euros(p.price_cents)}</span></span>
            {qty ? <Stepper small value={qty} onChange={(n) => set(p.id, n)} label={p.name} /> : <button className="btn2 sm" style={{ minHeight: 36 }} onClick={() => set(p.id, 1)} aria-label={`Añadir ${p.name}`}>Añadir</button>}
          </div>
        );
      })}
    </div>
  );
}

function ChangeForm({ a, services, busy, onSave, onCancel }: { a: Appointment; services: Service[]; busy: boolean; onSave: (start: string, ids: string[] | null, prods: CartProduct[] | null) => void; onCancel: () => void }) {
  const { salon, products } = useSession();
  const orig = a.services.map((s) => s.service_id!).filter(Boolean);
  const origP = (a.products ?? []).filter((p) => p.product_id).map((p) => ({ id: p.product_id!, qty: p.qty }));
  const [ids, setIds] = useState<string[]>(orig);
  const [prods, setProds] = useState<CartProduct[]>(origP);
  const [start, setStart] = useState<string | null>(null);
  const same = ids.join() === orig.join();
  const sameP = JSON.stringify(prods) === JSON.stringify(origP);
  const units = prods.reduce((x, p) => x + p.qty, 0);
  return (
    <div className="col gap12">
      <details>
        <summary className="ey" style={{ cursor: 'pointer', padding: '8px 0' }}>Servicios ({ids.length})</summary>
        <ServicePicker ids={ids} onChange={(v) => { setIds(v); setStart(null); }} services={services} />
      </details>
      <details>
        <summary className="ey" style={{ cursor: 'pointer', padding: '8px 0' }}>Productos ({units})</summary>
        <ProductPicker value={prods} onChange={setProds} products={products} />
      </details>
      <TimeChooser ids={ids} exclude={a.id} initialDay={parts(a.starts_at, salon!.timezone).date} value={start} onChange={setStart} />
      <div className="row wrap">
        <button className="btn sm" disabled={busy || !start || !ids.length} onClick={() => onSave(start!, same ? null : ids, sameP ? null : prods)}>Guardar y avisar</button>
        <button className="btn2 sm" onClick={onCancel}>Volver</button>
      </div>
    </div>
  );
}

function ServicePicker({ ids, onChange, services }: { ids: string[]; onChange: (v: string[]) => void; services: Service[] }) {
  return (
    <div className="col">
      {services.map((s) => (
        <label key={s.id} className="line" style={{ cursor: 'pointer', padding: '10px 0', alignItems: 'center' }}>
          <span className="row gap12"><input type="checkbox" checked={ids.includes(s.id)} onChange={() => onChange(ids.includes(s.id) ? ids.filter((x) => x !== s.id) : [...ids, s.id])} style={{ width: 20, height: 20, accentColor: '#111' }} />
            <span>{s.name}{!s.visible && <span className="soft small"> (oculto)</span>}<span className="soft small" style={{ display: 'block' }}>{duracion(s.minutes)}</span></span></span>
          <span>{euros(s.price_cents)}</span>
        </label>
      ))}
    </div>
  );
}

/** Huecos libres (con las reglas de las clientas) u otra hora a mano (solo se comprueba que no pise otra cita) */
function TimeChooser({ ids, exclude, initialDay, value, onChange }: { ids: string[]; exclude: string | null; initialDay: string; value: string | null; onChange: (s: string | null) => void }) {
  const { api, salon } = useSession();
  const tz = salon!.timezone;
  const [manual, setManual] = useState(false);
  const [slots, setSlots] = useState<string[] | null>(null);
  const [mDay, setMDay] = useState(initialDay);
  const [mTime, setMTime] = useState('');
  const from = initialDay < hoy(tz) ? hoy(tz) : initialDay;
  useEffect(() => {
    if (manual || !ids.length) return;
    setSlots(null);
    api.slots(salon!.id, ids, from, 14, exclude).then(setSlots).catch(() => setSlots([]));
  }, [ids.join(), manual, from]); // eslint-disable-line
  useEffect(() => { if (manual) onChange(mDay && /^\d\d:\d\d$/.test(mTime) ? instante(mDay, mTime, tz) : null); }, [manual, mDay, mTime]); // eslint-disable-line
  if (!ids.length) return <p className="muted small" style={{ margin: 0 }}>Elige al menos un servicio.</p>;
  return (
    <div className="col gap12">
      <div className="tabs">
        <button className={'tab' + (!manual ? ' on' : '')} onClick={() => { setManual(false); onChange(null); }}>Huecos libres</button>
        <button className={'tab' + (manual ? ' on' : '')} onClick={() => setManual(true)}>Otra hora</button>
      </div>
      {manual ? (
        <div className="row wrap gap12">
          <input type="date" className="box" style={{ width: 'auto' }} aria-label="Día" value={mDay} onChange={(e) => setMDay(e.target.value)} />
          <input type="time" className="box" style={{ width: 'auto' }} aria-label="Hora" step={300} value={mTime} onChange={(e) => setMTime(e.target.value)} />
          <p className="small soft" style={{ margin: 0, flexBasis: '100%' }}>Puedes dar una cita fuera de horario; solo se comprueba que no pise otra.</p>
        </div>
      ) : slots === null ? <Spinner /> : <SlotPicker slots={slots} value={value} onChange={onChange} from={from} days={14} tz={tz} />}
    </div>
  );
}

// ───────── Nueva cita (clientas que llaman) ─────────
function NewAppointment({ day, onClose, onDone }: { day: string; onClose: () => void; onDone: () => void }) {
  const { api, salon, services, products, promotions } = useSession();
  const toast = useToast();
  const [clients, setClients] = useState<Client[]>([]);
  const [prods, setProds] = useState<CartProduct[]>([]);
  const [q, setQ] = useState('');
  const [client, setClient] = useState<Client | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [ids, setIds] = useState<string[]>([]);
  const [start, setStart] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.clients(salon!.id).then(setClients); }, [api, salon]);
  const found = q.trim().length >= 2 ? clients.filter((c) => (c.name + ' ' + (c.phone ?? '')).toLowerCase().includes(q.toLowerCase().trim())).slice(0, 6) : [];
  const mins = services.filter((s) => ids.includes(s.id)).reduce((a, s) => a + s.minutes, 0);
  async function create() {
    if (!client && !name.trim()) return toast('Elige o escribe la clienta', true);
    if (phone && !telefonoE164(phone)) return toast('Revisa el móvil', true);
    setBusy(true);
    try {
      await api.salonCreate(salon!.id, client ? { clientId: client.id } : { clientId: null, name, phone }, ids, start!, note, prods);
      toast('Cita creada'); onDone();
    } catch (e) { toast((e as Error).message, true); setBusy(false); }
  }
  return (
    <Sheet title="Nueva cita" onClose={onClose}>
      <p className="ey">1 · Clienta</p>
      {client ? (
        <div className="row between card" style={{ padding: 12 }}><span>{client.name} <span className="soft small">{telefonoBonito(client.phone)}</span></span><button className="btn3" onClick={() => setClient(null)}>Cambiar</button></div>
      ) : isNew ? (
        <div className="col gap8">
          <input className="box" placeholder="Nombre y apellido" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="Nombre" />
          <input className="box" placeholder="Móvil (para avisarle por SMS)" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} aria-label="Móvil" />
          <button className="btn3" style={{ alignSelf: 'flex-start', paddingLeft: 0 }} onClick={() => setIsNew(false)}>Buscar una clienta que ya existe</button>
        </div>
      ) : (
        <div className="col gap8">
          <input className="box" placeholder="Busca por nombre o móvil" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar clienta" autoFocus />
          {found.map((c) => <button key={c.id} className="cita" style={{ padding: 12 }} onClick={() => setClient(c)}><span className="grow">{c.name}</span><span className="soft small">{telefonoBonito(c.phone)}</span></button>)}
          <button className="btn3" style={{ alignSelf: 'flex-start', paddingLeft: 0 }} onClick={() => { setIsNew(true); setName(q); }}>+ Clienta nueva</button>
        </div>
      )}
      <p className="ey" style={{ marginTop: 8 }}>2 · Servicios {ids.length > 0 && <span className="soft">· {duracion(mins)}</span>}</p>
      <ServicePicker ids={ids} onChange={(v) => { setIds(v); setStart(null); }} services={services} />
      <details>
        <summary className="ey" style={{ cursor: 'pointer', padding: '8px 0' }}>Productos (opcional){prods.length ? ` · ${prods.reduce((x, p) => x + p.qty, 0)}` : ''}</summary>
        <ProductPicker value={prods} onChange={setProds} products={products} />
      </details>
      <p className="ey" style={{ marginTop: 8 }}>3 · Día y hora</p>
      <TimeChooser ids={ids} exclude={null} initialDay={day} value={start} onChange={setStart} />
      {ids.length > 0 && (() => {
        const q = cotizar({ services: services.filter((x) => ids.includes(x.id)), products: conPrecio(prods, products), promos: promotions, day: start ? parts(start, salon!.timezone).date : day });
        return <p style={{ margin: 0, fontSize: 15 }}>Total: {q.discount_cents > 0 && <span className="strike">{euros(q.subtotal_cents)}</span>} <b style={{ fontWeight: 600 }}>{euros(q.total_cents)}</b>{q.lines.length > 0 && <span className="soft small"> ({q.lines.map((l) => l.label).join(', ')})</span>}</p>;
      })()}
      <label htmlFor="nn" className="ey" style={{ marginTop: 8 }}>Nota (opcional)</label>
      <textarea id="nn" className="box" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      <button className="btn block" disabled={busy || !start || !ids.length || (!client && !name.trim())} onClick={create}>Crear cita{start ? ` · ${diaHora(start, salon!.timezone)}` : ''}</button>
    </Sheet>
  );
}

// ───────── Avisos de la peluquería ─────────
export function SalonNotices() {
  const { api, salon } = useSession();
  const nav = useNavigate();
  const { tick } = usePanel();
  const [list, setList] = useState<Notice[] | null>(null);
  useEffect(() => { api.salonNotices(salon!.id).then(setList); }, [api, salon, tick]);
  useEffect(() => { const t = setTimeout(() => api.salonMarkRead(salon!.id), 2000); return () => clearTimeout(t); }, [api, salon, list?.length]);
  return (
    <>
      <div><p className="ey">Avisos</p><h1 className="sf" style={{ fontSize: 34, marginTop: 6 }}>Lo último</h1></div>
      {list === null ? <Spinner /> : !list.length ? <p className="muted">Aquí aparecen las reservas nuevas, los cambios y las cancelaciones de las clientas.</p> : (
        <div className="col">
          {list.map((n) => {
            const inner = (<>
              <div className="row between"><p className="ey">{n.title}</p>{!n.read_at && <span className="tag change_pending">Nuevo</span>}</div>
              <p style={{ margin: 0 }}>{n.body}</p>
              <p className="soft small" style={{ margin: 0 }}>{diaHora(n.created_at, salon!.timezone)}{n.appointment_id ? ' · Ver la cita ›' : ''}</p>
            </>);
            return n.appointment_id
              ? <button key={n.id} className="line" style={{ flexDirection: 'column', gap: 4, width: '100%', textAlign: 'left', background: 'none', border: 0, borderBottom: '1px solid var(--line)', cursor: 'pointer', padding: '12px 0' }} onClick={() => nav(`/panel?cita=${n.appointment_id}`)}>{inner}</button>
              : <div key={n.id} className="line" style={{ flexDirection: 'column', gap: 4 }}>{inner}</div>;
          })}
        </div>
      )}
    </>
  );
}

// ───────── Clientas ─────────
export function Clients() {
  const { api, salon } = useSession();
  const { tick } = usePanel();
  const [list, setList] = useState<Client[] | null>(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Client | null>(null);
  const load = useCallback(() => api.clients(salon!.id).then(setList), [api, salon]);
  useEffect(() => { load(); }, [load, tick]);
  const shown = (list ?? []).filter((c) => !q.trim() || (c.name + ' ' + (c.phone ?? '')).toLowerCase().includes(q.toLowerCase().trim()));
  return (
    <>
      <div className="row wrap between" style={{ alignItems: 'flex-end' }}>
        <div><p className="ey">Clientas</p><h1 className="sf" style={{ fontSize: 34, marginTop: 6 }}>{list ? `${list.length} fichas` : 'Fichas'}</h1></div>
        <input className="box" style={{ maxWidth: 300 }} placeholder="Buscar" aria-label="Buscar clienta" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {list === null ? <Spinner /> : (
        <div className="scrollx">
          <table className="tb">
            <thead><tr><th>Nombre</th><th>Móvil</th><th>App</th><th>No vino</th><th>Notas</th></tr></thead>
            <tbody>
              {shown.map((c) => (
                <tr key={c.id} className="click" onClick={() => setOpen(c)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setOpen(c)}>
                  <td style={{ fontWeight: 500 }}>{c.name}</td><td style={{ whiteSpace: 'nowrap' }}>{telefonoBonito(c.phone)}</td>
                  <td>{c.user_id ? 'Sí' : '—'}</td><td>{c.no_shows || '—'}</td>
                  <td className="soft small" style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.private_notes || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <ClientSheet c={open} onClose={() => setOpen(null)} onSaved={() => { load(); }} />}
    </>
  );
}

function ClientSheet({ c, onClose, onSaved }: { c: Client; onClose: () => void; onSaved: () => void }) {
  const { api, salon } = useSession();
  const toast = useToast();
  const [name, setName] = useState(c.name);
  const [phone, setPhone] = useState(telefonoBonito(c.phone));
  const [notes, setNotes] = useState(c.private_notes);
  const [hist, setHist] = useState<Appointment[] | null>(null);
  useEffect(() => { api.clientAppointments(c.id).then(setHist); }, [api, c.id]);
  async function save() {
    const ph = phone.trim() ? telefonoE164(phone) : null;
    if (phone.trim() && !ph) return toast('Revisa el móvil', true);
    try { await api.updateClient(c.id, { name: name.trim(), phone: ph, private_notes: notes }); toast('Ficha guardada'); onSaved(); onClose(); } catch (e) { toast((e as Error).message, true); }
  }
  const spent = (hist ?? []).filter((a) => a.status === 'done').reduce((s, a) => s + a.price_cents, 0);
  return (
    <Sheet title={c.name} onClose={onClose}>
      <label className="ey" htmlFor="cn">Nombre</label>
      <input id="cn" className="box" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} disabled={!!c.user_id} />
      {c.user_id && <p className="small soft" style={{ margin: 0 }}>Usa la app: el nombre y el móvil los cambia ella.</p>}
      <label className="ey" htmlFor="cp">Móvil</label>
      <div className="row"><input id="cp" className="box grow" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} disabled={!!c.user_id} />
        {c.phone && <a className="btn2 sm" href={`tel:${c.phone}`}>Llamar</a>}{c.phone && <a className="btn2 sm" href={`https://wa.me/${c.phone.replace('+', '')}`} target="_blank" rel="noreferrer">WhatsApp</a>}</div>
      <label className="ey" htmlFor="cno">Notas privadas (no las ve la clienta)</label>
      <textarea id="cno" className="box" maxLength={1000} placeholder="Fórmula del tinte, preferencias…" value={notes} onChange={(e) => setNotes(e.target.value)} />
      <button className="btn" onClick={save}>Guardar ficha</button>
      <p className="ey" style={{ marginTop: 8 }}>Historial {hist && `· ${hist.length} citas · ${euros(spent)} atendidas`}{c.no_shows > 0 && <span className="bad"> · no vino {c.no_shows}</span>}</p>
      {hist === null ? <Spinner /> : hist.map((a) => (
        <div key={a.id} className="line"><span><span style={{ display: 'block' }}>{diaHora(a.starts_at, salon!.timezone)}</span><span className="soft small">{a.services.map((s) => s.name).join(', ')}</span></span><span className={'tag ' + a.status} style={{ alignSelf: 'center' }}>{ESTADO[a.status]}</span></div>
      ))}
    </Sheet>
  );
}

// ───────── Servicios ─────────
export function ServicesAdmin() {
  const { api, salon, services, reloadServices } = useSession();
  const toast = useToast();
  const [edit, setEdit] = useState<Partial<Service> | null>(null);
  const cats = [...new Set(services.map((s) => s.category))];
  async function move(s: Service, dir: -1 | 1) {
    const i = services.indexOf(s), j = i + dir;
    if (j < 0 || j >= services.length) return;
    const o = services[j];
    await Promise.all([api.saveService({ ...s, position: o.position }), api.saveService({ ...o, position: s.position === o.position ? s.position + dir : s.position })]);
    reloadServices();
  }
  async function toggle(s: Service) { await api.saveService({ ...s, visible: !s.visible }); reloadServices(); toast(s.visible ? 'Oculto para las clientas' : 'Visible para las clientas'); }
  return (
    <>
      <div className="row wrap between" style={{ alignItems: 'flex-end' }}>
        <div><p className="ey">Servicios</p><h1 className="sf" style={{ fontSize: 34, marginTop: 6 }}>Carta de servicios</h1></div>
        <button className="btn2 sm" onClick={() => setEdit({ salon_id: salon!.id, name: '', category: cats[0] ?? '', minutes: 30, price_cents: 0, price_from: false, visible: true, position: (services[services.length - 1]?.position ?? 0) + 1 })}>+ Nuevo servicio</button>
      </div>
      {salon!.status === 'pending' && services.length > 0 && (
        <p className="nudebox small" style={{ margin: 0 }}>Estos son los servicios habituales, con precios orientativos, para que no empieces de cero. Toca uno para cambiar su nombre, duración o precio (o borrarlo), pulsa «Sí» para ocultarlo y añade los que falten.</p>
      )}
      <div className="scrollx">
        <table className="tb">
          <thead><tr><th>Servicio</th><th>Categoría</th><th>Duración</th><th>Precio</th><th>Visible</th><th>Orden</th></tr></thead>
          <tbody>
            {services.map((s, i) => (
              <tr key={s.id}>
                <td><span className="row gap12" style={{ alignItems: 'center' }}>
                  <span className="thumb" style={{ background: tileColor(s.category) }}><ServiceArt image={s.image_url} cat={s.category} size={22} /></span>
                  <button className="btn3" style={{ padding: 0, color: 'var(--ink)', textAlign: 'left', fontWeight: 500 }} onClick={() => setEdit(s)}>{s.name}</button>
                </span></td>
                <td>{s.category}</td><td style={{ whiteSpace: 'nowrap' }}>{duracion(s.minutes)}</td><td style={{ whiteSpace: 'nowrap' }}>{s.price_from ? 'desde ' : ''}{euros(s.price_cents)}</td>
                <td><button className="btn3" style={{ padding: 0 }} onClick={() => toggle(s)}>{s.visible ? 'Sí' : 'Oculto'}</button></td>
                <td style={{ whiteSpace: 'nowrap' }}><button className="chip" style={{ minHeight: 36 }} disabled={i === 0} aria-label={`Subir ${s.name}`} onClick={() => move(s, -1)}>↑</button> <button className="chip" style={{ minHeight: 36 }} disabled={i === services.length - 1} aria-label={`Bajar ${s.name}`} onClick={() => move(s, 1)}>↓</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && <ServiceSheet s={edit} cats={cats} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reloadServices(); }} />}
    </>
  );
}

function ServiceSheet({ s, cats, onClose, onSaved }: { s: Partial<Service>; cats: string[]; onClose: () => void; onSaved: () => void }) {
  const { api, salon } = useSession();
  const toast = useToast();
  const [f, setF] = useState({ name: s.name ?? '', category: s.category ?? '', minutes: String(s.minutes ?? 30), price: s.price_cents != null ? String(s.price_cents / 100).replace('.', ',') : '', from: !!s.price_from, visible: s.visible ?? true });
  const [del, setDel] = useState(false);
  // Imagen: undefined = automática (la ilustración que toca por nombre y categoría; solo en un servicio nuevo), null = sin imagen
  const [img, setImg] = useState<string | null | undefined>(s.id ? (s.image_url ?? null) : undefined);
  const [elegir, setElegir] = useState(false);
  const [uploading, setUploading] = useState(false);
  const shown = img === undefined ? iluServicio(f.name, f.category) : img;
  async function pick(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    try { setImg(await api.uploadProductImage(salon!.id, await reducirFoto(file))); setElegir(false); }
    catch (e) { toast((e as Error).message || 'No se ha podido subir la foto', true); }
    finally { setUploading(false); }
  }
  async function save() {
    const minutes = parseInt(f.minutes, 10), cents = Math.round(parseFloat(f.price.replace(',', '.')) * 100);
    if (!f.name.trim() || !f.category.trim()) return toast('Escribe el nombre y la categoría', true);
    if (!(minutes >= 5 && minutes <= 480)) return toast('La duración va de 5 a 480 min', true);
    if (!(cents >= 0)) return toast('Revisa el precio', true);
    try { await api.saveService({ ...s, salon_id: salon!.id, name: f.name.trim(), category: f.category.trim(), minutes, price_cents: cents, price_from: f.from, visible: f.visible, image_url: img }); toast('Servicio guardado'); onSaved(); } catch (e) { toast((e as Error).message, true); }
  }
  return (
    <Sheet title={s.id ? 'Editar servicio' : 'Nuevo servicio'} onClose={onClose}>
      <p className="ey">Imagen</p>
      <div className="row gap12" style={{ alignItems: 'center' }}>
        <div className="tile" style={{ width: 110, height: 110, flex: 'none', background: tileColor(f.category || 'Corte') }}>
          <ServiceArt image={shown} cat={f.category} />
          {uploading && <span className="badge" style={{ left: 8, right: 8, textAlign: 'center' }}>SUBIENDO…</span>}
        </div>
        <div className="col gap8">
          <label className="btn2 sm" style={{ cursor: uploading ? 'default' : 'pointer' }}>
            Subir una foto
            <input type="file" accept="image/*" disabled={uploading} style={{ display: 'none' }} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          <button type="button" className="btn3" style={{ alignSelf: 'flex-start', paddingLeft: 0, minHeight: 32 }} aria-expanded={elegir} onClick={() => setElegir(!elegir)}>{elegir ? 'Cerrar los dibujos' : 'Elegir un dibujo'}</button>
          {shown && !uploading && <button type="button" className="btn3" style={{ alignSelf: 'flex-start', paddingLeft: 0, minHeight: 32 }} onClick={() => { setImg(null); setElegir(false); }}>Quitar imagen</button>}
        </div>
      </div>
      {elegir && (
        <div className="iluGrid" role="group" aria-label="Dibujos">
          {ILUSTRACIONES.map((i) => {
            const v = `ilu:${i.clave}`;
            return (
              <button key={i.clave} type="button" className={'iluOpt' + (shown === v ? ' on' : '')} aria-pressed={shown === v} aria-label={i.nombre}
                style={{ background: tileColor(f.category || 'Corte') }} onClick={() => { setImg(v); setElegir(false); }}>
                <ServiceArt image={v} cat={f.category} />
              </button>
            );
          })}
        </div>
      )}
      {!s.id && img === undefined && <p className="soft small" style={{ margin: '-4px 0 0' }}>{shown ? 'Ponemos un dibujo según el nombre del servicio. Puedes cambiarlo o subir tu foto.' : 'Sube una foto o elige un dibujo (si no, saldrá un icono).'}</p>}
      <label className="ey" htmlFor="sn">Nombre</label>
      <input id="sn" className="box" value={f.name} maxLength={60} onChange={(e) => setF({ ...f, name: e.target.value })} />
      <label className="ey" htmlFor="sc">Categoría</label>
      <input id="sc" className="box" list="cats" value={f.category} maxLength={30} onChange={(e) => setF({ ...f, category: e.target.value })} />
      <datalist id="cats">{cats.map((c) => <option key={c} value={c} />)}</datalist>
      <div className="row gap12">
        <div className="grow col gap8"><label className="ey" htmlFor="sm">Duración (min)</label><input id="sm" className="box" inputMode="numeric" value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value.replace(/\D/g, '') })} /></div>
        <div className="grow col gap8"><label className="ey" htmlFor="sp">Precio (€)</label><input id="sp" className="box" inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></div>
      </div>
      <label className="row gap8"><input type="checkbox" checked={f.from} onChange={(e) => setF({ ...f, from: e.target.checked })} style={{ width: 20, height: 20, accentColor: '#111' }} /> Mostrar el precio como «desde»</label>
      <label className="row gap8"><input type="checkbox" checked={f.visible} onChange={(e) => setF({ ...f, visible: e.target.checked })} style={{ width: 20, height: 20, accentColor: '#111' }} /> Visible para las clientas</label>
      <button className="btn" onClick={save}>Guardar</button>
      {s.id && !del && <button className="btn3" style={{ color: 'var(--bad)' }} onClick={() => setDel(true)}>Borrar servicio</button>}
      {del && <button className="btn danger" onClick={async () => { await api.deleteService(s.id!); toast('Servicio borrado'); onSaved(); }}>Sí, borrar (las citas ya hechas lo conservan)</button>}
    </Sheet>
  );
}

// ───────── Productos ─────────
export function ProductsAdmin() {
  const { api, salon, products, reloadCatalog } = useSession();
  const toast = useToast();
  const [edit, setEdit] = useState<Partial<Product> | null>(null);
  const cats = [...new Set(products.map((p) => p.category))];
  async function move(p: Product, dir: -1 | 1) {
    const i = products.indexOf(p), j = i + dir;
    if (j < 0 || j >= products.length) return;
    const o = products[j];
    await Promise.all([api.saveProduct({ ...p, position: o.position }), api.saveProduct({ ...o, position: p.position === o.position ? p.position + dir : p.position })]);
    reloadCatalog();
  }
  async function patch(p: Product, ch: Partial<Product>, msg: string) { try { await api.saveProduct({ ...p, ...ch }); await reloadCatalog(); toast(msg); } catch (e) { toast((e as Error).message, true); } }
  return (
    <>
      <div className="row wrap between" style={{ alignItems: 'flex-end' }}>
        <div><p className="ey">Productos</p><h1 className="sf" style={{ fontSize: 34, marginTop: 6 }}>Catálogo</h1></div>
        <button className="btn2 sm" onClick={() => setEdit({ salon_id: salon!.id, name: '', brand: '', category: cats[0] ?? 'Cuidado', description: '', in_stock: true, visible: true, position: (products[products.length - 1]?.position ?? 0) + 1 })}>+ Nuevo producto</button>
      </div>
      <p className="muted small" style={{ margin: 0 }}>Las clientas los añaden a su cita desde «Reservar» y los pagan en el centro. Si se acaba uno, márcalo como agotado.</p>
      {!products.length ? <div className="card"><p className="muted" style={{ margin: 0 }}>Aún no hay productos. Crea el primero con «+ Nuevo producto».</p></div> : (
        <div className="scrollx">
          <table className="tb">
            <thead><tr><th>Producto</th><th>Categoría</th><th>Precio</th><th>Existencias</th><th>Visible</th><th>Orden</th></tr></thead>
            <tbody>
              {products.map((p, i) => (
                <tr key={p.id}>
                  <td><span className="row gap12" style={{ alignItems: 'center' }}>
                    <span className="thumb" style={{ background: tileColor(p.category) }}>{p.image_url ? <img src={p.image_url} alt="" /> : <CatIcon cat="Producto" size={22} />}</span>
                    <span><button className="btn3" style={{ padding: 0, color: 'var(--ink)', textAlign: 'left', fontWeight: 500 }} onClick={() => setEdit(p)}>{p.name}</button>{p.brand && <span className="soft small" style={{ display: 'block' }}>{p.brand}</span>}</span>
                  </span></td>
                  <td>{p.category}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{euros(p.price_cents)}</td>
                  <td><button className="btn3" style={{ padding: 0, color: p.in_stock ? undefined : 'var(--bad)' }} onClick={() => patch(p, { in_stock: !p.in_stock }, p.in_stock ? 'Marcado como agotado' : 'Disponible otra vez')}>{p.in_stock ? 'Hay' : 'Agotado'}</button></td>
                  <td><button className="btn3" style={{ padding: 0 }} onClick={() => patch(p, { visible: !p.visible }, p.visible ? 'Oculto para las clientas' : 'Visible para las clientas')}>{p.visible ? 'Sí' : 'Oculto'}</button></td>
                  <td style={{ whiteSpace: 'nowrap' }}><button className="chip" style={{ minHeight: 36 }} disabled={i === 0} aria-label={`Subir ${p.name}`} onClick={() => move(p, -1)}>↑</button> <button className="chip" style={{ minHeight: 36 }} disabled={i === products.length - 1} aria-label={`Bajar ${p.name}`} onClick={() => move(p, 1)}>↓</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {edit && <ProductSheet p={edit} cats={cats} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reloadCatalog(); }} />}
    </>
  );
}

const centimos = (txt: string) => Math.round(parseFloat(txt.replace(',', '.')) * 100);
const aTexto = (c: number | null | undefined) => (c != null ? String(c / 100).replace('.', ',') : '');
const CHECK = { width: 20, height: 20, accentColor: '#111' } as const;

function ProductSheet({ p, cats, onClose, onSaved }: { p: Partial<Product>; cats: string[]; onClose: () => void; onSaved: () => void }) {
  const { api, salon } = useSession();
  const toast = useToast();
  const [f, setF] = useState({ name: p.name ?? '', brand: p.brand ?? '', category: p.category ?? '', description: p.description ?? '', price: aTexto(p.price_cents), in_stock: p.in_stock ?? true, visible: p.visible ?? true });
  const [img, setImg] = useState<string | null>(p.image_url ?? null);
  const [uploading, setUploading] = useState(false);
  const [del, setDel] = useState(false);
  const [errs, setErrs] = useState<{ name?: string; category?: string; price?: string; general?: string }>({});
  const suggestions = [...new Set([...cats, 'Cuidado', 'Peinado', 'Color'])];
  async function pick(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    try { setImg(await api.uploadProductImage(salon!.id, await reducirFoto(file))); }
    catch (e) { toast((e as Error).message || 'No se ha podido subir la foto', true); }
    finally { setUploading(false); }
  }
  async function save() {
    const cents = centimos(f.price);
    // Los errores se ven en el propio formulario, junto a cada campo
    const e: typeof errs = {};
    if (!f.name.trim()) e.name = 'Escribe el nombre del producto';
    if (!f.category.trim()) e.category = 'Elige o escribe una categoría';
    if (!f.price.trim()) e.price = 'Escribe el precio';
    else if (!(cents >= 0 && cents <= 100000)) e.price = 'Revisa el precio (por ejemplo, 14,50)';
    setErrs(e);
    if (Object.keys(e).length) { document.getElementById(e.name ? 'pn' : e.category ? 'pc' : 'pp')?.focus(); return; }
    try {
      await api.saveProduct({ ...p, salon_id: salon!.id, name: f.name.trim(), brand: f.brand.trim() || null, category: f.category.trim(), description: f.description.trim() || null, price_cents: cents, in_stock: f.in_stock, visible: f.visible, image_url: img });
      toast('Producto guardado'); onSaved();
    } catch (er) { setErrs({ general: (er as Error).message }); }
  }
  const Err = ({ m }: { m?: string }) => (m ? <p className="small bad" role="alert" style={{ margin: '-6px 0 0' }}>{m}</p> : null);
  return (
    <Sheet title={p.id ? 'Editar producto' : 'Nuevo producto'} onClose={onClose}>
      <p className="ey">Foto</p>
      <div className="row gap12" style={{ alignItems: 'center' }}>
        <div className="tile" style={{ width: 110, height: 110, flex: 'none', background: tileColor(f.category || 'Cuidado') }}>
          {img ? <img src={img} alt="" className="tileimg" /> : <CatIcon cat="Producto" />}
          {uploading && <span className="badge" style={{ left: 8, right: 8, textAlign: 'center' }}>SUBIENDO…</span>}
        </div>
        <div className="col gap8">
          <label className="btn2 sm" style={{ cursor: uploading ? 'default' : 'pointer' }}>
            {img ? 'Cambiar foto' : 'Añadir foto'}
            <input type="file" accept="image/*" disabled={uploading} style={{ display: 'none' }} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          {img && !uploading && <button className="btn3" style={{ alignSelf: 'flex-start', paddingLeft: 0, minHeight: 32 }} onClick={() => setImg(null)}>Quitar foto</button>}
          <span className="soft small">Con la cámara o del carrete.</span>
        </div>
      </div>
      <label className="ey" htmlFor="pn">Nombre</label>
      <input id="pn" className={'box' + (errs.name ? ' invalid' : '')} value={f.name} maxLength={60} placeholder="Champú hidratante" aria-invalid={!!errs.name}
        onChange={(e) => { setF({ ...f, name: e.target.value }); setErrs({ ...errs, name: undefined }); }} />
      <Err m={errs.name} />
      <label className="ey" htmlFor="pb">Marca (opcional)</label>
      <input id="pb" className="box" value={f.brand} maxLength={40} onChange={(e) => setF({ ...f, brand: e.target.value })} />
      <label className="ey" htmlFor="pc">Categoría</label>
      <div className="row gap8 wrap">{suggestions.map((c) => (
        <button key={c} type="button" className={'chip' + (f.category === c ? ' on' : '')} aria-pressed={f.category === c}
          onClick={() => { setF({ ...f, category: c }); setErrs({ ...errs, category: undefined }); }}>{c}</button>
      ))}</div>
      <input id="pc" className={'box' + (errs.category ? ' invalid' : '')} value={f.category} maxLength={30} aria-label="Categoría (o escribe otra)" placeholder="O escribe otra"
        onChange={(e) => { setF({ ...f, category: e.target.value }); setErrs({ ...errs, category: undefined }); }} />
      <Err m={errs.category} />
      <label className="ey" htmlFor="pd">Descripción (opcional)</label>
      <textarea id="pd" className="box" maxLength={200} placeholder="Para pelo seco o teñido. 300 ml." value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      <label className="ey" htmlFor="pp">Precio (€)</label>
      <input id="pp" className={'box' + (errs.price ? ' invalid' : '')} inputMode="decimal" value={f.price} placeholder="14,50" aria-invalid={!!errs.price}
        onChange={(e) => { setF({ ...f, price: e.target.value }); setErrs({ ...errs, price: undefined }); }} style={{ maxWidth: 160 }} />
      <Err m={errs.price} />
      <label className="row gap8"><input type="checkbox" checked={f.in_stock} onChange={(e) => setF({ ...f, in_stock: e.target.checked })} style={CHECK} /> Hay existencias (si no, sale como «Agotado»)</label>
      <label className="row gap8"><input type="checkbox" checked={f.visible} onChange={(e) => setF({ ...f, visible: e.target.checked })} style={CHECK} /> Visible para las clientas</label>
      {(errs.general || Object.values(errs).some(Boolean)) && <p className="small bad" role="alert" style={{ margin: 0 }}>{errs.general ?? 'Falta algún dato: revisa lo marcado en rojo.'}</p>}
      <button className="btn" disabled={uploading} onClick={save}>{uploading ? 'Subiendo la foto…' : 'Guardar'}</button>
      {p.id && !del && <button className="btn3" style={{ color: 'var(--bad)' }} onClick={() => setDel(true)}>Borrar producto</button>}
      {del && <button className="btn danger" onClick={async () => { try { await api.deleteProduct(p.id!); toast('Producto borrado'); onSaved(); } catch (e) { toast((e as Error).message, true); } }}>Sí, borrar (las citas lo conservan y sale de sus promociones)</button>}
    </Sheet>
  );
}

// ───────── Promociones ─────────
const TIPOS: Record<PromoKind, { t: string; d: string }> = {
  highlight: { t: 'Destacado', d: 'Una tarjeta para anunciar algo sin descuento (por ejemplo, «Peinados de fiesta»). Sale la primera en Inicio, con su botón de Reservar.' },
  discount: { t: 'Descuento', d: 'Un % o unos euros menos en lo que elijas (o en todo). Se aplica solo.' },
  pack: { t: 'Pack', d: 'Varios servicios o productos juntos por un precio. Se aplica solo si la clienta los elige todos.' },
  coupon: { t: 'Cupón', d: 'Un código que la clienta escribe al reservar. Solo lo conoce quien se lo des.' },
};

function estadoPromo(p: Promotion, today: string): { t: string; c: string } {
  if (!p.active) return { t: 'Pausada', c: 'cancelled' };
  if (p.ends_on && p.ends_on < today) return { t: 'Caducada', c: 'no_show' };
  if (p.starts_on && p.starts_on > today) return { t: 'Programada', c: 'change_pending' };
  return { t: 'Activa', c: 'confirmed' };
}

export function PromotionsAdmin() {
  const { api, salon, services, products, promotions, reloadCatalog } = useSession();
  const [edit, setEdit] = useState<Partial<Promotion> | null>(null);
  const [uses, setUses] = useState<Record<string, number>>({});
  useEffect(() => { if (salon) api.couponUses(salon.id).then(setUses).catch(() => {}); }, [api, salon, promotions]);
  const today = hoy(salon!.timezone);
  const order = { Activa: 0, Programada: 1, Pausada: 2, Caducada: 3 } as Record<string, number>;
  const list = [...promotions].sort((a, b) => order[estadoPromo(a, today).t] - order[estadoPromo(b, today).t] || b.created_at.localeCompare(a.created_at));
  return (
    <>
      <div className="row wrap between" style={{ alignItems: 'flex-end' }}>
        <div><p className="ey">Promociones</p><h1 className="sf" style={{ fontSize: 34, marginTop: 6 }}>Descuentos, packs y cupones</h1></div>
        <button className="btn2 sm" onClick={() => setEdit({ salon_id: salon!.id, kind: 'discount', name: '', percent: 10, active: true, once_per_client: true, items: [] })}>+ Nueva promoción</button>
      </div>
      <p className="muted small" style={{ margin: 0 }}>Los destacados, los packs y los descuentos salen arriba en Inicio, en un carrusel (primero los destacados). Los packs y los descuentos se aplican solos. Los cupones solo valen con su código. Si a una cosa le tocan dos descuentos, se queda con el mejor; el cupón se suma al final.</p>
      {!list.length ? <div className="card"><p className="muted" style={{ margin: 0 }}>Aún no hay promociones.</p></div> : (
        <div className="col gap8">
          {list.map((p) => {
            const e = estadoPromo(p, today);
            const n = uses[p.id] ?? 0;
            return (
              <button key={p.id} className="cita" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6, textAlign: 'left', padding: 16 }} onClick={() => setEdit(p)} aria-label={`${TIPOS[p.kind].t} ${p.name}, ${e.t}`}>
                <span className="row between"><span className={'kind' + (p.kind === 'coupon' ? ' coupon' : '')}>{TIPOS[p.kind].t}</span><span className={'tag ' + e.c}>{e.t}</span></span>
                <span className="row gap12" style={{ alignItems: 'center' }}>
                  {p.image_url && <span className="thumb"><img src={p.image_url} alt="" /></span>}
                  <span className="sf" style={{ fontSize: 22, lineHeight: 1.15 }}>{p.name}</span>
                </span>
                {p.eyebrow && <span className="ey sm earth">{p.eyebrow}</span>}
                <span style={{ fontSize: 15 }}>{p.kind === 'coupon' && <><b style={{ fontWeight: 600, letterSpacing: '0.06em' }}>{p.code}</b> · </>}{resumenPromo(p, services, products)}</span>
                <span className="soft small">{fechasPromo(p) || 'Sin fechas'}{p.kind === 'coupon' ? ` · Usos: ${n}${p.max_uses ? ` de ${p.max_uses}` : ''}${p.once_per_client ? ' · una vez por clienta' : ''}` : ''}</span>
              </button>
            );
          })}
        </div>
      )}
      {edit && <PromotionSheet p={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reloadCatalog(); }} />}
    </>
  );
}

function ItemPicker({ items, onChange }: { items: PromoItem[]; onChange: (v: PromoItem[]) => void }) {
  const { services, products } = useSession();
  const has = (it: PromoItem) => items.some((x) => (it.service_id ? x.service_id === it.service_id : x.product_id === it.product_id));
  const flip = (it: PromoItem) => onChange(has(it) ? items.filter((x) => !(it.service_id ? x.service_id === it.service_id : x.product_id === it.product_id)) : [...items, it]);
  const Row = ({ it, name, price, extra }: { it: PromoItem; name: string; price: number; extra?: string }) => (
    <label className="line" style={{ cursor: 'pointer', padding: '9px 0', alignItems: 'center' }}>
      <span className="row gap12"><input type="checkbox" checked={has(it)} onChange={() => flip(it)} style={CHECK} /><span>{name}{extra && <span className="soft small"> {extra}</span>}</span></span>
      <span className="soft">{euros(price)}</span>
    </label>
  );
  return (
    <div className="col">
      <p className="ey sm soft" style={{ marginTop: 6 }}>Servicios</p>
      {services.map((s) => <Row key={s.id} it={{ service_id: s.id, product_id: null }} name={s.name} price={s.price_cents} extra={s.visible ? undefined : '(oculto)'} />)}
      {products.length > 0 && <p className="ey sm soft" style={{ marginTop: 14 }}>Productos</p>}
      {products.map((p) => <Row key={p.id} it={{ service_id: null, product_id: p.id }} name={p.name} price={p.price_cents} extra={p.visible ? undefined : '(oculto)'} />)}
    </div>
  );
}

function PromotionSheet({ p, onClose, onSaved }: { p: Partial<Promotion>; onClose: () => void; onSaved: () => void }) {
  const { api, salon, services, products } = useSession();
  const toast = useToast();
  const [kind, setKind] = useState<PromoKind>(p.kind ?? 'discount');
  const [f, setF] = useState({
    name: p.name ?? '', description: p.description ?? '', code: p.code ?? '',
    unit: (p.amount_cents != null ? 'eur' : 'pct') as 'pct' | 'eur',
    value: p.amount_cents != null ? aTexto(p.amount_cents) : p.percent != null ? String(p.percent) : '',
    pack: aTexto(p.pack_price_cents), from: p.starts_on ?? '', to: p.ends_on ?? '',
    max: p.max_uses != null ? String(p.max_uses) : '', once: p.once_per_client ?? true, active: p.active ?? true,
  });
  const [items, setItems] = useState<PromoItem[]>(p.items ?? []);
  const [scope, setScope] = useState<'all' | 'some'>((p.items ?? []).length ? 'some' : 'all');
  const [del, setDel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [eyebrow, setEyebrow] = useState(p.eyebrow ?? '');
  const [img, setImg] = useState<string | null>(p.image_url ?? null);
  const [uploading, setUploading] = useState(false);
  async function pick(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    try { setImg(await api.uploadProductImage(salon!.id, await reducirFoto(file, 1400))); }
    catch (e) { fail((e as Error).message || 'No se ha podido subir la foto'); }
    finally { setUploading(false); }
  }
  const before = items.reduce((a, it) => a + ((it.service_id ? services.find((s) => s.id === it.service_id) : products.find((x) => x.id === it.product_id))?.price_cents ?? 0), 0);
  const fail = (m: string) => { setErr(m); toast(m, true); };
  async function save() {
    setErr(null);
    const row: Partial<Promotion> & { salon_id: string; kind: PromoKind } = {
      id: p.id, salon_id: salon!.id, kind, name: f.name.trim(), description: f.description.trim() || null,
      starts_on: f.from || null, ends_on: f.to || null, active: f.active, items: kind === 'pack' || kind === 'highlight' || scope === 'some' ? items : [],
      eyebrow: kind === 'coupon' ? null : eyebrow.trim() || null, image_url: kind === 'coupon' ? null : img,
    };
    if (!row.name) return fail(kind === 'highlight' ? 'Escribe el título' : 'Escribe el nombre de la promoción');
    if (kind === 'highlight') {
      row.percent = null; row.amount_cents = null; row.pack_price_cents = null;
    } else if (kind === 'pack') {
      const c = centimos(f.pack);
      if (items.length < 2) return fail('Elige al menos 2 servicios o productos para el pack');
      if (!(c >= 0)) return fail('Escribe el precio del pack');
      if (c >= before) return fail(`El pack tiene que costar menos de ${euros(before)} (lo que cuestan por separado)`);
      row.pack_price_cents = c;
    } else {
      if (f.unit === 'pct') { const n = parseInt(f.value, 10); if (!(n >= 1 && n <= 100)) return fail('El descuento va del 1 al 100 %'); row.percent = n; row.amount_cents = null; }
      else { const c = centimos(f.value); if (!(c >= 1)) return fail('Escribe cuántos euros de descuento'); row.amount_cents = c; row.percent = null; }
      if (scope === 'some' && !items.length) return fail('Elige a qué se aplica, o marca «A todo»');
    }
    if (kind === 'coupon') {
      row.code = normalizaCodigo(f.code);
      if (!/^[A-Z0-9-]{3,20}$/.test(row.code)) return fail('El código lleva de 3 a 20 letras (sin acentos ni ñ), números o guiones');
      const m = f.max.trim() ? parseInt(f.max, 10) : null;
      if (m != null && !(m >= 1)) return fail('Revisa los usos máximos');
      row.max_uses = m; row.once_per_client = f.once;
    }
    setBusy(true);
    try { await api.savePromotion(row); toast('Promoción guardada'); onSaved(); } catch (e) { fail((e as Error).message); setBusy(false); }
  }
  return (
    <Sheet title={p.id ? 'Editar promoción' : 'Nueva promoción'} onClose={onClose}>
      <p className="ey">Tipo</p>
      <div className="grid2" style={{ gap: 8 }}>{(Object.keys(TIPOS) as PromoKind[]).map((k) => <button key={k} className={'chip' + (k === kind ? ' on' : '')} aria-pressed={k === kind} onClick={() => setKind(k)}>{TIPOS[k].t}</button>)}</div>
      <p className="muted small" style={{ margin: 0 }}>{TIPOS[kind].d}</p>
      {kind !== 'coupon' && <>
        <p className="ey">Foto (opcional)</p>
        <div className="row gap12" style={{ alignItems: 'center' }}>
          <div className="promoimg" style={{ width: 150, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
            {img ? <img src={img} alt="" /> : <Icon n="tag" />}
            {uploading && <span className="badge" style={{ left: 8, right: 8, textAlign: 'center' }}>SUBIENDO…</span>}
          </div>
          <div className="col gap8">
            <label className="btn2 sm" style={{ cursor: uploading ? 'default' : 'pointer' }}>
              {img ? 'Cambiar foto' : 'Añadir foto'}
              <input type="file" accept="image/*" disabled={uploading} style={{ display: 'none' }} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            {img && !uploading && <button className="btn3" style={{ alignSelf: 'flex-start', paddingLeft: 0, minHeight: 32 }} onClick={() => setImg(null)}>Quitar foto</button>}
          </div>
        </div>
        <label className="ey" htmlFor="pme">Antetítulo (opcional)</label>
        <input id="pme" className="box" value={eyebrow} maxLength={40} placeholder={kind === 'highlight' ? 'Navidad en H&G' : kind === 'pack' ? 'Pack' : 'Descuento'} onChange={(e) => setEyebrow(e.target.value)} />
      </>}
      <label className="ey" htmlFor="pmn">{kind === 'highlight' ? 'Título' : 'Nombre'}</label>
      <input id="pmn" className="box" value={f.name} maxLength={60} placeholder={kind === 'highlight' ? 'Peinados de fiesta' : kind === 'pack' ? 'Corte + hidratación' : kind === 'coupon' ? 'Bienvenida' : 'Mechas de invierno'} onChange={(e) => setF({ ...f, name: e.target.value })} />
      {kind === 'coupon' && <>
        <label className="ey" htmlFor="pmc">Código</label>
        <input id="pmc" className="box" value={f.code} maxLength={20} placeholder="BIENVENIDA" style={{ textTransform: 'uppercase', letterSpacing: '0.08em' }} autoCapitalize="characters" onChange={(e) => setF({ ...f, code: e.target.value })} />
      </>}
      {kind === 'highlight' ? <>
        <p className="ey">Qué anuncia (opcional)</p>
        <p className="small soft" style={{ margin: 0 }}>Al pulsar «Reservar», la clienta va a la pestaña de lo que marques (por ejemplo, Peinado).</p>
        <ItemPicker items={items} onChange={setItems} />
      </> : kind === 'pack' ? <>
        <p className="ey">Qué lleva el pack</p>
        <ItemPicker items={items} onChange={setItems} />
        <label className="ey" htmlFor="pmp">Precio del pack (€)</label>
        <input id="pmp" className="box" inputMode="decimal" value={f.pack} style={{ maxWidth: 160 }} onChange={(e) => setF({ ...f, pack: e.target.value })} />
        {items.length >= 2 && <p className="small muted" style={{ margin: 0 }}>Por separado: {euros(before)}{f.pack && centimos(f.pack) < before ? ` · la clienta ahorra ${euros(before - centimos(f.pack))}` : ''}</p>}
      </> : <>
        <p className="ey">Descuento</p>
        <div className="row gap8" style={{ alignItems: 'center' }}>
          <input className="box" aria-label="Cantidad de descuento" inputMode="decimal" value={f.value} style={{ maxWidth: 120 }} onChange={(e) => setF({ ...f, value: e.target.value })} />
          <button className={'chip' + (f.unit === 'pct' ? ' on' : '')} aria-pressed={f.unit === 'pct'} onClick={() => setF({ ...f, unit: 'pct' })} style={{ width: 56 }}>%</button>
          <button className={'chip' + (f.unit === 'eur' ? ' on' : '')} aria-pressed={f.unit === 'eur'} onClick={() => setF({ ...f, unit: 'eur' })} style={{ width: 56 }}>€</button>
        </div>
        <p className="ey">Se aplica a</p>
        <div className="row gap8">
          <button className={'chip grow' + (scope === 'all' ? ' on' : '')} aria-pressed={scope === 'all'} onClick={() => setScope('all')}>A todo</button>
          <button className={'chip grow' + (scope === 'some' ? ' on' : '')} aria-pressed={scope === 'some'} onClick={() => setScope('some')}>Solo a algunos</button>
        </div>
        {scope === 'some' && <ItemPicker items={items} onChange={setItems} />}
        {f.unit === 'eur' && <p className="small soft" style={{ margin: 0 }}>{kind === 'coupon' ? 'Se descuenta una vez del total de la cita.' : 'Se descuenta de cada servicio o producto al que se aplica (de cada unidad).'}</p>}
      </>}
      {kind === 'coupon' && <div className="row gap12" style={{ alignItems: 'flex-end' }}>
        <div className="col gap8" style={{ width: 160 }}><label className="ey" htmlFor="pmx">Usos máximos</label><input id="pmx" className="box" inputMode="numeric" placeholder="Sin límite" value={f.max} onChange={(e) => setF({ ...f, max: e.target.value.replace(/\D/g, '') })} /></div>
        <label className="row gap8" style={{ paddingBottom: 12 }}><input type="checkbox" checked={f.once} onChange={(e) => setF({ ...f, once: e.target.checked })} style={CHECK} /> Una vez por clienta</label>
      </div>}
      <p className="ey">Para citas (opcional)</p>
      <div className="row gap12 wrap">
        <label className="col gap4 small">Desde<input type="date" className="box" style={{ width: 'auto' }} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></label>
        <label className="col gap4 small">Hasta<input type="date" className="box" style={{ width: 'auto' }} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
      </div>
      <p className="small soft" style={{ margin: 0 }}>Cuenta el día de la cita, no el día en que se reserva.</p>
      {kind !== 'coupon' && <>
        <label className="ey" htmlFor="pmd">Texto para las clientas (opcional)</label>
        <textarea id="pmd" className="box" maxLength={140} placeholder={kind === 'highlight' ? 'Recogidos y ondas para las cenas de diciembre.' : 'El cuidado completo en una sola cita.'} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      </>}
      <label className="row gap8"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} style={CHECK} /> Activa (desmárcala para pausarla)</label>
      {err && <p className="small bad" role="alert" style={{ margin: 0 }}>{err}</p>}
      <button className="btn" disabled={busy || uploading} onClick={save}>{uploading ? 'Subiendo la foto…' : 'Guardar'}</button>
      {p.id && !del && <button className="btn3" style={{ color: 'var(--bad)' }} onClick={() => setDel(true)}>Borrar promoción</button>}
      {del && <button className="btn danger" onClick={async () => { try { await api.deletePromotion(p.id!); toast('Promoción borrada'); onSaved(); } catch (e) { toast((e as Error).message, true); } }}>Sí, borrar (las citas ya reservadas mantienen su precio)</button>}
    </Sheet>
  );
}

// ───────── Horario y cierres ─────────
const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
export function Schedule() {
  const { api, salon } = useSession();
  const toast = useToast();
  const [rows, setRows] = useState<Hours[] | null>(null);
  const [cl, setCl] = useState<Closure[]>([]);
  const [nc, setNc] = useState({ from: hoy(), to: hoy(), allDay: true, t1: '12:00', t2: '13:00', reason: '' });
  const loadC = useCallback(() => api.closures(salon!.id).then(setCl), [api, salon]);
  useEffect(() => { api.hours(salon!.id).then(setRows); loadC(); }, [api, salon, loadC]);
  if (!rows) return <Spinner />;
  const set = (i: number, p: Partial<Hours>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  async function saveHours() {
    if (rows!.some((r) => r.closes <= r.opens)) return toast('En cada franja, el cierre debe ser después de la apertura', true);
    try { await api.saveHours(salon!.id, rows!); toast('Horario guardado'); } catch (e) { toast((e as Error).message, true); }
  }
  async function addClosure() {
    const tz = salon!.timezone;
    const s = nc.allDay ? instante(nc.from, '00:00', tz) : instante(nc.from, nc.t1, tz);
    const e = nc.allDay ? instante(sumaDias(nc.to, 1), '00:00', tz) : instante(nc.from, nc.t2, tz);
    if (e <= s) return toast('Revisa las fechas', true);
    try { await api.addClosure(salon!.id, s, e, nc.reason); toast('Guardado: ese tiempo ya no se puede reservar'); setNc({ ...nc, reason: '' }); loadC(); } catch (er) { toast((er as Error).message, true); }
  }
  return (
    <>
      <div><p className="ey">Horario</p><h1 className="sf" style={{ fontSize: 34, marginTop: 6 }}>Horario semanal</h1></div>
      <div className="card col gap8">
        {DIAS.map((d, wi) => {
          const idx = rows.map((r, i) => [r, i] as const).filter(([r]) => r.weekday === wi + 1);
          return (
            <div key={d} className="line" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ width: 110 }}>{d}</span>
              <span className="grow col gap8">
                {!idx.length && <span className="soft">Cerrado</span>}
                {idx.map(([r, i]) => (
                  <span key={i} className="row wrap gap8">
                    <input type="time" className="box" style={{ width: 'auto', minHeight: 40 }} aria-label={`${d}, abre`} value={r.opens} onChange={(e) => set(i, { opens: e.target.value })} />–
                    <input type="time" className="box" style={{ width: 'auto', minHeight: 40 }} aria-label={`${d}, cierra`} value={r.closes} onChange={(e) => set(i, { closes: e.target.value })} />
                    <button className="btn3" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Quitar</button>
                  </span>
                ))}
              </span>
              <button className="btn3" onClick={() => setRows([...rows, { salon_id: salon!.id, weekday: wi + 1, opens: idx.length ? '16:00' : '09:30', closes: idx.length ? '20:00' : '14:00' }])}>+ franja</button>
            </div>
          );
        })}
        <button className="btn sm" style={{ alignSelf: 'flex-start', marginTop: 8 }} onClick={saveHours}>Guardar horario</button>
      </div>
      <div className="card col gap12">
        <p className="ey">Festivos, vacaciones y bloqueos</p>
        {!cl.length && <p className="muted small" style={{ margin: 0 }}>Ninguno próximo.</p>}
        {cl.map((c) => (
          <div key={c.id} className="line" style={{ alignItems: 'center' }}>
            <span>{fmtClosure(c, salon!.timezone)}{c.reason ? ` · ${c.reason}` : ''}</span>
            <button className="btn3" onClick={async () => { await api.deleteClosure(c.id); loadC(); }}>Quitar</button>
          </div>
        ))}
        <div className="row wrap gap8">
          <label className="row gap8"><input type="radio" checked={nc.allDay} onChange={() => setNc({ ...nc, allDay: true })} /> Días enteros</label>
          <label className="row gap8"><input type="radio" checked={!nc.allDay} onChange={() => setNc({ ...nc, allDay: false })} /> Unas horas</label>
        </div>
        <div className="row wrap gap8">
          <input type="date" className="box" style={{ width: 'auto' }} aria-label="Desde" value={nc.from} onChange={(e) => setNc({ ...nc, from: e.target.value, to: e.target.value > nc.to ? e.target.value : nc.to })} />
          {nc.allDay ? <>hasta <input type="date" className="box" style={{ width: 'auto' }} aria-label="Hasta" value={nc.to} min={nc.from} onChange={(e) => setNc({ ...nc, to: e.target.value })} /></>
            : <><input type="time" className="box" style={{ width: 'auto' }} aria-label="De" value={nc.t1} onChange={(e) => setNc({ ...nc, t1: e.target.value })} />–<input type="time" className="box" style={{ width: 'auto' }} aria-label="A" value={nc.t2} onChange={(e) => setNc({ ...nc, t2: e.target.value })} /></>}
          <input className="box" style={{ flex: '1 1 200px' }} placeholder="Motivo (vacaciones, formación…)" value={nc.reason} maxLength={80} onChange={(e) => setNc({ ...nc, reason: e.target.value })} aria-label="Motivo" />
          <button className="btn sm" onClick={addClosure}>Añadir</button>
        </div>
        <p className="small soft" style={{ margin: 0 }}>Las citas que ya estén en esos días no se tocan: revísalas en la agenda.</p>
      </div>
    </>
  );
}
function fmtClosure(c: Closure, tz: string) {
  const a = parts(c.starts_at, tz), b = parts(new Date(Date.parse(c.ends_at) - 1).toISOString(), tz);
  const allDay = a.h === 0 && a.min === 0 && parts(c.ends_at, tz).h === 0 && parts(c.ends_at, tz).min === 0;
  if (allDay) return a.date === b.date ? fechaLarga(a.date) : `${fechaLarga(a.date)} – ${fechaLarga(b.date)}`;
  return `${fechaLarga(a.date)}, ${hora(c.starts_at, tz)} – ${hora(c.ends_at, tz)}`;
}

// ───────── Ajustes ─────────
export function Settings() {
  const { api, salon, reload } = useSession();
  const toast = useToast();
  const [f, setF] = useState({ ...salon! });
  const num = (k: keyof typeof f, label: string, help: string, min: number, max: number) => (
    <div className="line" style={{ alignItems: 'center' }}>
      <label htmlFor={'s-' + k} className="grow"><span style={{ display: 'block' }}>{label}</span><span className="soft small">{help}</span></label>
      <input id={'s-' + k} className="box" style={{ width: 90 }} type="number" min={min} max={max} value={f[k] as number} onChange={(e) => setF({ ...f, [k]: +e.target.value })} />
    </div>
  );
  async function save() {
    if (f.name.trim().length < 1) return toast('Escribe el nombre del centro', true);
    // La señal se guarda en su tarjeta (no se pisa con lo que había al abrir Ajustes)
    const { deposit_pct: _d, ...resto } = f; // eslint-disable-line @typescript-eslint/no-unused-vars
    try { await api.saveSalon(salon!.id, { ...resto, name: f.name.trim() }); await reload(); toast('Ajustes guardados'); } catch (e) { toast((e as Error).message, true); }
  }
  return (
    <>
      <div><p className="ey">Ajustes</p><h1 className="sf" style={{ fontSize: 34, marginTop: 6 }}>{salon!.name}</h1></div>
      <Suscripcion />
      <Senal />
      <ShareSalon />
      <div className="card col gap8">
        <p className="ey">Datos que ven las clientas</p>
        <label className="small soft" htmlFor="a-nm">Nombre del centro</label><input id="a-nm" className="box" value={f.name} maxLength={60} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <span className="small soft" id="a-kd">Tipo (sale debajo de «Glam Date»)</span>
        <div className="row gap8 wrap" role="group" aria-labelledby="a-kd">{[...new Set([...TIPOS_SALON, f.kind])].map((t) => (
          <button key={t} type="button" className={'chip' + (f.kind === t ? ' on' : '')} aria-pressed={f.kind === t} onClick={() => setF({ ...f, kind: t })}>{t}</button>
        ))}</div>
        <label className="small soft" htmlFor="a-tw">Pueblo o ciudad</label><input id="a-tw" className="box" value={f.town ?? ''} maxLength={60} onChange={(e) => setF({ ...f, town: e.target.value || null })} />
        <label className="small soft" htmlFor="a-ph">Teléfono</label><input id="a-ph" className="box" value={f.phone ?? ''} maxLength={20} onChange={(e) => setF({ ...f, phone: e.target.value || null })} />
        <label className="small soft" htmlFor="a-ad">Dirección</label><input id="a-ad" className="box" value={f.address ?? ''} maxLength={120} onChange={(e) => setF({ ...f, address: e.target.value || null })} />
      </div>
      <div className="card col gap8">
        <p className="ey">Tarjetas de Inicio</p>
        <p className="muted small" style={{ margin: 0 }}>«Peinados de fiesta» y las demás tarjetas de arriba de Inicio se crean, cambian, pausan y ordenan en Promociones (tipo «Destacado»).</p>
        <Link to="/panel/promociones" className="btn2 sm" style={{ alignSelf: 'flex-start' }}>Ir a Promociones</Link>
      </div>
      <div className="card col">
        <p className="ey" style={{ marginBottom: 6 }}>Reglas de reserva</p>
        {num('buffer_minutes', 'Margen entre citas (min)', 'Tiempo libre tras cada cita', 0, 60)}
        {num('slot_minutes', 'Huecos cada (min)', '5, 10, 15, 20 o 30', 5, 30)}
        {num('min_notice_minutes', 'Antelación mínima (min)', 'Ej.: 120 = 2 horas antes', 0, 10080)}
        {num('max_days', 'Reservar hasta (días)', 'Cuánto se puede reservar por adelantado', 1, 365)}
        {num('cancel_hours', 'Cancelar o cambiar hasta (h antes)', 'Después, solo llamando', 0, 168)}
        {num('reminder_hours', 'Recordatorio (h antes)', 'Aviso a la clienta antes de su cita', 1, 168)}
        <label className="line" style={{ alignItems: 'center', cursor: 'pointer' }}><span className="grow"><span style={{ display: 'block' }}>Recordatorio también por SMS</span><span className="soft small">Unos céntimos por SMS</span></span>
          <input type="checkbox" checked={f.sms_reminders} onChange={(e) => setF({ ...f, sms_reminders: e.target.checked })} style={{ width: 22, height: 22, accentColor: '#111' }} /></label>
      </div>
      <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={save}>Guardar ajustes</button>
    </>
  );
}

// ───────── Suscripción de la peluquería (pago de Apple) ─────────
const fechaCorta = (iso: string) => fechaLarga(parts(iso).date).replace(/^./, (c) => c.toLowerCase());
/** Estado de la suscripción para el aviso de arriba del panel: null si no hay nada que avisar */
export function avisoSuscripcion(b: Billing | null): { texto: string; fuerte: boolean } | null {
  if (!b) return null;
  if (b.state === 'expired') return { texto: b.enforced ? 'Tu centro no tiene suscripción: tus clientas no pueden hacer reservas nuevas.' : 'Tu periodo gratis ha terminado.', fuerte: b.enforced };
  const dias = Math.ceil((Date.parse(b.state === 'free' ? b.free_until : b.paid_until!) - Date.now()) / 864e5);
  if (b.state === 'free' && dias <= 14) return { texto: `Tu periodo gratis termina el ${fechaCorta(b.free_until)}. Suscríbete para seguir recibiendo reservas.`, fuerte: false };
  if (b.state === 'paid' && b.auto_renew === false && dias <= 7) return { texto: `Tu suscripción termina el ${fechaCorta(b.paid_until!)} y no se renovará.`, fuerte: false };
  return null;
}

function Suscripcion() {
  const { api, salon } = useSession();
  const toast = useToast();
  const [b, setB] = useState<Billing | null>(null);
  const [tienda, setTienda] = useState<Record<string, string>>({});
  const [plan, setPlan] = useState(PLAN_ANUAL);
  const [busy, setBusy] = useState(false);
  const loc = useLocation();
  const cargar = () => api.billing(salon!.id).then(setB).catch(() => setB(null));
  useEffect(() => { cargar(); precios().then(setTienda); }, [salon!.id]); // eslint-disable-line
  useEffect(() => { if (b && loc.hash === '#suscripcion') document.getElementById('suscripcion')?.scrollIntoView({ block: 'start' }); }, [b, loc.hash]);
  if (!b) return null;
  // Precio de cada plan: el de la tienda de Apple si se puede leer; si no, el de España
  const planes = PLANES.map((p) => ({ ...p, precio: tienda[p.id] ?? p.precio }));
  const elegido = planes.find((p) => p.id === plan)!;
  const mensual = planes.find((p) => p.id === PLAN_MENSUAL)!, anual = planes.find((p) => p.id === PLAN_ANUAL)!;
  const puede = puedeComprar || api.demo;
  async function activar(jws: string) {
    await api.activateSubscription(salon!.id, jws);
    await cargar();
    toast('Suscripción activada');
  }
  async function suscribir() {
    setBusy(true);
    try { await activar(api.demo ? `demo:${plan}` : await comprar(salon!.id, plan)); }
    catch (e) { const m = (e as Error).message ?? ''; if (!/cancel/i.test(m)) toast(m || 'No se ha podido completar la compra', true); }
    finally { setBusy(false); }
  }
  async function recuperar() {
    setBusy(true);
    try {
      const jws = api.demo ? null : await restaurar(salon!.id);
      if (!jws) toast('No hay ninguna suscripción de Glam Date en esta cuenta de Apple', true); else await activar(jws);
    } catch (e) { toast((e as Error).message, true); } finally { setBusy(false); }
  }
  const periodo = periodoDe(b.product_id);
  return (
    <div className="card col gap8" id="suscripcion">
      <p className="ey">Tu suscripción</p>
      {b.state === 'free' && <p style={{ margin: 0 }}><b>Gratis hasta el {fechaCorta(b.free_until)}.</b> Después, elige el plan mensual o el anual para seguir recibiendo reservas de tus clientas.</p>}
      {b.state === 'paid' && <p style={{ margin: 0 }}><b>Activa hasta el {fechaCorta(b.paid_until!)}.</b> {b.auto_renew ? `Plan ${periodo === 'año' ? 'anual: se renueva solo cada año' : 'mensual: se renueva solo cada mes'}.` : 'No se renovará: después tus clientas no podrán hacer reservas nuevas.'}</p>}
      {b.state === 'paid' && periodo === 'mes' && isNative && <p className="small soft" style={{ margin: 0 }}>¿Prefieres pagar una vez al año y ahorrarte 2 meses? Pásate al plan anual en «Cambiar o cancelar».</p>}
      {b.state === 'expired' && <p style={{ margin: 0 }}><b>{b.enforced ? 'Sin suscripción: tus clientas no pueden hacer reservas nuevas.' : 'Tu periodo gratis ha terminado.'}</b> Tus citas y tus datos siguen aquí; al suscribirte vuelve a funcionar todo.</p>}
      {puede ? (
        <>
          {b.state !== 'paid' && (
            <div className="planes" role="radiogroup" aria-label="Plan">
              {planes.map((p) => (
                <button key={p.id} type="button" role="radio" aria-checked={plan === p.id} className={'plan' + (plan === p.id ? ' on' : '')} onClick={() => setPlan(p.id)}>
                  <span className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                    <b>{p.nombre}</b>{p.nota && <span className="tag change_pending">{p.nota}</span>}
                  </span>
                  <span className="planPrecio">{p.precio} <span className="small soft">al {p.periodo}</span></span>
                </button>
              ))}
            </div>
          )}
          <div className="row gap8 wrap">
            {b.state !== 'paid' && <button className="btn sm" disabled={busy} onClick={suscribir}>{busy ? 'Un momento…' : `Suscribirme · ${elegido.precio} al ${elegido.periodo}`}</button>}
            {b.state === 'paid' && isNative && <button className="btn2 sm" onClick={() => gestionar().catch((e) => toast((e as Error).message, true))}>Cambiar o cancelar</button>}
            <button className="btn3" disabled={busy} onClick={recuperar}>Restaurar compras</button>
          </div>
          <p className="small soft" style={{ margin: 0 }}>Glam Date para centros: suscripción mensual de {mensual.precio} o anual de {anual.precio}. Se cobra en tu cuenta de Apple al confirmar y se renueva sola cada mes o cada año, según el plan, salvo que la canceles al menos 24 horas antes de que acabe el periodo, desde los ajustes de tu cuenta de Apple.{' '}
            <a href="https://juanradomenech.com/bd-condiciones" target="_blank" rel="noreferrer">Condiciones</a> · <a href="https://juanradomenech.com/bd-privacidad" target="_blank" rel="noreferrer">Privacidad</a> · <a href={EULA} target="_blank" rel="noreferrer">Términos de uso (EULA)</a></p>
        </>
      ) : <p className="small muted" style={{ margin: 0 }}>La suscripción (mensual o anual) se contrata desde la app de Glam Date en el iPhone.</p>}
    </div>
  );
}

// ───────── Señal al reservar (Stripe) ─────────
const PCTS = [0, 10, 20, 30, 50, 100];
function Senal() {
  const { api, salon, reload } = useSession();
  const toast = useToast();
  const [p, setP] = useState<Payments | null>(null);
  const [busy, setBusy] = useState(false);
  const loc = useLocation();
  const cargar = useCallback(async (preguntar = false) => {
    try {
      let x = await api.payments(salon!.id);
      // Vuelve de Stripe o aún no ha terminado: se pregunta a Stripe
      if (preguntar || (x.connected && !x.charges_enabled)) x = { ...x, ...(await api.refreshPayments(salon!.id)) };
      setP(x);
    } catch { setP(null); }
  }, [api, salon]);
  useEffect(() => { cargar(/[?&]stripe=/.test(location.search)); }, [salon!.id]); // eslint-disable-line
  useEffect(() => { if (p && loc.hash === '#senal') document.getElementById('senal')?.scrollIntoView({ block: 'start' }); }, [p, loc.hash]);
  if (!p) return null;
  const pct = salon!.deposit_pct ?? 0;
  async function conectar() {
    setBusy(true);
    try {
      const url = await api.connectPayments(salon!.id);
      if (url) await abrirFuera(url, () => cargar(true));
      else { await cargar(true); toast('Cuenta conectada'); }
    } catch (e) { toast((e as Error).message, true); } finally { setBusy(false); }
  }
  async function poner(n: number) {
    setBusy(true);
    try { await api.setDeposit(salon!.id, n); await reload(); toast(n ? `Señal del ${n} % al reservar` : 'Sin señal al reservar'); }
    catch (e) { toast((e as Error).message, true); } finally { setBusy(false); }
  }
  return (
    <div className="card col gap8" id="senal">
      <p className="ey">Señal al reservar</p>
      <p className="small" style={{ margin: 0 }}>Para que no se pierdan horas: tus clientas pagan una parte al reservar, con tarjeta, Apple Pay o Google Pay. El dinero va a tu cuenta de Stripe; Glam Date no se lleva nada (Stripe cobra su comisión por pago, en torno al 1,5 % + 0,25 €).</p>
      <p className="small soft" style={{ margin: 0 }}>Si la clienta cancela a tiempo ({salon!.cancel_hours} h antes) o tú rechazas o eliminas la cita, se le devuelve entera. Si no se presenta, te la quedas.</p>
      {!p.charges_enabled ? (
        <>
          {p.connected && <p className="small bad" style={{ margin: 0 }}>Tu cuenta de Stripe aún no puede cobrar: termina de rellenar tus datos.</p>}
          <div className="row gap8 wrap">
            <button className="btn sm" disabled={busy} onClick={conectar}>{busy ? 'Un momento…' : p.connected ? 'Seguir con Stripe' : 'Conectar con Stripe'}</button>
            {p.connected && <button className="btn3" disabled={busy} onClick={() => cargar(true)}>Comprobar</button>}
          </div>
          <p className="small soft" style={{ margin: 0 }}>Necesitas tus datos y una cuenta bancaria. Si ya tienes Stripe, entra con tu cuenta.</p>
        </>
      ) : (
        <>
          <span className="small soft" id="senal-pct">Cuánto pagan al reservar</span>
          <div className="row gap8 wrap" role="group" aria-labelledby="senal-pct">
            {PCTS.map((n) => <button key={n} type="button" disabled={busy} className={'chip' + (pct === n ? ' on' : '')} aria-pressed={pct === n} onClick={() => n !== pct && poner(n)}>{n ? `${n} %` : 'Sin señal'}</button>)}
          </div>
          <p className="small soft" style={{ margin: 0 }}>{pct ? `Ahora: ${pct} % del total de cada reserva.` : 'Ahora tus clientas reservan sin pagar nada.'} Los cobros y las devoluciones los ves en <a href="https://dashboard.stripe.com" target="_blank" rel="noreferrer">tu panel de Stripe</a>.</p>
        </>
      )}
    </div>
  );
}

/** Enlace y QR de la peluquería, para que las clientas la encuentren */
function ShareSalon() {
  const { salon } = useSession();
  const toast = useToast();
  const [qr, setQr] = useState<string | null>(null);
  const url = salonLink(salon!.slug);
  useEffect(() => { QRCode.toDataURL(url, { margin: 1, width: 600, errorCorrectionLevel: 'M' }).then(setQr).catch(() => setQr(null)); }, [url]);
  async function share() {
    const r = await shareLink(salon!.name, `Reserva tu cita en ${salon!.name} con Glam Date:`, url);
    if (r === 'copied') toast('Enlace copiado');
  }
  return (
    <div className="card col gap8">
      <p className="ey">Tu enlace y tu QR</p>
      <p className="small muted" style={{ margin: 0 }}>Compártelo por WhatsApp o pon el QR en el mostrador: quien lo abra entra directamente en {salon!.name}. También pueden buscarte en la app por tu nombre, tu pueblo o el código <b>{salon!.slug}</b>.</p>
      {salon!.status !== 'active' && <p className="small bad" style={{ margin: 0 }}>Funcionará cuando Glam Date apruebe tu centro.</p>}
      <p className="linkbox" style={{ margin: 0 }}>{url}</p>
      <div className="row gap8 wrap">
        <button className="btn sm" onClick={share}>Compartir enlace</button>
        {qr && <a className="btn2 sm" href={qr} download={`QR ${salon!.name}.png`}>Descargar QR</a>}
      </div>
      {qr && <img className="qr" src={qr} alt={`Código QR de ${salon!.name}`} />}
    </div>
  );
}

// ───────── Resumen ─────────
export function Stats() {
  const { api, salon } = useSession();
  const tz = salon!.timezone;
  const [period, setPeriod] = useState<'day' | 'week' | 'month'>('week');
  const [list, setList] = useState<Appointment[] | null>(null);
  const today = hoy(tz);
  const [from, to] = useMemo(() => {
    if (period === 'day') return [today, sumaDias(today, 1)];
    if (period === 'week') { const m = sumaDias(today, 1 - isoDow(today)); return [m, sumaDias(m, 7)]; }
    const m = today.slice(0, 8) + '01'; const n = new Date(m + 'T12:00:00Z'); n.setUTCMonth(n.getUTCMonth() + 1);
    return [m, n.toISOString().slice(0, 10)];
  }, [period, today]);
  useEffect(() => { setList(null); api.agenda(salon!.id, instante(from, '00:00', tz), instante(to, '00:00', tz)).then(setList); }, [api, salon, from, to, tz]);
  const act = (list ?? []).filter((a) => ['confirmed', 'change_pending', 'done'].includes(a.status));
  const top = new Map<string, number>();
  act.forEach((a) => a.services.forEach((s) => top.set(s.name, (top.get(s.name) ?? 0) + 1)));
  const topList = [...top.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const nos = (list ?? []).filter((a) => a.status === 'no_show').length;
  const canc = (list ?? []).filter((a) => ['cancelled', 'rejected'].includes(a.status)).length;
  return (
    <>
      <div className="row wrap between" style={{ alignItems: 'flex-end' }}>
        <div><p className="ey">Resumen</p><h1 className="sf" style={{ fontSize: 34, marginTop: 6 }}>{period === 'day' ? 'Hoy' : period === 'week' ? 'Esta semana' : 'Este mes'}</h1></div>
        <div className="row">{(['day', 'week', 'month'] as const).map((p) => <button key={p} className={'chip' + (p === period ? ' on' : '')} onClick={() => setPeriod(p)}>{p === 'day' ? 'Hoy' : p === 'week' ? 'Semana' : 'Mes'}</button>)}</div>
      </div>
      {list === null ? <Spinner /> : (
        <>
          <div className="stats">
            <div className="card"><p className="small muted" style={{ margin: 0 }}>Citas</p><p className="num">{act.length}</p></div>
            <div className="card"><p className="small muted" style={{ margin: 0 }}>Facturación estimada</p><p className="num">{euros(act.reduce((s, a) => s + a.price_cents, 0))}</p></div>
            <div className="card"><p className="small muted" style={{ margin: 0 }}>Horas reservadas</p><p className="num">{duracion(act.reduce((s, a) => s + a.minutes, 0))}</p></div>
            <div className="card"><p className="small muted" style={{ margin: 0 }}>No vinieron · canceladas</p><p className="num">{nos} · {canc}</p></div>
            <div className="card"><p className="small muted" style={{ margin: 0 }}>Productos reservados</p><p className="num">{act.reduce((s, a) => s + (a.products ?? []).reduce((x, p) => x + p.qty, 0), 0)} · {euros(act.reduce((s, a) => s + (a.products ?? []).reduce((x, p) => x + p.qty * p.price_cents, 0), 0))}</p></div>
            <div className="card"><p className="small muted" style={{ margin: 0 }}>Descuentos aplicados</p><p className="num">{euros(act.reduce((s, a) => s + (a.discount_cents ?? 0), 0))}</p></div>
          </div>
          <div className="card col gap8">
            <p className="ey">Servicios más pedidos</p>
            {!topList.length && <p className="muted small" style={{ margin: 0 }}>Aún no hay citas en este periodo.</p>}
            {topList.map(([n, c]) => <div key={n} className="row between"><span>{n}</span><span className="muted">{c}</span></div>)}
          </div>
          <p className="small soft" style={{ margin: 0 }}>La facturación es una estimación con los precios de la app (el cobro se hace en el centro).</p>
        </>
      )}
    </>
  );
}

export function PanelHome() { const nav = useNavigate(); useEffect(() => nav('/panel', { replace: true }), [nav]); return null; }
