import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';
import { diaCorto, diaHora, diaLargo, duracion, ESTADO, euros, hora, hoy, precio, sumaDias, telefonoBonito } from '../../lib/format';
import { useBooking, useSession } from '../../lib/session';
import type { Appointment, Notice, Service } from '../../lib/types';
import { CatIcon, DemoBar, downloadIcs, Icon, Logo, Sheet, SlotPicker, Spinner, tileColor, useToast } from '../../components/ui';

// ───────── datos de la clienta (citas y avisos), con actualización en vivo ─────────
function useMine() {
  const { api, salon } = useSession();
  const [appts, setAppts] = useState<Appointment[] | null>(null);
  const [notices, setNotices] = useState<Notice[]>([]);
  const load = useCallback(async () => {
    if (!salon) return;
    const [a, n] = await Promise.all([api.myAppointments(salon.id), api.myNotices()]);
    setAppts(a); setNotices(n);
  }, [api, salon]);
  useEffect(() => { load(); if (!salon) return; return api.watch(salon.id, load); }, [api, salon, load]);
  const now = Date.now();
  const upcoming = (appts ?? []).filter((a) => ['confirmed', 'change_pending'].includes(a.status) && Date.parse(a.starts_at) + a.minutes * 60000 > now)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  return { appts, notices, upcoming, load };
}

export function ClientLayout() {
  const loc = useLocation();
  const { notices } = useMine();
  const { isAdmin } = useSession();
  const unread = notices.some((n) => !n.read_at);
  const flow = ['/servicios', '/hora', '/resumen'].includes(loc.pathname);
  return (
    <div className="app">
      <DemoBar />
      <header className="top">
        <span style={{ width: 44 }} />
        <Logo />
        <Link to="/avisos" className="iconbtn" aria-label={unread ? 'Avisos (hay nuevos)' : 'Avisos'}><Icon n="bell" />{unread && <span className="dot" />}</Link>
      </header>
      <main className="main"><Outlet /></main>
      {!flow && (
        <nav className="nav" aria-label="Menú">
          <NavLink to="/" end><Icon n="home" />Inicio</NavLink>
          <NavLink to="/servicios"><Icon n="scissors" />Reservar</NavLink>
          <NavLink to="/citas"><Icon n="cal" />Mis citas</NavLink>
          {isAdmin && <NavLink to="/panel"><Icon n="panel" />Panel</NavLink>}
          <NavLink to="/cuenta"><Icon n="user" />Cuenta</NavLink>
        </nav>
      )}
    </div>
  );
}

