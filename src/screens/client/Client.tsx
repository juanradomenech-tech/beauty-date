import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';
import { diaCorto, diaHora, diaLargo, duracion, ESTADO, euros, hora, hoy, parts, precio, SENAL, sumaDias, telefonoBonito } from '../../lib/format';
import { abrirFuera, cerrarFuera } from '../../lib/native';
import { useBooking, useSession } from '../../lib/session';
import type { Appointment, Notice, Product, Promotion, Quote, Service } from '../../lib/types';
import { conPrecio, cotizar, etiquetaDescuento, fechasPromo, noCaducada, normalizaCodigo, resumenPromo, senal } from '../../lib/precios';
import { SalonSwitcher } from './Salones';
import { CatIcon, DemoBar, ServiceArt, downloadIcs, FavButton, Icon, Logo, Sheet, SlotPicker, Spinner, Stepper, tileColor, useToast } from '../../components/ui';

/** «Corte mujer, Matiz + Champú ×2» */
export const textoCita = (a: Appointment) =>
  [a.services.map((s) => s.name).join(', '), (a.products ?? []).map((p) => p.name + (p.qty > 1 ? ' ×' + p.qty : '')).join(', ')].filter(Boolean).join(' + ');
const ahorro = (a: Appointment) => (a.discount_cents > 0 ? ` · ahorras ${euros(a.discount_cents)}` : '');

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
  // Mientras se devuelve una señal, se vuelve a mirar cada pocos segundos (la hace el servidor con Stripe)
  const devolviendo = (appts ?? []).some((a) => a.deposit_status === 'refund_pending');
  useEffect(() => { if (!devolviendo) return; const t = setInterval(load, 4000); return () => clearInterval(t); }, [devolviendo, load]);
  const now = Date.now();
  const upcoming = (appts ?? []).filter((a) => (['confirmed', 'change_pending'].includes(a.status) || (a.status === 'pending_payment' && Date.parse(a.hold_until ?? '') > now))
      && Date.parse(a.starts_at) + a.minutes * 60000 > now)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  return { appts, notices, upcoming, load };
}

export function ClientLayout() {
  const loc = useLocation();
  const { notices } = useMine();
  const { isAdmin } = useSession();
  const [switcher, setSwitcher] = useState(false);
  const unread = notices.some((n) => !n.read_at);
  const flow = ['/servicios', '/hora', '/resumen'].includes(loc.pathname);
  return (
    <div className="app">
      <DemoBar />
      <header className="top">
        <span style={{ width: 44 }} />
        <Logo onSub={() => setSwitcher(true)} />
        {/* La clienta tiene los avisos en la barra de abajo; quien lleva el centro, aquí (su barra lleva «Panel») */}
        {isAdmin || flow
          ? <Link to="/avisos" className="iconbtn" aria-label={unread ? 'Avisos (hay nuevos)' : 'Avisos'}><Icon n="bell" />{unread && <span className="dot" />}</Link>
          : <span style={{ width: 44 }} />}
      </header>
      <main className="main"><SalonPendiente /><Outlet /></main>
      {switcher && <SalonSwitcher onClose={() => setSwitcher(false)} />}
      {!flow && (
        <nav className="nav" aria-label="Menú">
          <NavLink to="/" end><Icon n="home" />Inicio</NavLink>
          <NavLink to="/citas"><Icon n="cal" />Mis citas</NavLink>
          {/* «Reservar», en el centro y destacado */}
          <NavLink to="/servicios" className="reservar"><span className="reservarBtn"><Icon n="scissors" /></span>Reservar</NavLink>
          {isAdmin
            ? <NavLink to="/panel"><Icon n="panel" />Panel</NavLink>
            : <NavLink to="/avisos" aria-label={unread ? 'Avisos (hay nuevos)' : 'Avisos'}><span className="navIco"><Icon n="bell" />{unread && <span className="dot" />}</span>Avisos</NavLink>}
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
  if (a.status === 'pending_payment') return (
    <div style={{ border: '1px solid var(--ink)', padding: 18 }} className="col gap8">
      <p className="ey earth">Falta pagar la señal</p>
      <p className="sf" style={{ fontSize: 24, lineHeight: 1.15 }}>{diaHora(a.starts_at, tz)}</p>
      <p className="muted" style={{ margin: 0, fontSize: 14 }}>{textoCita(a)}</p>
      <p className="small" style={{ margin: 0 }}>Te guardamos el hueco hasta las {hora(a.hold_until!, tz)}. Si no pagas la señal ({euros(a.deposit_cents ?? 0)}) antes, quedará libre.</p>
      <div className="row" style={{ marginTop: 6 }}>
        <Link to={`/pagar/${a.id}`} className="btn grow">Pagar {euros(a.deposit_cents ?? 0)}</Link>
        <button className="btn2 grow" disabled={busy} onClick={() => run(() => api.cancel(a.id), 'Reserva anulada')}>Anular</button>
      </div>
    </div>
  );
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
            <p className="sf" style={{ fontSize: 28, lineHeight: 1.1 }}>{diaCorto(a.starts_at, tz)}<span style={{ display: 'block' }}>a las {hora(a.starts_at, tz)}</span></p>
          </>
        )}
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>{textoCita(a)}</p>
        <p style={{ margin: 0, fontSize: 14, fontWeight: 500 }}>{duracion(a.minutes)} · {euros(a.price_cents)}<span className="disc" style={{ fontWeight: 400 }}>{ahorro(a)}</span></p>
        {a.deposit_status === 'paid' && a.deposit_cents && <p className="small soft" style={{ margin: 0 }}>Señal pagada: {euros(a.deposit_cents)}.{late ? ' Si no vienes, el centro se la queda.' : ` Si cancelas hasta ${salon!.cancel_hours} h antes, te la devolvemos.`}</p>}
        {pending ? (
          <div className="row" style={{ marginTop: 6 }}>
            <button className="btn grow" disabled={busy} onClick={() => run(() => api.acceptChange(a.id), 'Cambio aceptado')}>Aceptar</button>
            <button className="btn2 grow" disabled={busy} onClick={() => setAsk(true)}>Cancelar cita</button>
          </div>
        ) : late ? (
          <p className="small soft" style={{ margin: '6px 0 0' }}>Para cambiarla o cancelarla, llama al centro{salon!.phone ? ` (${salon!.phone})` : ''}.</p>
        ) : (
          <div className="row" style={{ marginTop: 6 }}>
            <button className="btn2 grow" onClick={() => { booking.beginReschedule(a.id, a.services.map((s) => s.service_id!).filter(Boolean), a.note, (a.products ?? []).filter((p) => p.product_id).map((p) => ({ id: p.product_id!, qty: p.qty })), a.coupon_code); nav('/servicios'); }}>Cambiar</button>
            <button className="btn2 grow" onClick={() => setAsk(true)}>Cancelar</button>
          </div>
        )}
        <button className="btn3" style={{ alignSelf: 'flex-start', paddingLeft: 0 }}
          onClick={() => downloadIcs({ start: a.starts_at, minutes: a.minutes, title: `Cita en ${salon!.name}`, where: salon!.address ?? salon!.name, desc: a.services.map((s) => s.name).join(', ') })}>
          Añadir a mi calendario
        </button>
      </div>
      {ask && (
        <Sheet title="¿Cancelar la cita?" onClose={() => setAsk(false)}>
          <p style={{ margin: 0 }}>{diaHora(a.starts_at, tz)} · {textoCita(a)}</p>
          <p className="muted small" style={{ margin: 0 }}>El hueco quedará libre para otra clienta.{a.deposit_status === 'paid' && a.deposit_cents ? ` Te devolvemos la señal (${euros(a.deposit_cents)}) a tu tarjeta; suele tardar entre 5 y 10 días.` : ''}</p>
          <button className="btn danger block" disabled={busy} onClick={() => run(() => api.cancel(a.id), 'Cita cancelada')}>Sí, cancelar</button>
          <button className="btn2 block" onClick={() => setAsk(false)}>No, mantenerla</button>
        </Sheet>
      )}
    </div>
  );
}

