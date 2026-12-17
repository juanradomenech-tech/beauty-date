// Elegir peluquería, dar de alta una peluquería y (para Juanra) aprobarlas
import { useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { fechaLarga, parts, telefonoBonito } from '../../lib/format';
import { useSession } from '../../lib/session';
import { plantillaDe } from '../../lib/plantillas';
import type { MySalon, PlatformSalon, SalonHit, SalonStatus } from '../../lib/types';
import { DemoBar, Icon, Logo, Sheet, Spinner, useToast } from '../../components/ui';

const ESTADO: Record<SalonStatus, [string, string]> = { pending: ['Pendiente', 'change_pending'], active: ['Aprobada', 'confirmed'], suspended: ['En pausa', 'cancelled'] };
export const TIPOS = ['Peluquería', 'Barbería', 'Centro de estética', 'Uñas'];
const lugar = (s: { kind: string; town: string | null }) => [s.kind, s.town].filter(Boolean).join(' · ');

/** Pantallas sin barra de abajo (elegir, alta, administración) */
export function PlainLayout() {
  const { salon } = useSession();
  const nav = useNavigate();
  const loc = useLocation();
  // Desde la app ya elegida se puede volver; la primera vez, no hay a dónde
  const canBack = !!salon || loc.pathname !== '/';
  return (
    <div className="app">
      <DemoBar />
      <header className="top">
        {canBack ? <button className="iconbtn" aria-label="Volver" onClick={() => (salon ? nav(-1) : nav('/', { replace: true }))}><Icon n="back" /></button> : <span style={{ width: 44 }} />}
        <Logo sub={salon ? undefined : 'Reserva en tu peluquería'} />
        <span style={{ width: 44 }} />
      </header>
      <main className="main"><Outlet /></main>
    </div>
  );
}

function SalonRow({ s, current, onPick, extra }: { s: SalonHit | MySalon; current?: boolean; onPick: () => void; extra?: string }) {
  return (
    <button type="button" className="salonrow" onClick={onPick} aria-current={current || undefined}>
      <span className="grow col gap4" style={{ textAlign: 'left' }}>
        <span className="sf" style={{ fontSize: 22, lineHeight: 1.1 }}>{s.name}</span>
        <span className="ey sm earth">{lugar(s)}</span>
        {s.address && <span className="small muted">{s.address}</span>}
        {extra && <span className="small soft">{extra}</span>}
      </span>
      {current ? <span className="tag confirmed">Elegida</span> : <Icon n="next" size={20} />}
    </button>
  );
}

/** La clienta busca su peluquería (también para añadir otra) */
export function ChooseSalon() {
  const { api, mySalons, chooseSalon, salon, missing } = useSession();
  const nav = useNavigate();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<SalonHit[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const t = q.trim();
    if (t.length < 2) { setHits(null); return; }
    let live = true;
    const id = setTimeout(() => { api.searchSalons(t).then((h) => { if (live) setHits(h); }).catch((e) => { if (live) toast((e as Error).message, true); }); }, 250);
    return () => { live = false; clearTimeout(id); };
  }, [q]); // eslint-disable-line
  async function pick(slug: string) {
    setBusy(true);
    try { await chooseSalon(slug); nav('/', { replace: true }); } catch (e) { toast((e as Error).message, true); setBusy(false); }
  }
  if (busy) return <Spinner />;
  return (
    <div className="pad col gap16">
      <div className="col gap8">
        <h1 className="sf" style={{ fontSize: 36, lineHeight: 1.05 }}>{salon ? 'Tus peluquerías' : <>Elige tu <i>peluquería</i></>}</h1>
        <p className="muted" style={{ margin: 0 }}>Búscala por su nombre o por tu pueblo. Si te han pasado su enlace o su QR, ábrelo y entrarás directamente.</p>
      </div>
      {missing && <p className="nudebox small" role="alert" style={{ margin: 0 }}>El enlace que has abierto no lleva a ninguna peluquería disponible. Búscala aquí o pide a tu peluquería su enlace.</p>}
      <label htmlFor="busca" className="ey">Buscar</label>
      <input id="busca" className="inp" type="search" placeholder="Nombre, pueblo o código" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" enterKeyHint="search" />
      {hits !== null && (
        <div className="col" aria-live="polite">
          {!hits.length && <p className="muted" style={{ margin: 0 }}>No encontramos ninguna con «{q.trim()}». Prueba con el pueblo, o pide a tu peluquería su enlace o su código.</p>}
          {hits.map((h) => <SalonRow key={h.id} s={h} current={salon?.id === h.id} onPick={() => pick(h.slug)} />)}
        </div>
      )}
      {hits === null && mySalons.length > 0 && (
        <div className="col">
          <p className="ey sm soft" style={{ marginBottom: 4 }}>{salon ? 'Cambia a otra' : 'Las tuyas'}</p>
          {mySalons.map((s) => <SalonRow key={s.id} s={s} current={salon?.id === s.id} onPick={() => pick(s.slug)}
            extra={s.is_admin ? (s.status === 'pending' ? 'Tuya · pendiente de aprobar' : s.status === 'suspended' ? 'Tuya · en pausa' : 'Tuya') : undefined} />)}
        </div>
      )}
      <div className="card col gap8" style={{ marginTop: 8 }}>
        <p className="ey">¿Tienes una peluquería?</p>
        <p className="small muted" style={{ margin: 0 }}>Dala de alta y tus clientas reservarán contigo desde Glam Date.</p>
        <Link to="/alta" className="btn2 sm" style={{ alignSelf: 'flex-start' }}>Dar de alta mi peluquería</Link>
      </div>
    </div>
  );
}