// ───────── tarjeta de una cita (con aviso de cambio pendiente) ─────────
function ApptCard({ a, onChanged }: { a: Appointment; onChanged: () => void }) {
  const { api, salon } = useSession();
  const booking = useBooking();
  const toast = useToast();
  const nav = useNavigate();
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const tz = salon!.timezone;
  const late = Date.parse(a.starts_at) < Date.now() + salon!.cancel_hours * 3600000;
  const pending = a.status === 'change_pending';
  async function run(fn: () => Promise<void>, ok: string) {
    setBusy(true);
    try { await fn(); toast(ok); onChanged(); } catch (e) { toast((e as Error).message, true); } finally { setBusy(false); setAsk(false); }
  }
  return (
    <div className={pending ? '' : 'card'} style={pending ? { border: '1px solid var(--ink)', padding: 18 } : undefined}>
      <div className="col gap8">
        {pending ? (
          <>
            <p className="ey earth">{salon!.name} ha cambiado tu cita</p>
            {a.prev_starts_at && <p className="muted small" style={{ margin: 0, textDecoration: 'line-through' }}>{diaHora(a.prev_starts_at, tz)}</p>}
            <p className="sf" style={{ fontSize: 24, lineHeight: 1.15 }}>{diaHora(a.starts_at, tz)}</p>
          </>
        ) : (
          <>
            <div className="row between"><p className="ey">Tu próxima cita</p><span className="ey sm earth">{a.changed_by_salon ? `Cambiada por ${salon!.name}` : ESTADO[a.status]}</span></div>
            <p className="sf" style={{ fontSize: 28, lineHeight: 1.1 }}>{diaCorto(a.starts_at, tz)} · {hora(a.starts_at, tz)}</p>
          </>
        )}
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>{a.services.map((s) => s.name).join(', ')}</p>
        <p style={{ margin: 0, fontSize: 14, fontWeight: 500 }}>{duracion(a.minutes)} · {euros(a.price_cents)}</p>
        {pending ? (
          <div className="row" style={{ marginTop: 6 }}>
            <button className="btn grow" disabled={busy} onClick={() => run(() => api.acceptChange(a.id), 'Cambio aceptado')}>Aceptar</button>
            <button className="btn2 grow" disabled={busy} onClick={() => setAsk(true)}>Cancelar cita</button>
          </div>
        ) : late ? (
          <p className="small soft" style={{ margin: '6px 0 0' }}>Para cambiarla o cancelarla, llama a la peluquería{salon!.phone ? ` (${salon!.phone})` : ''}.</p>
        ) : (
          <div className="row" style={{ marginTop: 6 }}>
            <button className="btn2 grow" onClick={() => { booking.beginReschedule(a.id, a.services.map((s) => s.service_id!).filter(Boolean), a.note); nav('/servicios'); }}>Cambiar</button>
            <button className="btn2 grow" onClick={() => setAsk(true)}>Cancelar</button>
          </div>
        )}
        <button className="btn3" style={{ alignSelf: 'flex-start', paddingLeft: 0 }}
          onClick={() => downloadIcs({ start: a.starts_at, minutes: a.minutes, title: `Peluquería ${salon!.name}`, where: salon!.address ?? salon!.name, desc: a.services.map((s) => s.name).join(', ') })}>
          Añadir a mi calendario
        </button>
      </div>
      {ask && (
        <Sheet title="¿Cancelar la cita?" onClose={() => setAsk(false)}>
          <p style={{ margin: 0 }}>{diaHora(a.starts_at, tz)} · {a.services.map((s) => s.name).join(', ')}</p>
          <p className="muted small" style={{ margin: 0 }}>El hueco quedará libre para otra clienta.</p>
          <button className="btn danger block" disabled={busy} onClick={() => run(() => api.cancel(a.id), 'Cita cancelada')}>Sí, cancelar</button>
          <button className="btn2 block" onClick={() => setAsk(false)}>No, mantenerla</button>
        </Sheet>
      )}
    </div>
  );
}

function ServiceCard({ s, on, onToggle }: { s: Service; on: boolean; onToggle: () => void }) {
  return (
    <div className="col gap4">
      <div className="tile" style={{ background: tileColor(s.category) }}>
        <CatIcon cat={s.category} />
        {on && <span className="badge">EN TU CITA</span>}
      </div>
      <p className="ey sm soft" style={{ marginTop: 4 }}>{s.category}</p>
      <p style={{ margin: 0, fontSize: 15, lineHeight: 1.25, minHeight: 38 }}>{s.name}</p>
      <p style={{ margin: '0 0 4px', fontSize: 13 }} className="muted">{duracion(s.minutes)} · <b style={{ color: 'var(--ink)', fontWeight: 600 }}>{precio(s.price_cents, s.price_from)}</b></p>
      <button className={'add' + (on ? ' on' : '')} onClick={onToggle} aria-pressed={on} aria-label={`${on ? 'Quitar' : 'Añadir'} ${s.name}`}>{on ? 'Añadido ✓' : 'Añadir'}</button>
    </div>
  );
}

