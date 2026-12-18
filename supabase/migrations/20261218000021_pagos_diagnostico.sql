-- Glam Date · 21 · Claves de un solo uso para probar la conexión con Stripe sin sesión (solo se apuntan desde la base de datos)
create table if not exists public.pagos_diagnostico (token text primary key, expires_at timestamptz not null);
alter table public.pagos_diagnostico enable row level security;
revoke all on public.pagos_diagnostico from public, anon, authenticated;