/** Cambiar de peluquería desde la cabecera */
export function SalonSwitcher({ onClose }: { onClose: () => void }) {
  const { mySalons, salon, chooseSalon } = useSession();
  const nav = useNavigate();
  const toast = useToast();
  async function pick(slug: string) {
    try { await chooseSalon(slug); onClose(); nav('/', { replace: true }); } catch (e) { toast((e as Error).message, true); }
  }
  return (
    <Sheet title="Tus peluquerías" onClose={onClose}>
      <div className="col">
        {mySalons.map((s) => <SalonRow key={s.id} s={s} current={salon?.id === s.id} onPick={() => (salon?.id === s.id ? onClose() : pick(s.slug))}
          extra={s.is_admin ? (s.status === 'pending' ? 'Tuya · pendiente de aprobar' : 'Tuya') : undefined} />)}
      </div>
      <button className="btn2 block" onClick={() => { onClose(); nav('/elegir'); }}>Buscar otra peluquería</button>
    </Sheet>
  );
}

/** La peluquera da de alta su peluquería */
export function NewSalon() {
  const { api, chooseSalon, user } = useSession();
  const [f, setF] = useState({ name: '', kind: 'Peluquería', town: '', address: '', phone: user?.phone ? telefonoBonito(user.phone) : '' });
  const [errs, setErrs] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ name: string; kind: string } | null>(null);
  const set = (k: keyof typeof f, v: string) => { setF({ ...f, [k]: v }); setErrs({ ...errs, [k]: undefined, general: undefined }); };
  const Err = ({ m }: { m?: string }) => (m ? <p className="small bad" role="alert" style={{ margin: '-6px 0 0' }}>{m}</p> : null);
  async function save() {
    const e: Record<string, string> = {};
    if (f.name.trim().length < 2) e.name = 'Escribe el nombre de la peluquería';
    if (f.town.trim().length < 2) e.town = 'Escribe el pueblo o la ciudad';
    if (f.phone.replace(/\D/g, '').length < 9) e.phone = 'Escribe el teléfono de la peluquería';
    if (f.kind.trim().length < 2) e.kind = 'Elige o escribe el tipo';
    setErrs(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const slug = await api.createSalon({ name: f.name.trim(), kind: f.kind.trim(), town: f.town.trim(), address: f.address.trim(), phone: f.phone.trim() });
      await chooseSalon(slug);
      setDone({ name: f.name.trim(), kind: f.kind.trim() });
    } catch (x) { setErrs({ general: (x as Error).message }); } finally { setBusy(false); }
  }
  if (done) return (
    <div className="pad col gap16" style={{ paddingTop: 36 }}>
      <p className="ey earth">Alta hecha</p>
      <h1 className="sf" style={{ fontSize: 38, lineHeight: 1.05 }}>{done.name} ya está en <i>Glam Date</i></h1>
      <p style={{ margin: 0 }}>Falta que Glam Date la apruebe. Te avisaremos en la app.</p>
      <div className="nudebox col gap8">
        <p className="ey earth">Para que no empieces de cero</p>
        <p style={{ margin: 0 }}>Te hemos puesto {plantillaDe(done.kind).length} servicios habituales de {(TIPOS.includes(done.kind) ? done.kind : 'Peluquería').toLowerCase()} con su duración y un precio orientativo, y un horario de martes a sábado.</p>
        <p className="small muted" style={{ margin: 0 }}>Revísalos: cambia precios y tiempos, oculta o borra los que no hagas y añade los tuyos. Tus clientas los verán cuando la peluquería esté aprobada.</p>
      </div>
      <Link to="/panel/servicios" className="btn block">Revisar mis servicios</Link>
      <Link to="/panel/horario" className="btn2 block">Poner mi horario</Link>
    </div>
  );
  return (
    <form className="pad col gap12" onSubmit={(e) => { e.preventDefault(); save(); }} noValidate>
      <h1 className="sf" style={{ fontSize: 36, lineHeight: 1.05 }}>Da de alta tu <i>peluquería</i></h1>
      <p className="muted" style={{ margin: '0 0 8px' }}>Tus clientas la encontrarán por su nombre o por el pueblo, y tendrás un enlace y un QR para compartir.</p>
      <label className="ey" htmlFor="ns-n">Nombre</label>
      <input id="ns-n" className={'box' + (errs.name ? ' invalid' : '')} value={f.name} maxLength={60} placeholder="Salón Marta" aria-invalid={!!errs.name} onChange={(e) => set('name', e.target.value)} />
      <Err m={errs.name} />
      <span className="ey" id="ns-k">Tipo</span>
      <div className="row gap8 wrap" role="group" aria-labelledby="ns-k">{TIPOS.map((t) => (
        <button key={t} type="button" className={'chip' + (f.kind === t ? ' on' : '')} aria-pressed={f.kind === t} onClick={() => set('kind', t)}>{t}</button>
      ))}</div>
      <Err m={errs.kind} />
      <label className="ey" htmlFor="ns-t">Pueblo o ciudad</label>
      <input id="ns-t" className={'box' + (errs.town ? ' invalid' : '')} value={f.town} maxLength={60} placeholder="Alcoy" aria-invalid={!!errs.town} onChange={(e) => set('town', e.target.value)} />
      <Err m={errs.town} />
      <label className="ey" htmlFor="ns-a">Dirección (opcional)</label>
      <input id="ns-a" className="box" value={f.address} maxLength={120} placeholder="C/ Mayor 3" onChange={(e) => set('address', e.target.value)} />
      <label className="ey" htmlFor="ns-p">Teléfono de la peluquería</label>
      <input id="ns-p" className={'box' + (errs.phone ? ' invalid' : '')} type="tel" inputMode="tel" value={f.phone} maxLength={20} aria-invalid={!!errs.phone} onChange={(e) => set('phone', e.target.value)} />
      <Err m={errs.phone} />
      {errs.general && <p className="small bad" role="alert" style={{ margin: 0 }}>{errs.general}</p>}
      <p className="small soft" style={{ margin: '4px 0 0' }}>Al darla de alta aceptas las <a href="https://juanradomenech.com/bd-condiciones" target="_blank" rel="noreferrer">condiciones para peluquerías</a>. Tú eres la responsable de los datos de tus clientas.</p>
      <button className="btn block" disabled={busy}>{busy ? 'Dando de alta…' : 'Dar de alta'}</button>
    </form>
  );
}