// ───────── Inicio ─────────
export function Home() {
  const { salon, services, user } = useSession();
  const booking = useBooking();
  const nav = useNavigate();
  const { upcoming, notices, load, appts } = useMine();
  const lastRejected = notices.find((n) => n.kind === 'rejected' && !n.read_at);
  const top = useMemo(() => {
    // Lo más reservado: los servicios que más aparecen en sus citas; si no hay, los primeros de cada categoría
    const seen = new Map<string, number>();
    (appts ?? []).forEach((a) => a.services.forEach((s) => s.service_id && seen.set(s.service_id, (seen.get(s.service_id) ?? 0) + 1)));
    const visible = services.filter((s) => s.visible);
    const firstOfCat = [...new Map(visible.map((s) => [s.category, s])).values()];
    const mine = visible.filter((s) => seen.has(s.id)).sort((a, b) => seen.get(b.id)! - seen.get(a.id)!);
    return [...new Set([...mine, ...firstOfCat, ...visible])].slice(0, 6);
  }, [services, appts]);
  if (!salon) return <Spinner />;
  return (
    <>
      {salon.banner_title && (
        <div className="hero">
          {salon.banner_eyebrow && <p className="ey earth">{salon.banner_eyebrow}</p>}
          <h1 className="sf" style={{ fontSize: 38, lineHeight: 1.02 }}>{salon.banner_title}</h1>
          {salon.banner_text && <p style={{ margin: 0, fontSize: 15, color: '#4a4340' }}>{salon.banner_text}</p>}
          <button className="btn" style={{ alignSelf: 'flex-start', marginTop: 6 }} onClick={() => { booking.reset(); nav('/servicios'); }}>Reservar</button>
        </div>
      )}
      <div className="pad col gap16" style={{ paddingBottom: 8 }}>
        <h2 className="sf" style={{ fontSize: 30 }}>Hola, {user?.name}</h2>
        {lastRejected && (
          <div className="card col gap8">
            <p className="ey bad">{lastRejected.title}</p>
            <p style={{ margin: 0, fontSize: 15, color: '#4a4340' }}>{lastRejected.body}</p>
            <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => { booking.reset(); nav('/servicios'); }}>Reservar otra hora</button>
          </div>
        )}
        {appts === null ? <Spinner /> : upcoming.length ? upcoming.map((a) => <ApptCard key={a.id} a={a} onChanged={load} />) : (
          <div className="card"><p style={{ margin: 0 }} className="muted">No tienes ninguna cita pendiente.</p></div>
        )}
        <div className="row between" style={{ marginTop: 8, alignItems: 'baseline' }}>
          <h2 className="sf" style={{ fontSize: 24 }}>{(appts ?? []).length ? 'Tus favoritos' : 'Nuestros servicios'}</h2>
          <Link to="/servicios" className="ey sm" style={{ textDecoration: 'underline' }}>Ver todo</Link>
        </div>
      </div>
      <div className="carousel">
        {top.map((s) => (
          <div key={s.id} style={{ flex: 'none', width: 150 }}>
            <ServiceCard s={s} on={booking.selected.includes(s.id)} onToggle={() => { if (!booking.selected.includes(s.id)) booking.toggle(s.id); nav('/servicios'); }} />
          </div>
        ))}
      </div>
    </>
  );
}

// ───────── Servicios (con «cesta») ─────────
export function Services() {
  const { services } = useSession();
  const booking = useBooking();
  const nav = useNavigate();
  const visible = services.filter((s) => s.visible);
  const cats = ['Todo', ...new Set(visible.map((s) => s.category))];
  const [cat, setCat] = useState('Todo');
  const chosen = visible.filter((s) => booking.selected.includes(s.id));
  const mins = chosen.reduce((a, s) => a + s.minutes, 0);
  const cents = chosen.reduce((a, s) => a + s.price_cents, 0);
  return (
    <>
      <div className="pad" style={{ paddingBottom: 0 }}>
        {booking.rescheduleId && <p className="ey earth" style={{ marginBottom: 8 }}>Cambiando tu cita</p>}
        <h1 className="sf" style={{ fontSize: 32, lineHeight: 1.05 }}>Nuestros servicios</h1>
        <p className="muted" style={{ margin: '6px 0 0', fontSize: 14 }}>Añade todos los que quieras a tu cita.</p>
      </div>
      <div className="tabs" role="tablist" style={{ padding: '8px 20px 0' }}>
        {cats.map((c) => <button key={c} role="tab" aria-selected={c === cat} className={'tab' + (c === cat ? ' on' : '')} onClick={() => setCat(c)}>{c}</button>)}
      </div>
      <div className="grid2" style={{ padding: '18px 20px 24px' }}>
        {visible.filter((s) => cat === 'Todo' || s.category === cat).map((s) => (
          <ServiceCard key={s.id} s={s} on={booking.selected.includes(s.id)} onToggle={() => booking.toggle(s.id)} />
        ))}
      </div>
      <div className="foot">
        <div className="row between" style={{ alignItems: 'baseline' }}>
          <span className="ey">Tu selección ({chosen.length})</span>
          <span style={{ fontSize: 15 }}>{duracion(mins)} · <b style={{ fontWeight: 600 }}>{euros(cents)}</b></span>
        </div>
        <div className="row">
          {booking.rescheduleId && <button className="btn2" onClick={() => { booking.reset(); nav('/'); }}>Salir</button>}
          <button className="btn grow" disabled={!chosen.length} onClick={() => nav('/hora')}>Elegir día y hora</button>
        </div>
      </div>
    </>
  );
}

