import { useState } from 'react';
import { telefonoBonito, telefonoE164 } from '../../lib/format';
import { useSession } from '../../lib/session';
import { DemoBar, Logo, useToast } from '../../components/ui';

/** Entrar con el móvil y un código por SMS */
export function Login() {
  const { api, salon } = useSession();
  const toast = useToast();
  const [phone, setPhone] = useState('');
  const [e164, setE164] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  async function send() {
    const t = telefonoE164(phone);
    if (!t) return toast('Revisa el número de móvil', true);
    setBusy(true);
    try { await api.sendCode(t); setE164(t); } catch (e) { toast((e as Error).message, true); } finally { setBusy(false); }
  }
  async function verify() {
    if (!/^\d{6}$/.test(code)) return toast('El código tiene 6 cifras', true);
    setBusy(true);
    try { await api.verifyCode(e164!, code); } catch (e) { toast((e as Error).message, true); setBusy(false); }
  }

  return (
    <div className="app">
      <DemoBar />
      <header className="top"><span style={{ width: 44 }} /><Logo /><span style={{ width: 44 }} /></header>
      {!e164 ? (
        <>
          <div className="hero" style={{ padding: '48px 24px 40px', gap: 14 }}>
            <p className="ey earth">{salon ? `Bienvenida a ${salon.name}` : 'Bienvenida a Beauty Date'}</p>
            <h1 className="sf" style={{ fontSize: 44, lineHeight: 1.02 }}>Tu momento de belleza, <i>reservado</i>.</h1>
          </div>
          <form className="pad col gap16" style={{ paddingTop: 28 }} onSubmit={(e) => { e.preventDefault(); send(); }}>
            <label htmlFor="tel" className="ey">Tu móvil</label>
            <input id="tel" className="inp" type="tel" inputMode="tel" autoComplete="tel" placeholder="600 000 000" value={phone} onChange={(e) => setPhone(e.target.value)} />
            <p className="muted small" style={{ margin: 0 }}>Te enviamos un código por SMS. Sin contraseñas.</p>
            <button className="btn block" disabled={busy}>{busy ? 'Enviando…' : 'Recibir código'}</button>
          </form>
        </>
      ) : (
        <form className="pad col gap16" style={{ paddingTop: 36 }} onSubmit={(e) => { e.preventDefault(); verify(); }}>
          <h1 className="sf" style={{ fontSize: 36, lineHeight: 1.05 }}>Escribe el código</h1>
          <p className="muted" style={{ margin: 0 }}>Lo hemos enviado por SMS al {telefonoBonito(e164)}.</p>
          <label htmlFor="cod" className="ey">Código de 6 cifras</label>
          <input id="cod" className="inp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="······" style={{ letterSpacing: '.5em' }}
            value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus />
          <button className="btn block" disabled={busy}>{busy ? 'Comprobando…' : 'Entrar'}</button>
          <div className="row between">
            <button type="button" className="btn3" onClick={() => { setE164(null); setCode(''); }}>Cambiar número</button>
            <button type="button" className="btn3" onClick={send} disabled={busy}>Reenviar código</button>
          </div>
        </form>
      )}
    </div>
  );
}

/** La primera vez: el nombre (y el correo, opcional) */
export function Welcome() {
  const { api, reload } = useSession();
  const toast = useToast();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  async function save() {
    if (name.trim().length < 2) return toast('Escribe tu nombre', true);
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast('Revisa el correo', true);
    setBusy(true);
    try { await api.saveProfile({ name, email: email || null }); await reload(); } catch (e) { toast((e as Error).message, true); setBusy(false); }
  }
  return (
    <div className="app">
      <DemoBar />
      <header className="top"><span style={{ width: 44 }} /><Logo /><span style={{ width: 44 }} /></header>
      <form className="pad col gap16" style={{ paddingTop: 36 }} onSubmit={(e) => { e.preventDefault(); save(); }}>
        <h1 className="sf" style={{ fontSize: 36, lineHeight: 1.05 }}>¿Cómo te llamas?</h1>
        <p className="muted" style={{ margin: 0 }}>Es lo que verá la peluquería en tu cita.</p>
        <label htmlFor="nom" className="ey">Tu nombre</label>
        <input id="nom" className="inp" autoComplete="given-name" placeholder="Lucía" value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={60} />
        <label htmlFor="mail" className="ey">Correo (opcional)</label>
        <input id="mail" className="inp" type="email" autoComplete="email" placeholder="para recibir tus citas" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={120} />
        <button className="btn block" disabled={busy}>Continuar</button>
      </form>
    </div>
  );
}
