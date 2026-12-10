-- 20261013000100_enable_rls_and_company_policies.sql
-- Включаем RLS и создаём базовые политики доступа, привязывая данные к company_id

-- -------------------------------------------------
-- 1. Таблица trucks (если уже существует, просто включаем RLS)
-- -------------------------------------------------
alter table public.trucks enable row level security;
create policy "company read trucks"
  on public.trucks
  for select
  using (company_id = auth.jwt() ->> 'company_id');

create policy "company insert trucks"
  on public.trucks
  for insert
  with check (company_id = auth.jwt() ->> 'company_id');

create policy "company update trucks"
  on public.trucks
  for update
  using (company_id = auth.jwt() ->> 'company_id')
  with check (company_id = auth.jwt() ->> 'company_id');

create policy "company delete trucks"
  on public.trucks
  for delete
  using (company_id = auth.jwt() ->> 'company_id');

-- -------------------------------------------------
-- 2. Таблица drivers
-- -------------------------------------------------
alter table public.drivers enable row level security;
create policy "company read drivers"
  on public.drivers
  for select
  using (company_id = auth.jwt() ->> 'company_id');

create policy "company insert drivers"
  on public.drivers
  for insert
  with check (company_id = auth.jwt() ->> 'company_id');

create policy "company update drivers"
  on public.drivers
  for update
  using (company_id = auth.jwt() ->> 'company_id')
  with check (company_id = auth.jwt() ->> 'company_id');

create policy "company delete drivers"
  on public.drivers
  for delete
  using (company_id = auth.jwt() ->> 'company_id');

-- -------------------------------------------------
-- 3. Таблица trips (перевозки)
-- -------------------------------------------------
alter table public.trips enable row level security;
create policy "company read trips"
  on public.trips
  for select
  using (company_id = auth.jwt() ->> 'company_id');

create policy "company insert trips"
  on public.trips
  for insert
  with check (company_id = auth.jwt() ->> 'company_id');

create policy "company update trips"
  on public.trips
  for update
  using (company_id = auth.jwt() ->> 'company_id')
  with check (company_id = auth.jwt() ->> 'company_id');

create policy "company delete trips"
  on public.trips
  for delete
  using (company_id = auth.jwt() ->> 'company_id');

-- -------------------------------------------------
-- 4. Таблица orders (заказы) – аналогично
-- -------------------------------------------------
alter table public.orders enable row level security;
create policy "company read orders"
  on public.orders
  for select
  using (company_id = auth.jwt() ->> 'company_id');

create policy "company insert orders"
  on public.orders
  for insert
  with check (company_id = auth.jwt() ->> 'company_id');

create policy "company update orders"
  on public.orders
  for update
  using (company_id = auth.jwt() ->> 'company_id')
  with check (company_id = auth.jwt() ->> 'company_id');

create policy "company delete orders"
  on public.orders
  for delete
  using (company_id = auth.jwt() ->> 'company_id');