// ───────── Día y hora ─────────
export function Slots() {
  const { api, salon, services } = useSession();
  const booking = useBooking();
  const toast = useToast();
  const nav = useNavigate();
  const [slots, setSlots] = useState<string[] | null>(null);
  const [from, setFrom] = useState(hoy());
  const DAYS = 21;
  const chosen = services.filter((s) => booking.selected.includes(s.id));
  const mins = chosen.reduce((a, s) => a + s.minutes, 0);
  useEffect(() => {
    if (!salon || !booking.selected.length) { nav('/servicios', { replace: true }); return; }
    setSlots(null);
    api.slots(salon.id, booking.selected, from, DAYS, booking.rescheduleId).then(setSlots).catch((e) => { toast(e.message, true); setSlots([]); });
  }, [salon, from, booking.selected.join()]); // eslint-disable-line
  const maxFrom = sumaDias(hoy(), (salon?.max_days ?? 60) - DAYS);
  return (
    <>
      <div className="pad col gap16">
        <h1 className="sf" style={{ fontSize: 32, lineHeight: 1.05 }}>Elige día y hora</h1>
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>Solo verás los días con hueco para {duracion(mins)}.</p>
        {slots === null ? <Spinner /> : <SlotPicker slots={slots} value={booking.start} onChange={booking.setStart} from={from} days={DAYS} tz={salon!.timezone} />}
        <div className="row between">
          <button className="btn3" disabled={from <= hoy()} onClick={() => setFrom(from <= hoy() ? hoy() : sumaDias(from, -DAYS))} style={{ visibility: from > hoy() ? 'visible' : 'hidden' }}>‹ Días anteriores</button>
          {from < maxFrom && <button className="btn3" onClick={() => setFrom(sumaDias(from, DAYS))}>Más días ›</button>}
        </div>
      </div>
      <div className="foot" style={{ flexDirection: 'row' }}>
        <button className="btn2" onClick={() => nav('/servicios')} style={{ width: 110 }}>Atrás</button>
        <button className="btn grow" disabled={!booking.start} onClick={() => nav('/resumen')}>Continuar</button>
      </div>
    </>
  );
}

// ───────── Resumen y confirmar ─────────
export function Summary() {
  const { api, salon, services } = useSession();
  const booking = useBooking();
  const toast = useToast();
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!booking.start) nav('/hora', { replace: true }); }, []); // eslint-disable-line
  if (!booking.start || !salon) return null;
  const chosen = booking.selected.map((id) => services.find((s) => s.id === id)!).filter(Boolean);
  const mins = chosen.reduce((a, s) => a + s.minutes, 0);
  const cents = chosen.reduce((a, s) => a + s.price_cents, 0);
  const anyFrom = chosen.some((s) => s.price_from);
  async function confirm() {
    setBusy(true);
    try {
      let id = booking.rescheduleId;
      if (id) await api.reschedule(id, booking.selected, booking.start!, booking.note);
      else id = await api.book(salon!.id, booking.selected, booking.start!, booking.note);
      const changed = !!booking.rescheduleId;
      nav(`/hecho/${id}`, { replace: true, state: { changed } });
      booking.reset();
    } catch (e) {
      toast((e as Error).message, true);
      if (/no está libre/.test((e as Error).message)) { booking.setStart(null); nav('/hora'); }
      setBusy(false);
    }
  }
  return (
    <>
      <div className="pad col gap16">
        <h1 className="sf" style={{ fontSize: 32, lineHeight: 1.05 }}>{booking.rescheduleId ? 'Tu cita, cambiada' : 'Tu cita'}</h1>
        <div className="nudebox"><p className="ey earth">Día y hora</p><p className="sf" style={{ fontSize: 26, marginTop: 6 }}>{diaHora(booking.start, salon.timezone)}</p></div>
        <div className="col">
          {chosen.map((s) => (
            <div key={s.id} className="line" style={{ fontSize: 15 }}>
              <span>{s.name}<span className="soft" style={{ display: 'block', fontSize: 12 }}>{duracion(s.minutes)}</span></span>
              <span style={{ fontWeight: 500 }}>{precio(s.price_cents, s.price_from)}</span>
            </div>
          ))}
          <div className="row between" style={{ padding: '14px 0 4px', fontSize: 16, fontWeight: 600 }}><span>Total · {duracion(mins)}</span><span>{anyFrom ? 'desde ' : ''}{euros(cents)}</span></div>
          <p className="soft" style={{ margin: 0, fontSize: 12 }}>Pagas en la peluquería.</p>
        </div>
        <label htmlFor="nota" className="ey">Nota para la peluquera (opcional)</label>
        <textarea id="nota" className="box" maxLength={300} placeholder="Traigo foto de referencia…" value={booking.note} onChange={(e) => booking.setNote(e.target.value)} />
        <p className="soft small" style={{ margin: 0 }}>Puedes cambiarla o cancelarla hasta {salon.cancel_hours} h antes desde la app.</p>
      </div>
      <div className="foot" style={{ flexDirection: 'row' }}>
        <button className="btn2" onClick={() => nav('/hora')} style={{ width: 110 }}>Atrás</button>
        <button className="btn grow" disabled={busy} onClick={confirm}>{busy ? 'Reservando…' : booking.rescheduleId ? 'Guardar cambio' : 'Confirmar reserva'}</button>
      </div>
    </>
  );
}