function Fav({ kind, id, name }: { kind: 's' | 'p'; id: string; name: string }) {
  const { isFav, toggleFav } = useSession();
  const toast = useToast();
  const on = isFav(kind, id);
  return <FavButton on={on} label={name} onClick={() => toggleFav(kind, id).then(() => toast(on ? 'Quitado de favoritos' : 'Guardado en favoritos'), (e) => toast((e as Error).message, true))} />;
}

function ServiceCard({ s, on, onToggle, deal }: { s: Service; on: boolean; onToggle: () => void; deal?: string | null }) {
  return (
    <div className="col gap4">
      <div className="tile" style={{ background: tileColor(s.category) }}>
        <ServiceArt image={s.image_url} cat={s.category} />
        {deal && <span className="badge l">{deal}</span>}
        {on && <span className="badge">EN TU CITA</span>}
        <Fav kind="s" id={s.id} name={s.name} />
      </div>
      <p className="ey sm soft" style={{ marginTop: 4 }}>{s.category}</p>
      <p style={{ margin: 0, fontSize: 15, lineHeight: 1.25, minHeight: 38 }}>{s.name}</p>
      <p style={{ margin: '0 0 4px', fontSize: 13 }} className="muted">{duracion(s.minutes)} · <b style={{ color: 'var(--ink)', fontWeight: 600 }}>{precio(s.price_cents, s.price_from)}</b></p>
      <button className={'add' + (on ? ' on' : '')} onClick={onToggle} aria-pressed={on} aria-label={`${on ? 'Quitar' : 'Añadir'} ${s.name}`}>{on ? 'Añadido ✓' : 'Añadir'}</button>
    </div>
  );
}

function ProductCard({ p, qty, onQty, deal }: { p: Product; qty: number; onQty: (n: number) => void; deal?: string | null }) {
  return (
    <div className="col gap4">
      <div className="tile" style={{ background: tileColor(p.category) }}>
        {p.image_url ? <img src={p.image_url} alt="" className="tileimg" loading="lazy" /> : <CatIcon cat="Producto" />}
        {/* Tocar la foto abre la ficha del producto */}
        <Link to={`/producto/${p.id}`} className="tilelink" aria-label={`Ver ${p.name}`} />
        {deal && p.in_stock && <span className="badge l">{deal}</span>}
        {!p.in_stock ? <span className="badge out">AGOTADO</span> : qty > 0 && <span className="badge">EN TU CITA</span>}
        <Fav kind="p" id={p.id} name={p.name} />
      </div>
      <p className="ey sm soft" style={{ marginTop: 4 }}>{p.brand ? `${p.brand} · ` : ''}{p.category}</p>
      <Link to={`/producto/${p.id}`} className="plink" style={{ margin: 0, fontSize: 15, lineHeight: 1.25, minHeight: 38 }}>{p.name}</Link>
      {p.description && <p className="soft clamp2" style={{ margin: 0, fontSize: 12, lineHeight: 1.35 }}>{p.description}</p>}
      <p style={{ margin: '0 0 4px', fontSize: 13 }}><b style={{ fontWeight: 600 }}>{euros(p.price_cents)}</b></p>
      {!p.in_stock ? <button className="add" disabled style={{ color: 'var(--soft)', borderColor: 'var(--line2)', cursor: 'default' }}>Agotado</button>
        : qty > 0 ? <Stepper value={qty} onChange={onQty} label={p.name} />
        : <button className="add" onClick={() => onQty(1)} aria-label={`Añadir ${p.name}`}>Añadir</button>}
    </div>
  );
}