/** Juanra: peluquerías dadas de alta, para aprobarlas o ponerlas en pausa */
export function Platform() {
  const { api, isPlatformAdmin, reload } = useSession();
  const toast = useToast();
  const [list, setList] = useState<PlatformSalon[] | null>(null);
  const [ask, setAsk] = useState<{ s: PlatformSalon; to: SalonStatus } | null>(null);
  const load = () => api.platformSalons().then(setList).catch((e) => { toast((e as Error).message, true); setList([]); });
  useEffect(() => { if (isPlatformAdmin) load(); }, [isPlatformAdmin]); // eslint-disable-line
  if (!isPlatformAdmin) return <div className="pad"><p className="muted">Esta parte es solo para la administración de Glam Date.</p></div>;
  if (!list) return <Spinner />;
  async function go() {
    if (!ask) return;
    try { await api.platformSetStatus(ask.s.id, ask.to); toast(ask.to === 'active' ? `${ask.s.name} aprobada` : ask.to === 'suspended' ? `${ask.s.name} en pausa` : 'Hecho'); setAsk(null); await load(); await reload(); }
    catch (e) { toast((e as Error).message, true); }
  }
  const pend = list.filter((s) => s.status === 'pending').length;
  return (
    <div className="pad col gap16">
      <div className="col gap8">
        <p className="ey">Administración de Glam Date</p>
        <h1 className="sf" style={{ fontSize: 34, lineHeight: 1.05 }}>Peluquerías</h1>
        <p className="muted" style={{ margin: 0 }}>{pend ? `${pend} pendiente${pend > 1 ? 's' : ''} de aprobar.` : 'Ninguna pendiente.'} Una peluquería pendiente o en pausa no sale en el buscador y no admite reservas.</p>
      </div>
      {list.map((s) => (
        <div key={s.id} className="card col gap8">
          <div className="row between" style={{ alignItems: 'flex-start' }}>
            <div className="col gap4">
              <p className="sf" style={{ fontSize: 22, margin: 0 }}>{s.name}</p>
              <p className="ey sm earth">{lugar(s)}</p>
            </div>
            <span className={'tag ' + ESTADO[s.status][1]}>{ESTADO[s.status][0]}</span>
          </div>
          {s.address && <p className="small" style={{ margin: 0 }}>{s.address}</p>}
          <p className="small" style={{ margin: 0 }}>Teléfono: {s.phone ? <a href={`tel:${s.phone.replace(/\s/g, '')}`}>{s.phone}</a> : '—'} · Código: {s.slug}</p>
          <p className="small muted" style={{ margin: 0 }}>Alta el {fechaLarga(parts(s.created_at).date).replace(/^./, (c) => c.toLowerCase())}{s.owner_name ? ` por ${s.owner_name}` : ''}{s.owner_phone ? <> (<a href={`tel:${s.owner_phone}`}>{telefonoBonito(s.owner_phone)}</a>)</> : null}</p>
          <p className="small soft" style={{ margin: 0 }}>{s.clients} clienta{s.clients === 1 ? '' : 's'} · {s.appointments} cita{s.appointments === 1 ? '' : 's'}</p>
          {(s.paid_until || s.free_until) && <p className="small" style={{ margin: 0 }}>{s.paid_until && Date.parse(s.paid_until) > Date.now()
            ? `Suscripción pagada hasta el ${fechaLarga(parts(s.paid_until).date).replace(/^./, (c) => c.toLowerCase())}`
            : s.free_until && Date.parse(s.free_until) > Date.now() ? `Gratis hasta el ${fechaLarga(parts(s.free_until).date).replace(/^./, (c) => c.toLowerCase())}` : 'Sin suscripción'}</p>}
          <div className="row gap8 wrap">
            {s.status !== 'active' && <button className="btn sm" onClick={() => setAsk({ s, to: 'active' })}>{s.status === 'pending' ? 'Aprobar' : 'Reactivar'}</button>}
            {s.status !== 'suspended' && <button className="btn2 sm" onClick={() => setAsk({ s, to: 'suspended' })}>{s.status === 'pending' ? 'No aprobar' : 'Poner en pausa'}</button>}
          </div>
        </div>
      ))}
      {ask && (
        <Sheet title={ask.to === 'active' ? `¿Aprobar ${ask.s.name}?` : `¿Poner en pausa ${ask.s.name}?`} onClose={() => setAsk(null)}>
          <p style={{ margin: 0 }}>{ask.to === 'active'
            ? 'Saldrá en el buscador y sus clientas podrán reservar. A la peluquera le llega un aviso.'
            : 'Dejará de salir en el buscador y nadie podrá reservar en ella. Sus citas no se borran. A la peluquera le llega un aviso. Se puede reactivar.'}</p>
          <button className="btn block" onClick={go}>{ask.to === 'active' ? 'Sí, aprobar' : 'Sí, poner en pausa'}</button>
          <button className="btn2 block" onClick={() => setAsk(null)}>No</button>
        </Sheet>
      )}
    </div>
  );
}