// ───────── Confirmada ─────────
export function Done() {
  const { id } = useParams();
  const { salon } = useSession();
  const loc = useLocation();
  const { appts } = useMine();
  const a = appts?.find((x) => x.id === id);
  if (!salon || !a) return <Spinner />;
  return (
    <>
      <div className="hero" style={{ alignItems: 'center', textAlign: 'center', padding: '56px 24px 40px', gap: 12 }}>
        <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1" aria-hidden="true"><circle cx="12" cy="12" r="10.5" /><path d="M7.5 12.5l3 3 6-6.5" /></svg>
        <p className="ey earth">{(loc.state as { changed?: boolean } | null)?.changed ? 'Cita cambiada' : 'Reserva confirmada'}</p>
        <h1 className="sf" style={{ fontSize: 34, lineHeight: 1.05 }}>{diaLargo(a.starts_at, salon.timezone).replace(/^./, (c) => c.toUpperCase())}<br /><i>a las {hora(a.starts_at, salon.timezone)}</i></h1>
      </div>
      <div className="pad col gap12 center" style={{ paddingTop: 24 }}>
        <p className="muted" style={{ margin: 0 }}>{a.services.map((s) => s.name).join(', ')}<br />{duracion(a.minutes)} · {euros(a.price_cents)}</p>
        <button className="btn2 block" onClick={() => downloadIcs({ start: a.starts_at, minutes: a.minutes, title: `Peluquería ${salon.name}`, where: salon.address ?? salon.name, desc: a.services.map((s) => s.name).join(', ') })}>Añadir a mi calendario</button>
        <Link to="/" className="btn block">Volver al inicio</Link>
      </div>
    </>
  );
}

// ───────── Mis citas ─────────
export function MyAppointments() {
  const { salon } = useSession();
  const { appts, upcoming, load } = useMine();
  if (!salon || appts === null) return <Spinner />;
  const ids = new Set(upcoming.map((a) => a.id));
  const past = appts.filter((a) => !ids.has(a.id));
  return (
    <div className="pad col gap12">
      <h1 className="sf" style={{ fontSize: 32 }}>Mis citas</h1>
      <p className="ey" style={{ marginTop: 6 }}>Próximas</p>
      {upcoming.length ? upcoming.map((a) => <ApptCard key={a.id} a={a} onChanged={load} />) : <p className="muted" style={{ margin: 0 }}>No tienes citas pendientes.</p>}
      <p className="ey" style={{ marginTop: 14 }}>Anteriores</p>
      {!past.length && <p className="muted" style={{ margin: 0 }}>Todavía ninguna.</p>}
      {past.map((a) => (
        <div key={a.id} className="line" style={{ alignItems: 'flex-start' }}>
          <div>
            <p style={{ margin: 0, fontSize: 15 }}>{diaHora(a.starts_at, salon.timezone)}</p>
            <p className="soft" style={{ margin: '3px 0 0', fontSize: 13 }}>{a.services.map((s) => s.name).join(', ')}</p>
            {a.status === 'rejected' && a.reject_reason && <p className="small muted" style={{ margin: '3px 0 0' }}>Motivo: {a.reject_reason}</p>}
          </div>
          <span className={'tag ' + a.status}>{ESTADO[a.status]}</span>
        </div>
      ))}
    </div>
  );
}