// ───────── ficha de un producto ─────────
export function ProductDetail() {
  const { id } = useParams();
  const { products, promotions, salon } = useSession();
  const booking = useBooking();
  const nav = useNavigate();
  const p = products.find((x) => x.id === id && x.visible);
  if (!salon) return <Spinner />;
  if (!p) return (
    <div className="pad col gap16">
      <h1 className="sf" style={{ fontSize: 30 }}>Este producto ya no está disponible</h1>
      <Link to="/servicios" state={{ tab: PROD_TAB }} className="btn2 block">Ver los productos</Link>
    </div>
  );
  const today = hoy(salon.timezone);
  const deal = etiquetaDescuento('p', p.id, p.price_cents, promotions, today);
  const qty = booking.products.find((x) => x.id === p.id)?.qty ?? 0;
  const otros = products.filter((x) => x.visible && x.id !== p.id && x.category === p.category).slice(0, 6);
  return (
    <div className="col">
      <div className="pdimg" style={{ background: tileColor(p.category) }}>
        {p.image_url ? <img src={p.image_url} alt={p.name} /> : <CatIcon cat="Producto" size={72} />}
        <button className="iconbtn pdback" aria-label="Volver" onClick={() => (history.length > 1 ? nav(-1) : nav('/'))}><Icon n="back" /></button>
        {deal && p.in_stock && <span className="badge l" style={{ top: 'auto', bottom: 12, left: 12 }}>{deal}</span>}
        <Fav kind="p" id={p.id} name={p.name} />
      </div>
      <div className="pad col gap12">
        <p className="ey sm earth">{p.brand ? `${p.brand} · ` : ''}{p.category}</p>
        <h1 className="sf" style={{ fontSize: 34, lineHeight: 1.05 }}>{p.name}</h1>
        <p style={{ margin: 0, fontSize: 22 }}><b style={{ fontWeight: 600 }}>{euros(p.price_cents)}</b>{deal && p.in_stock && <span className="small earth" style={{ marginLeft: 10 }}>{deal} en tu cita</span>}</p>
        {p.description && <p style={{ margin: 0, fontSize: 16, lineHeight: 1.5, whiteSpace: 'pre-line' }}>{p.description}</p>}
        <p className="small muted" style={{ margin: 0 }}>Te lo tendrán preparado el día de tu cita y lo pagas en {salon.name}.</p>
        {!p.in_stock ? <p className="tag cancelled" style={{ alignSelf: 'flex-start' }}>Agotado ahora mismo</p>
          : qty > 0 ? (
            <div className="col gap12">
              <div className="row between" style={{ alignItems: 'center' }}><span className="ey">En tu cita</span><Stepper value={qty} onChange={(n) => booking.setQty(p.id, n)} label={p.name} /></div>
              <button className="btn block" onClick={() => nav(booking.selected.length ? '/hora' : '/servicios')}>{booking.selected.length ? 'Elegir día y hora' : 'Elegir servicios para tu cita'}</button>
            </div>
          ) : <button className="btn block" onClick={() => booking.setQty(p.id, 1)}>Añadir a mi cita</button>}
      </div>
      {otros.length > 0 && (
        <>
          <h2 className="sf pad" style={{ fontSize: 24, paddingTop: 12, paddingBottom: 12 }}>También de {p.category.toLowerCase()}</h2>
          <div className="carousel" style={{ paddingBottom: 24 }}>
            {otros.map((x) => (
              <div key={x.id} style={{ flex: 'none', width: 150 }}>
                <ProductCard p={x} qty={booking.products.find((c) => c.id === x.id)?.qty ?? 0} onQty={(n) => booking.setQty(x.id, n)} deal={etiquetaDescuento('p', x.id, x.price_cents, promotions, today)} />
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** Promociones que se enseñan a las clientas: descuentos y packs activos que no han caducado */
function usePromosPublicas() {
  const { promotions, services, products, salon } = useSession();
  const today = hoy(salon?.timezone);
  const rank = { highlight: 0, pack: 1, discount: 2, coupon: 3 } as const;
  return promotions.filter((p) => p.kind !== 'coupon' && noCaducada(p, today)
    && (p.kind === 'highlight' || p.items.every((it) => (it.service_id ? services.some((s) => s.id === it.service_id && s.visible) : products.some((x) => x.id === it.product_id && x.visible)))))
    // Destacados primero, luego packs y descuentos; dentro de cada tipo, lo más nuevo antes
    .sort((a, b) => rank[a.kind] - rank[b.kind] || b.created_at.localeCompare(a.created_at));
}

function PromoCard({ p }: { p: Promotion }) {
  const { services, products, salon } = useSession();
  const booking = useBooking();
  const nav = useNavigate();
  const today = hoy(salon?.timezone);
  const soon = p.starts_on && p.starts_on > today;
  const onlyProducts = p.items.length > 0 && p.items.every((it) => it.product_id);
  function addPack() {
    p.items.forEach((it) => {
      if (it.service_id && !booking.selected.includes(it.service_id)) booking.toggle(it.service_id);
      if (it.product_id) { const cur = booking.products.find((x) => x.id === it.product_id)?.qty ?? 0; booking.setQty(it.product_id, Math.max(cur, 1)); }
    });
    nav('/servicios', { state: { tab: onlyProducts ? 'Productos' : undefined } });
  }
  const outOfStock = p.items.some((it) => it.product_id && !products.find((x) => x.id === it.product_id)?.in_stock);
  // «Reservar» abre la pestaña de lo que anuncia (p. ej. Peinado)
  const firstSvc = services.find((s) => p.items.some((it) => it.service_id === s.id));
  const tab = onlyProducts ? 'Productos' : firstSvc?.category;
  const label = p.eyebrow || (p.kind === 'pack' ? 'Pack' : p.kind === 'discount' ? 'Descuento' : '');
  const when = soon ? fechasPromo(p) : p.ends_on ? fechasPromo({ starts_on: null, ends_on: p.ends_on }) : '';
  return (
    <div className={'promo' + (p.kind !== 'discount' ? ' pack' : '')}>
      {p.image_url && <div className="promoimg"><img src={p.image_url} alt="" loading="lazy" /></div>}
      <div className="promobody">
        {(label || when) && <div className="row between gap8"><span className={p.kind === 'highlight' ? 'ey earth' : 'kind'}>{label}</span><span className="ey sm soft">{when}</span></div>}
        <p className="sf" style={{ fontSize: p.kind === 'highlight' ? 30 : 24, lineHeight: 1.05 }}>{p.name}</p>
        {p.kind !== 'highlight' && <p style={{ margin: 0, fontSize: 15, fontWeight: 500 }}>{resumenPromo(p, services, products)}</p>}
        {p.description && <p className="muted" style={{ margin: 0, fontSize: 14 }}>{p.description}</p>}
        <span className="grow" />
        {p.kind === 'pack'
          ? <button className="btn sm" style={{ alignSelf: 'flex-start', marginTop: 4 }} disabled={outOfStock} onClick={addPack}>{outOfStock ? 'Agotado' : 'Añadir a mi cita'}</button>
          : <button className={(p.kind === 'highlight' ? 'btn' : 'btn2') + ' sm'} style={{ alignSelf: 'flex-start', marginTop: 4 }} onClick={() => { if (p.kind === 'highlight') booking.reset(); nav('/servicios', { state: { tab } }); }}>{onlyProducts ? 'Ver productos' : 'Reservar'}</button>}
        {soon && <p className="soft small" style={{ margin: 0 }}>Vale para citas a partir de esa fecha.</p>}
      </div>
    </div>
  );
}

// ───────── Inicio ─────────
export function Home() {
  const { salon, services, products, promotions, favorites, user, isAdmin } = useSession();
  const booking = useBooking();
  const nav = useNavigate();
  const { upcoming, notices, load, appts } = useMine();
  // Sus favoritos (lo último que guardó, primero)
  const favs = favorites.map((f) => f.service_id ? { kind: 's' as const, s: services.find((x) => x.id === f.service_id && x.visible) } : { kind: 'p' as const, p: products.find((x) => x.id === f.product_id && x.visible) })
    .filter((x) => ('s' in x ? x.s : x.p));
  const lastRejected = notices.find((n) => n.kind === 'rejected' && !n.read_at);
  const promos = usePromosPublicas();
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
      {promos.length > 0 && (
        <section aria-label="Promociones" className="promos">
          <div className="carousel snap" role="list">
            {promos.map((p) => <div key={p.id} role="listitem" className="promoslot"><PromoCard p={p} /></div>)}
          </div>
          {promos.length > 1 && <p className="soft small" style={{ margin: '-14px 20px 0', textAlign: 'right' }} aria-hidden>Desliza para ver más →</p>}
        </section>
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
          <h2 className="sf" style={{ fontSize: 24 }}>Tus favoritos</h2>
          <Link to="/servicios" state={favs.length ? { tab: FAV_TAB } : undefined} className="ey sm" style={{ textDecoration: 'underline' }}>Ver todo</Link>
        </div>
        {!favs.length && (
          <Link to="/servicios" className="card row gap12" style={{ alignItems: 'center', textDecoration: 'none', color: 'inherit', marginTop: -6 }}>
            <span className="fav on" style={{ position: 'static', flex: 'none', background: 'var(--nude)' }} aria-hidden><Icon n="heart" size={18} /></span>
            <span className="small"><b style={{ fontWeight: 600 }}>Aún no tienes favoritos.</b> Toca el corazón de cualquier servicio o producto y lo tendrás aquí.</span>
          </Link>
        )}
      </div>
      {favs.length > 0 ? (
        <div className="carousel">
          {favs.map((f) => (
            <div key={'s' in f ? f.s!.id : f.p!.id} style={{ flex: 'none', width: 150 }}>
              {'s' in f
                ? <ServiceCard s={f.s!} on={booking.selected.includes(f.s!.id)} onToggle={() => { if (!booking.selected.includes(f.s!.id)) booking.toggle(f.s!.id); nav('/servicios', { state: { tab: FAV_TAB } }); }} deal={etiquetaDescuento('s', f.s!.id, f.s!.price_cents, promotions, hoy(salon.timezone))} />
                : <ProductCard p={f.p!} qty={booking.products.find((x) => x.id === f.p!.id)?.qty ?? 0} onQty={(n) => booking.setQty(f.p!.id, n)} deal={etiquetaDescuento('p', f.p!.id, f.p!.price_cents, promotions, hoy(salon.timezone))} />}
            </div>
          ))}
        </div>
      ) : (
      <>
      <h2 className="sf pad" style={{ fontSize: 24, paddingTop: 8, paddingBottom: 12 }}>{(appts ?? []).length ? 'Lo que más reservas' : 'Nuestros servicios'}</h2>
      {!top.length && (
        <div className="pad" style={{ paddingTop: 0 }}>
          <p className="muted" style={{ margin: 0 }}>{isAdmin ? 'Aún no has puesto servicios.' : 'Este centro aún no tiene servicios para reservar.'}</p>
          {isAdmin && <Link to="/panel/servicios" className="btn2 sm" style={{ marginTop: 12 }}>Añadir mis servicios</Link>}
        </div>
      )}
      <div className="carousel">
        {top.map((s) => (
          <div key={s.id} style={{ flex: 'none', width: 150 }}>
            <ServiceCard s={s} on={booking.selected.includes(s.id)} onToggle={() => { if (!booking.selected.includes(s.id)) booking.toggle(s.id); nav('/servicios'); }} />
          </div>
        ))}
      </div>
      </>
      )}
    </>
  );
}

// ───────── Servicios y productos (con «cesta») ─────────
const PROD_TAB = 'Productos';
const FAV_TAB = '♥ Favoritos';
export function Services() {
  const { services, products, promotions, salon, isFav, favorites } = useSession();
  const booking = useBooking();
  const nav = useNavigate();
  const loc = useLocation();
  const visible = services.filter((s) => s.visible);
  const prods = products.filter((p) => p.visible);
  const cats = ['Todo', FAV_TAB, ...new Set(visible.map((s) => s.category)), ...(prods.length ? [PROD_TAB] : [])];
  const [cat, setCat] = useState<string>((loc.state as { tab?: string } | null)?.tab ?? 'Todo');
  const today = hoy(salon?.timezone);
  const chosen = visible.filter((s) => booking.selected.includes(s.id));
  const mins = chosen.reduce((a, s) => a + s.minutes, 0);
  const units = booking.products.reduce((a, p) => a + p.qty, 0);
  const est = cotizar({ services: chosen, products: conPrecio(booking.products, products), promos: promotions, day: booking.start ? parts(booking.start, salon?.timezone).date : today });
  return (
    <>
      <div className="pad" style={{ paddingBottom: 0 }}>
        {booking.rescheduleId && <p className="ey earth" style={{ marginBottom: 8 }}>Cambiando tu cita</p>}
        <h1 className="sf" style={{ fontSize: 32, lineHeight: 1.05 }}>{cat === PROD_TAB ? 'Nuestros productos' : cat === FAV_TAB ? 'Tus favoritos' : 'Nuestros servicios'}</h1>
        <p className="muted" style={{ margin: '6px 0 0', fontSize: 14 }}>{cat === PROD_TAB ? 'Te los preparamos para el día de tu cita y los pagas allí.' : 'Añade todos los que quieras a tu cita.'}</p>
      </div>
      <div className="tabs" role="tablist" style={{ padding: '8px 20px 0' }}>
        {cats.map((c) => <button key={c} role="tab" aria-selected={c === cat} className={'tab' + (c === cat ? ' on' : '')} onClick={() => setCat(c)}>{c}</button>)}
      </div>
      <div className="grid2" style={{ padding: '18px 20px 24px' }}>
        {cat === FAV_TAB ? <>
          {visible.filter((s) => isFav('s', s.id)).map((s) => (
            <ServiceCard key={s.id} s={s} on={booking.selected.includes(s.id)} onToggle={() => booking.toggle(s.id)} deal={etiquetaDescuento('s', s.id, s.price_cents, promotions, today)} />
          ))}
          {prods.filter((p) => isFav('p', p.id)).map((p) => (
            <ProductCard key={p.id} p={p} qty={booking.products.find((x) => x.id === p.id)?.qty ?? 0} onQty={(n) => booking.setQty(p.id, n)} deal={etiquetaDescuento('p', p.id, p.price_cents, promotions, today)} />
          ))}
          {!favorites.length && <p className="muted" style={{ gridColumn: '1 / -1', margin: 0 }}>Aún no has guardado ningún favorito. Toca el corazón de un servicio o producto.</p>}
        </> : cat === PROD_TAB
          ? prods.map((p) => (
            <ProductCard key={p.id} p={p} qty={booking.products.find((x) => x.id === p.id)?.qty ?? 0} onQty={(n) => booking.setQty(p.id, n)}
              deal={etiquetaDescuento('p', p.id, p.price_cents, promotions, today)} />
          ))
          : visible.filter((s) => cat === 'Todo' || s.category === cat).map((s) => (
            <ServiceCard key={s.id} s={s} on={booking.selected.includes(s.id)} onToggle={() => booking.toggle(s.id)}
              deal={etiquetaDescuento('s', s.id, s.price_cents, promotions, today)} />
          ))}
      </div>
      <div className="foot">
        <div className="row between" style={{ alignItems: 'baseline' }}>
          <span className="ey">Tu selección ({chosen.length + units})</span>
          <span style={{ fontSize: 15 }}>{mins > 0 && <>{duracion(mins)} · </>}
            {est.discount_cents > 0 && <span className="strike">{euros(est.subtotal_cents)}</span>} <b style={{ fontWeight: 600 }}>{euros(est.total_cents)}</b></span>
        </div>
        {!chosen.length && units > 0 && <p className="small soft" style={{ margin: 0 }}>Los productos van con una cita: añade al menos un servicio.</p>}
        <div className="row">
          {booking.rescheduleId && <button className="btn2" onClick={() => { booking.reset(); nav('/'); }}>Salir</button>}
          {cat !== PROD_TAB && prods.length > 0 && chosen.length > 0 && !units
            ? <button className="btn2" onClick={() => setCat(PROD_TAB)}>Productos</button> : null}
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
/** Mientras la peluquería no está aprobada no admite reservas de clientas: se avisa desde el principio */
function SalonPendiente() {
  const { salon, isAdmin, isPlatformAdmin } = useSession();
  if (!salon || salon.status === 'active') return null;
  const pausa = salon.status === 'suspended';
  return (
    <div className="salonbanner col gap8" role="status">
      <p style={{ margin: 0 }}><b>{salon.name} {pausa ? 'está en pausa' : 'está pendiente de aprobación'}</b>: todavía no admite reservas.
        {isAdmin && !isPlatformAdmin && !pausa ? ' Te avisaremos en cuanto Glam Date lo apruebe; mientras, puedes preparar tus servicios y tu horario en el panel.' : ''}</p>
      {isPlatformAdmin && <Link to="/plataforma" className="btn2 sm" style={{ alignSelf: 'flex-start' }}>{pausa ? 'Reactivarlo' : 'Aprobarlo'}</Link>}
    </div>
  );
}

export function Summary() {
  const { api, salon, services, products, promotions } = useSession();
  const booking = useBooking();
  const toast = useToast();
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [codeOpen, setCodeOpen] = useState(!!booking.code);
  const [typed, setTyped] = useState(booking.code ?? '');
  const [codeErr, setCodeErr] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  useEffect(() => { if (!booking.start) nav('/hora', { replace: true }); }, []); // eslint-disable-line
  const key = [booking.selected.join(), booking.products.map((p) => p.id + p.qty).join(), booking.start, booking.code].join('|');
  useEffect(() => {
    if (!booking.start || !salon) return;
    let live = true;
    api.quote(salon.id, booking.selected, booking.products, booking.start, booking.code, booking.rescheduleId)
      .then((q) => {
        if (!live) return;
        // Un cupón que deja de valer (otra fecha, otros servicios…) se quita y se explica
        if (q.coupon_error && booking.code) { setCodeErr(q.coupon_error); setCodeOpen(true); booking.setCode(null); return; }
        setQuote(q);
      })
      .catch((e) => live && toast((e as Error).message, true));
    return () => { live = false; };
  }, [key]); // eslint-disable-line
  if (!booking.start || !salon) return null;
  const chosen = booking.selected.map((id) => services.find((s) => s.id === id)!).filter(Boolean);
  const cart = booking.products.map((c) => ({ ...c, p: products.find((x) => x.id === c.id) })).filter((c) => c.p) as { id: string; qty: number; p: Product }[];
  const mins = chosen.reduce((a, s) => a + s.minutes, 0);
  const anyFrom = chosen.some((s) => s.price_from);
  // Mientras llega el precio del servidor, la estimación de la app
  const q = quote ?? cotizar({ services: chosen, products: conPrecio(booking.products, products), promos: promotions, day: parts(booking.start, salon.timezone).date });
  // Señal al reservar (no al cambiar una cita: la señal ya está pagada)
  const dep = booking.rescheduleId ? null : senal(q.total_cents, salon.deposit_pct ?? 0);
  async function applyCode() {
    const c = normalizaCodigo(typed);
    if (!c) return;
    setChecking(true); setCodeErr(null);
    try {
      const r = await api.quote(salon!.id, booking.selected, booking.products, booking.start!, c, booking.rescheduleId);
      if (r.coupon_error) setCodeErr(r.coupon_error);
      else { booking.setCode(c); setQuote(r); toast('Cupón aplicado'); }
    } catch (e) { toast((e as Error).message, true); } finally { setChecking(false); }
  }
  async function confirm() {
    setBusy(true);
    try {
      let id = booking.rescheduleId;
      if (id) await api.reschedule(id, booking.selected, booking.start!, booking.note, booking.products, booking.code ?? '');
      else id = await api.book(salon!.id, booking.selected, booking.start!, booking.note, booking.products, booking.code);
      const changed = !!booking.rescheduleId;
      booking.reset();
      // Con señal: a pagarla (la cita espera el pago)
      if (!changed && dep) nav(`/pagar/${id}`, { replace: true, state: { abrir: true } });
      else nav(`/hecho/${id}`, { replace: true, state: { changed } });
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
          {cart.map((c) => (
            <div key={c.id} className="line" style={{ fontSize: 15, alignItems: 'center' }}>
              <span>{c.p.name}<span className="soft" style={{ display: 'block', fontSize: 12 }}>{euros(c.p.price_cents)} la unidad</span></span>
              <span className="row gap12" style={{ alignItems: 'center' }}>
                <Stepper small value={c.qty} onChange={(n) => booking.setQty(c.id, n)} label={c.p.name} />
                <span style={{ fontWeight: 500, minWidth: 54, textAlign: 'right' }}>{euros(c.p.price_cents * c.qty)}</span>
              </span>
            </div>
          ))}
          {q.lines.map((l) => (
            <div key={(l.promotion_id ?? '') + l.label} className="line disc" style={{ fontSize: 15 }}>
              <span>{l.kind === 'pack' ? `Pack · ${l.label}` : l.label}</span>
              <span className="row gap8" style={{ alignItems: 'center' }}>
                <span style={{ fontWeight: 500 }}>−{euros(l.cents)}</span>
                {l.kind === 'coupon' && <button className="btn3" style={{ minHeight: 32, padding: 0 }} aria-label="Quitar el cupón" onClick={() => { booking.setCode(null); setTyped(''); setQuote(null); }}>Quitar</button>}
              </span>
            </div>
          ))}
          <div className="row between" style={{ padding: '14px 0 4px', fontSize: 16, fontWeight: 600 }}>
            <span>Total · {duracion(mins)}</span>
            <span>{q.discount_cents > 0 && <span className="strike" style={{ marginRight: 6 }}>{euros(q.subtotal_cents)}</span>}{anyFrom ? 'desde ' : ''}{euros(q.total_cents)}</span>
          </div>
          {dep ? (
            <div className="nudebox col gap4" style={{ marginTop: 10 }}>
              <div className="row between" style={{ fontWeight: 600 }}><span>Señal al reservar · {salon.deposit_pct} %</span><span>{euros(dep)}</span></div>
              <p className="small" style={{ margin: 0 }}>La pagas ahora con tarjeta, Apple Pay o Google Pay. El resto{anyFrom ? '' : ` (${euros(q.total_cents - dep)})`}, en el centro{cart.length ? ', con los productos' : ''}.</p>
              <p className="small soft" style={{ margin: 0 }}>Si cancelas hasta {salon.cancel_hours} h antes, o si el centro anula la cita, te la devolvemos entera. Si no vienes, el centro se la queda.</p>
            </div>
          ) : <p className="soft" style={{ margin: 0, fontSize: 12 }}>Pagas en el centro{cart.length ? ' (también los productos)' : ''}.</p>}
        </div>
        {!booking.code && (codeOpen ? (
          <div className="col gap8">
            <label htmlFor="cupon" className="ey">Código de descuento</label>
            <div className="row gap8">
              <input id="cupon" className="box grow" style={{ textTransform: 'uppercase' }} autoCapitalize="characters" autoCorrect="off" maxLength={24}
                value={typed} onChange={(e) => { setTyped(e.target.value); setCodeErr(null); }} onKeyDown={(e) => e.key === 'Enter' && applyCode()} />
              <button className="btn2 sm" disabled={checking || !typed.trim()} onClick={applyCode}>{checking ? '…' : 'Aplicar'}</button>
            </div>
            {codeErr && <p className="small bad" role="alert" style={{ margin: 0 }}>{codeErr}</p>}
          </div>
        ) : <button className="btn3" style={{ alignSelf: 'flex-start', paddingLeft: 0 }} onClick={() => setCodeOpen(true)}>¿Tienes un código de descuento?</button>)}
        <label htmlFor="nota" className="ey">Nota para el centro (opcional)</label>
        <textarea id="nota" className="box" maxLength={300} placeholder="Traigo foto de referencia…" value={booking.note} onChange={(e) => booking.setNote(e.target.value)} />
        <p className="soft small" style={{ margin: 0 }}>Puedes cambiarla o cancelarla hasta {salon.cancel_hours} h antes desde la app.</p>
      </div>
      <div className="foot" style={{ flexDirection: 'row' }}>
        <button className="btn2" onClick={() => nav('/hora')} style={{ width: 110 }}>Atrás</button>
        <button className="btn grow" disabled={busy || salon?.status !== 'active'} onClick={confirm}>{busy ? 'Reservando…' : salon?.status !== 'active' ? 'Aún no admite reservas' : booking.rescheduleId ? 'Guardar cambio' : dep ? `Pagar señal · ${euros(dep)}` : 'Confirmar reserva'}</button>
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
        <p className="muted" style={{ margin: 0 }}>{textoCita(a)}<br />{duracion(a.minutes)} · {euros(a.price_cents)}<span className="disc">{ahorro(a)}</span></p>
        {a.deposit_status === 'paid' && a.deposit_cents && <p className="small" style={{ margin: 0 }}>Señal pagada: {euros(a.deposit_cents)}. El resto, en el centro.</p>}
        {(a.products ?? []).length > 0 && <p className="soft small" style={{ margin: 0 }}>Te tendremos los productos preparados. Los pagas en el centro.</p>}
        <button className="btn2 block" onClick={() => downloadIcs({ start: a.starts_at, minutes: a.minutes, title: `Cita en ${salon.name}`, where: salon.address ?? salon.name, desc: a.services.map((s) => s.name).join(', ') })}>Añadir a mi calendario</button>
        <Link to="/" className="btn block">Volver al inicio</Link>
      </div>
    </>
  );
}

// ───────── Pagar la señal ─────────
export function Pay() {
  const { id } = useParams();
  const { api, salon } = useSession();
  const loc = useLocation();
  const nav = useNavigate();
  const toast = useToast();
  const { appts, load } = useMine();
  const [busy, setBusy] = useState(false);
  const a = appts?.find((x) => x.id === id);
  const pagar = useCallback(async () => {
    setBusy(true);
    try {
      const url = await api.payDeposit(id!);
      if (url) await abrirFuera(url, () => api.checkDeposit(id!).catch(() => {}).finally(load));
      else await load();
    } catch (e) { toast((e as Error).message, true); await load(); } finally { setBusy(false); }
  }, [api, id, load, toast]);
  // Recién reservada: a pagar directamente
  useEffect(() => { if ((loc.state as { abrir?: boolean } | null)?.abrir) { nav('.', { replace: true, state: null }); pagar(); } }, []); // eslint-disable-line
  // Mientras espera el pago, se pregunta cada pocos segundos (el aviso de Stripe puede tardar)
  useEffect(() => {
    if (a?.status !== 'pending_payment') return;
    const t = setInterval(() => { api.checkDeposit(id!).catch(() => {}).finally(load); }, 3000);
    return () => clearInterval(t);
  }, [a?.status]); // eslint-disable-line
  // Pagada: se cierra sola la ventana de Stripe y se ve la cita confirmada
  useEffect(() => { if (a && a.status !== 'pending_payment' && a.deposit_status === 'paid') { cerrarFuera(); nav(`/hecho/${a.id}`, { replace: true }); } }, [a?.status, a?.deposit_status]); // eslint-disable-line
  if (!salon || !appts) return <Spinner />;
  if (!a) return <div className="pad col gap12"><p className="muted">No encontramos esta reserva.</p><Link to="/citas" className="btn block">Mis citas</Link></div>;
  const tz = salon.timezone;
  if (a.status !== 'pending_payment') return (
    <div className="pad col gap16" style={{ paddingTop: 40 }}>
      <h1 className="sf" style={{ fontSize: 30, lineHeight: 1.1 }}>Se acabó el tiempo para pagar la <i>señal</i></h1>
      <p className="muted" style={{ margin: 0 }}>La reserva del {diaHora(a.starts_at, tz)} se ha anulado y el hueco ha quedado libre. Si llegaste a pagar, te lo devolvemos.</p>
      <Link to="/servicios" className="btn block">Reservar otra vez</Link>
    </div>
  );
  return (
    <div className="pad col gap16" style={{ paddingTop: 32 }}>
      <p className="ey earth">Falta un paso</p>
      <h1 className="sf" style={{ fontSize: 32, lineHeight: 1.05 }}>Paga la señal para <i>confirmar tu cita</i></h1>
      <div className="nudebox col gap4">
        <p className="sf" style={{ fontSize: 22, margin: 0 }}>{diaHora(a.starts_at, tz)}</p>
        <p className="muted small" style={{ margin: 0 }}>{textoCita(a)}</p>
        <div className="row between" style={{ marginTop: 8, fontWeight: 600 }}><span>Señal</span><span>{euros(a.deposit_cents ?? 0)}</span></div>
        <div className="row between small"><span>En el centro</span><span>{euros(Math.max(0, a.price_cents - (a.deposit_cents ?? 0)))}</span></div>
      </div>
      <p className="small" style={{ margin: 0 }}>Te guardamos el hueco hasta las {hora(a.hold_until!, tz)}. Pagas en una página segura de Stripe, con tarjeta, Apple Pay o Google Pay.</p>
      <p className="small soft" style={{ margin: 0 }}>Si cancelas hasta {salon.cancel_hours} h antes, o si el centro anula la cita, te la devolvemos entera. Si no vienes, el centro se la queda.</p>
      <button className="btn block" disabled={busy} onClick={pagar}>{busy ? 'Un momento…' : `Pagar ${euros(a.deposit_cents ?? 0)}`}</button>
      <button className="btn3" style={{ alignSelf: 'center' }} disabled={busy} onClick={async () => { try { await api.cancel(a.id); toast('Reserva anulada'); nav('/', { replace: true }); } catch (e) { toast((e as Error).message, true); } }}>Anular la reserva</button>
    </div>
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
            <p className="soft" style={{ margin: '3px 0 0', fontSize: 13 }}>{textoCita(a)}</p>
            {a.status === 'rejected' && a.reject_reason && <p className="small muted" style={{ margin: '3px 0 0' }}>Motivo: {a.reject_reason}</p>}
            {a.deposit_status && a.deposit_status !== 'pending' && a.deposit_status !== 'expired' && a.deposit_cents && <p className="small muted" style={{ margin: '3px 0 0' }}>{SENAL[a.deposit_status]}: {euros(a.deposit_cents)}</p>}
          </div>
          <span className={'tag ' + (a.status === 'pending_payment' ? 'change_pending' : a.status)}>{a.status === 'cancelled' && a.deposit_status === 'expired' ? 'Sin pagar' : ESTADO[a.status]}</span>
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
          {n.kind === 'salon_new' && <Link to="/plataforma" className="btn2 sm" style={{ alignSelf: 'flex-start', marginTop: 4 }}>Ver centros por aprobar</Link>}
          <p className="soft" style={{ margin: 0, fontSize: 12 }}>{diaHora(n.created_at, salon?.timezone)}</p>
        </div>
      ))}
    </div>
  );
}

// ───────── Cuenta ─────────
export function Account() {
  const { api, user, salon, isAdmin, reload, mySalons, isPlatformAdmin } = useSession();
  const toast = useToast();
  const [quitar, setQuitar] = useState<{ id: string; name: string } | null>(null);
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
      {isAdmin && <Link to="/panel" className="btn block">Abrir el panel del centro</Link>}
      <Link to="/servicios" state={{ tab: FAV_TAB }} className="btn2 block" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}><Icon n="heart" size={18} />Mis favoritos</Link>
      <label className="ey sm soft" htmlFor="acc-n">Nombre</label>
      <input id="acc-n" className="inp" style={{ fontSize: 17 }} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
      <label className="ey sm soft" htmlFor="acc-e">Correo (opcional)</label>
      <input id="acc-e" className="inp" style={{ fontSize: 17 }} type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={120} />
      {dirty && <button className="btn" onClick={save}>Guardar</button>}
      <div><p className="ey sm soft">Móvil</p><p style={{ margin: '6px 0 0', fontSize: 17 }}>{telefonoBonito(user?.phone ?? null)}</p></div>
      {salon && (
        <div className="card col gap4">
          <p className="ey sm soft">Tu centro ahora</p>
          <p className="sf" style={{ fontSize: 22, margin: 0 }}>{salon.name}</p>
          <p className="ey sm earth">{[salon.kind, salon.town].filter(Boolean).join(' · ')}</p>
          {salon.address && <p style={{ margin: 0 }}>{salon.address}</p>}
          {salon.phone && <a href={`tel:${salon.phone.replace(/\s/g, '')}`}>{salon.phone}</a>}
        </div>
      )}
      <div className="col">
        <p className="ey sm soft" style={{ marginBottom: 4 }}>Mis centros</p>
        {mySalons.map((s) => (
          <div key={s.id} className="line" style={{ alignItems: 'center' }}>
            <span className="grow">{s.name}<span className="soft small" style={{ display: 'block' }}>{[s.kind, s.town].filter(Boolean).join(' · ')}{s.is_admin ? ' · tuya' : ''}</span></span>
            {s.id === salon?.id ? <span className="tag confirmed">Elegido</span> : <Link to="/elegir" className="btn3">Cambiar</Link>}
            {!s.is_admin && s.id !== salon?.id && <button className="btn3" onClick={() => setQuitar({ id: s.id, name: s.name })}>Quitar</button>}
          </div>
        ))}
        <Link to="/elegir" className="btn2 sm" style={{ alignSelf: 'flex-start', marginTop: 10 }}>Añadir otro centro</Link>
      </div>
      {isPlatformAdmin && <Link to="/plataforma" className="btn2 block">Centros por aprobar (Glam Date)</Link>}
      {!mySalons.some((s) => s.is_admin) && <p className="small muted" style={{ margin: 0 }}>¿Tienes un centro de belleza? <Link to="/alta">Dalo de alta</Link>.</p>}
      <hr className="hr" />
      <a href="https://juanradomenech.com/bd-privacidad" target="_blank" rel="noreferrer">Privacidad</a>
      <a href="https://juanradomenech.com/bd-condiciones" target="_blank" rel="noreferrer">Condiciones de uso</a>
      <button className="btn3" style={{ alignSelf: 'flex-start', paddingLeft: 0 }} onClick={() => api.signOut()}>Cerrar sesión</button>
      <button className="btn3 bad" style={{ alignSelf: 'flex-start', paddingLeft: 0, color: 'var(--bad)' }} onClick={() => setDel(true)}>Borrar mi cuenta</button>
      {quitar && (
        <Sheet title={`¿Quitar ${quitar.name}?`} onClose={() => setQuitar(null)}>
          <p style={{ margin: 0 }}>Deja de salir en tu lista. Tus citas con ella no se borran, y puedes volver a añadirla cuando quieras.</p>
          <button className="btn block" onClick={async () => { try { await api.removeSalon(quitar.id); await reload(); setQuitar(null); toast('Quitada de tu lista'); } catch (e) { toast((e as Error).message, true); } }}>Sí, quitar</button>
          <button className="btn2 block" onClick={() => setQuitar(null)}>No</button>
        </Sheet>
      )}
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
