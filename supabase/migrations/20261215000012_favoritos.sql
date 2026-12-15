-- Beauty Date · favoritos de cada clienta (servicios y productos)
-- Cada persona ve, añade y quita solo los suyos. Si se borra el servicio, el producto o la cuenta, se borran solos.

create table public.favorites (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  salon_id   uuid not null references public.salons(id) on delete cascade,
  service_id uuid references public.services(id) on delete cascade,
  product_id uuid references public.products(id) on delete cascade,
  created_at timestamptz not null default now(),
  check (num_nonnulls(service_id, product_id) = 1)
);
create unique index favorites_servicio on public.favorites (user_id, service_id) where service_id is not null;
create unique index favorites_producto on public.favorites (user_id, product_id) where product_id is not null;
create index on public.favorites (user_id, salon_id);

alter table public.favorites enable row level security;
revoke all on public.favorites from anon, authenticated;
grant select, insert, delete on public.favorites to authenticated;

create policy "favoritos: veo los míos" on public.favorites for select using (user_id = auth.uid());
-- Solo de esta peluquería y de lo que se ve (servicio o producto visibles)
create policy "favoritos: añado los míos" on public.favorites for insert with check (
  user_id = auth.uid()
  and (service_id is null or exists (select 1 from services s where s.id = service_id and s.salon_id = favorites.salon_id and s.visible))
  and (product_id is null or exists (select 1 from products p where p.id = product_id and p.salon_id = favorites.salon_id and p.visible)));
create policy "favoritos: quito los míos" on public.favorites for delete using (user_id = auth.uid());