// ───────── Avisos ─────────
export function Notices() {
  const { api, salon } = useSession();
  const { notices, load } = useMine();
  useEffect(() => { const t = setTimeout(() => { api.markNoticesRead().then(load); }, 1500); return () => clearTimeout(t); }, [notices.length]); // eslint-disable-line
  return (
    <div className="pad col gap12">
      <h1 className="sf" style={{ fontSize: 32 }}>Avisos</h1>
      {!notices.length && <p className="muted" style={{ margin: 0 }}>Aquí verás si {salon?.name} cambia o no puede atender alguna de tus citas, y los recordatorios.</p>}
      {notices.map((n) => (
        <div key={n.id} className="line" style={{ flexDirection: 'column', gap: 4 }}>
          <div className="row between"><p className={'ey' + (n.kind === 'rejected' ? ' bad' : ' earth')}>{n.title}</p>{!n.read_at && <span className="tag change_pending">Nuevo</span>}</div>
          <p style={{ margin: 0, fontSize: 15 }}>{n.body}</p>
          <p className="soft" style={{ margin: 0, fontSize: 12 }}>{diaHora(n.created_at, salon?.timezone)}</p>
        </div>
      ))}
    </div>
  );
}

// ───────── Cuenta ─────────
export function Account() {
  const { api, user, salon, isAdmin, reload } = useSession();
  const toast = useToast();
  const [name, setName] = useState(user?.name ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [del, setDel] = useState(false);
  const dirty = name !== (user?.name ?? '') || email !== (user?.email ?? '');
  async function save() {
    if (name.trim().length < 2) return toast('Escribe tu nombre', true);
    try { await api.saveProfile({ name, email: email || null }); await reload(); toast('Guardado'); } catch (e) { toast((e as Error).message, true); }
  }
  return (
    <div className="pad col gap16">
      <h1 className="sf" style={{ fontSize: 32 }}>Mi cuenta</h1>
      {isAdmin && <Link to="/panel" className="btn block">Abrir el panel de la peluquería</Link>}
      <label className="ey sm soft" htmlFor="acc-n">Nombre</label>
      <input id="acc-n" className="inp" style={{ fontSize: 17 }} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
      <label className="ey sm soft" htmlFor="acc-e">Correo (opcional)</label>
      <input id="acc-e" className="inp" style={{ fontSize: 17 }} type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={120} />
      {dirty && <button className="btn" onClick={save}>Guardar</button>}
      <div><p className="ey sm soft">Móvil</p><p style={{ margin: '6px 0 0', fontSize: 17 }}>{telefonoBonito(user?.phone ?? null)}</p></div>
      {salon && (
        <div className="card col gap4">
          <p className="ey">{salon.name}</p>
          {salon.address && <p style={{ margin: 0 }}>{salon.address}</p>}
          {salon.phone && <a href={`tel:${salon.phone.replace(/\s/g, '')}`}>{salon.phone}</a>}
        </div>
      )}
      <hr className="hr" />
      <a href="https://juanradomenech.com/bd-privacidad.html" target="_blank" rel="noreferrer">Privacidad</a>
      <a href="https://juanradomenech.com/bd-condiciones.html" target="_blank" rel="noreferrer">Condiciones de uso</a>
      <button className="btn3" style={{ alignSelf: 'flex-start', paddingLeft: 0 }} onClick={() => api.signOut()}>Cerrar sesión</button>
      <button className="btn3 bad" style={{ alignSelf: 'flex-start', paddingLeft: 0, color: 'var(--bad)' }} onClick={() => setDel(true)}>Borrar mi cuenta</button>
      {del && (
        <Sheet title="¿Borrar tu cuenta?" onClose={() => setDel(false)}>
          <p style={{ margin: 0 }}>Se borrarán tu perfil, tus citas y tus avisos. No se puede deshacer.</p>
          <button className="btn danger block" onClick={async () => { try { await api.deleteAccount(); } catch (e) { toast((e as Error).message, true); } }}>Sí, borrar mi cuenta</button>
          <button className="btn2 block" onClick={() => setDel(false)}>No</button>
        </Sheet>
      )}
    </div>
  );
}
