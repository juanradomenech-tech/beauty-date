import React from 'react';
import ReactDOM from 'react-dom/client';
import { useEffect } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { initNative, registerPush } from './lib/native';
import './styles.css';
import { BookingProvider, SessionProvider, useSession } from './lib/session';
import { Spinner, ToastProvider } from './components/ui';
import { Login, Welcome } from './screens/client/Auth';
import { Account, ClientLayout, Done, Home, MyAppointments, Notices, Pay, ProductDetail, Services, Slots, Summary } from './screens/client/Client';
import { ChooseSalon, NewSalon, PlainLayout, Platform } from './screens/client/Salones';
import { Agenda, Clients, PanelLayout, ProductsAdmin, PromotionsAdmin, SalonNotices, Schedule, ServicesAdmin, Settings, Stats } from './screens/admin/Panel';

function Gate() {
  const { api, user, loading, error, salon } = useSession();
  const loc = useLocation();
  const nav = useNavigate();
  useEffect(() => { initNative((p) => nav(p)); }, []); // eslint-disable-line
  useEffect(() => { if (user?.name) registerPush((t) => api.savePushToken(t)); }, [user?.id, user?.name]); // eslint-disable-line
  if (loading) return <Spinner />;
  if (error) return (
    <div className="app pad col gap16" style={{ paddingTop: 80 }}>
      <h1 className="sf" style={{ fontSize: 30 }}>No hemos podido cargar la app</h1>
      <p className="muted">{error}</p>
      <button className="btn" onClick={() => location.reload()}>Reintentar</button>
    </div>
  );
  // Vuelta de Stripe dentro del navegador de la app del iPhone (ahí no hay sesión): solo hay que cerrarlo
  if (!user && /[?&](pago|stripe)=/.test(location.search)) return (
    <div className="app pad col gap16 center" style={{ paddingTop: 96 }}>
      <p className="ey earth">Glam Date</p>
      <h1 className="sf" style={{ fontSize: 30 }}>Listo</h1>
      <p className="muted">Cierra esta ventana para volver a la app.</p>
    </div>
  );
  if (!user) return <Login />;
  if (!user.name) return <Welcome />;
  // Elegir peluquería, darla de alta y aprobarlas: también sin peluquería elegida
  const plain = (
    <Route element={<PlainLayout />}>
      <Route path="/elegir" element={<ChooseSalon />} />
      <Route path="/alta" element={<NewSalon />} />
      <Route path="/plataforma" element={<Platform />} />
    </Route>
  );
  if (!salon) return (
    <Routes location={loc}>
      {plain}
      <Route element={<PlainLayout />}><Route path="*" element={<ChooseSalon />} /></Route>
    </Routes>
  );
  return (
    <Routes location={loc}>
      {plain}
      <Route path="/panel" element={<PanelLayout />}>
        <Route index element={<Agenda />} />
        <Route path="avisos" element={<SalonNotices />} />
        <Route path="clientas" element={<Clients />} />
        <Route path="servicios" element={<ServicesAdmin />} />
        <Route path="productos" element={<ProductsAdmin />} />
        <Route path="promociones" element={<PromotionsAdmin />} />
        <Route path="horario" element={<Schedule />} />
        <Route path="ajustes" element={<Settings />} />
        <Route path="resumen" element={<Stats />} />
      </Route>
      <Route element={<ClientLayout />}>
        <Route index element={<Home />} />
        <Route path="servicios" element={<Services />} />
        <Route path="producto/:id" element={<ProductDetail />} />
        <Route path="hora" element={<Slots />} />
        <Route path="resumen" element={<Summary />} />
        <Route path="hecho/:id" element={<Done />} />
        <Route path="pagar/:id" element={<Pay />} />
        <Route path="citas" element={<MyAppointments />} />
        <Route path="avisos" element={<Notices />} />
        <Route path="cuenta" element={<Account />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <HashRouter>
      <SessionProvider>
        <BookingProvider>
          <ToastProvider>
            <Gate />
          </ToastProvider>
        </BookingProvider>
      </SessionProvider>
    </HashRouter>
  </React.StrictMode>,
);
