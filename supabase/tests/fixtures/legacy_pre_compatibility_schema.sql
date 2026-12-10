-- Test-only snapshot of the pre-compatibility public schema.
-- Run only in the disposable Supabase local database. Supabase provides auth,
-- storage, and the anon/authenticated/service_role database roles.
begin;

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  legal_name text,
  country text,
  city text,
  phone text,
  email text,
  created_at timestamptz not null default now()
);
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  company_id uuid references public.companies(id) on delete set null,
  full_name text,
  role text not null default 'dispatcher' check (role in ('admin','dispatcher','driver','manager')),
  phone text,
  created_at timestamptz not null default now()
);
create table public.drivers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  full_name text not null,
  phone text,
  telegram_id text,
  status text not null default 'available' check (status in ('available','assigned','on_trip','offline')),
  license_number text,
  license_expiry date,
  current_lat numeric,
  current_lng numeric,
  last_location_at timestamptz,
  created_at timestamptz not null default now()
);
create table public.vehicles (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  plate_number text not null,
  vehicle_type text,
  make_model text,
  capacity_kg numeric,
  status text not null default 'available' check (status in ('available','assigned','moving','maintenance','offline')),
  current_lat numeric,
  current_lng numeric,
  last_location_at timestamptz,
  created_at timestamptz not null default now(),
  constraint vehicles_company_id_plate_number_key unique(company_id, plate_number)
);
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  contact_name text,
  phone text,
  email text,
  created_at timestamptz not null default now()
);
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  order_number text not null,
  customer_id uuid references public.customers(id) on delete set null,
  cargo_description text,
  cargo_type text,
  weight_kg numeric,
  volume_m3 numeric,
  pickup_address text,
  pickup_city text,
  pickup_country text,
  pickup_at timestamptz,
  delivery_address text,
  delivery_city text,
  delivery_country text,
  delivery_deadline timestamptz,
  vehicle_id uuid references public.vehicles(id) on delete set null,
  driver_id uuid references public.drivers(id) on delete set null,
  status text not null default 'new' check (status in ('new','prepared','assigned','loading','loaded','in_transit','border','unloading','delivered','cancelled','closed')),
  revenue numeric not null default 0,
  estimated_fuel_cost numeric not null default 0,
  driver_cost numeric not null default 0,
  toll_cost numeric not null default 0,
  other_cost numeric not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint orders_company_id_order_number_key unique(company_id, order_number)
);
create table public.order_status_history (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  status text not null,
  note text,
  changed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  order_id uuid references public.orders(id) on delete cascade,
  vehicle_id uuid references public.vehicles(id) on delete set null,
  driver_id uuid references public.drivers(id) on delete set null,
  type text not null,
  priority text not null default 'medium' check (priority in ('critical','high','medium','low')),
  title text not null,
  message text,
  acknowledged boolean not null default false,
  created_at timestamptz not null default now()
);
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  order_id uuid references public.orders(id) on delete cascade,
  driver_id uuid references public.drivers(id) on delete set null,
  vehicle_id uuid references public.vehicles(id) on delete set null,
  document_type text not null,
  file_path text,
  file_name text,
  status text not null default 'uploaded' check (status in ('required','uploaded','verified','rejected')),
  created_at timestamptz not null default now()
);
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  order_id uuid references public.orders(id) on delete cascade,
  vehicle_id uuid references public.vehicles(id) on delete set null,
  driver_id uuid references public.drivers(id) on delete set null,
  category text not null check (category in ('fuel','toll','parking','customs','repair','driver','other')),
  amount numeric not null,
  currency text not null default 'USD',
  note text,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create table public.locations (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid references public.vehicles(id) on delete cascade,
  driver_id uuid references public.drivers(id) on delete set null,
  order_id uuid references public.orders(id) on delete set null,
  latitude numeric not null,
  longitude numeric not null,
  speed_kmh numeric,
  heading numeric,
  source text,
  recorded_at timestamptz not null default now()
);
create table public.problems (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  order_id uuid references public.orders(id) on delete cascade,
  driver_id uuid references public.drivers(id) on delete set null,
  vehicle_id uuid references public.vehicles(id) on delete set null,
  problem_type text not null,
  description text,
  latitude numeric,
  longitude numeric,
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);

-- Representative legacy GPS history: one fully linked record and one orphan
-- record whose original tenant cannot be inferred without guessing.
insert into public.companies(id,name) values
  ('00000000-0000-0000-0000-000000000001','Legacy GPS company');
insert into public.drivers(id,company_id,full_name,status) values
  ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','Legacy GPS driver','available');
insert into public.vehicles(id,company_id,plate_number,vehicle_type,make_model,capacity_kg,status) values
  ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001','LEGACY-GPS-1','Truck','Legacy Truck',10000,'available');
insert into public.orders(id,company_id,order_number,status) values
  ('00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001','LEGACY-GPS-1','new');
insert into public.locations(id,vehicle_id,driver_id,order_id,latitude,longitude,source) values
  ('00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000004',41.1,69.1,'legacy-linked-fixture'),
  ('00000000-0000-0000-0000-000000000006',null,null,null,41.2,69.2,'legacy-unassigned-fixture');

create or replace function public.current_company_id()
returns uuid language sql stable set search_path = 'public'
as $$ select company_id from public.profiles where id = (select auth.uid()) $$;

create policy profile_access on public.profiles for all to authenticated
  using (id = (select auth.uid()) or company_id = (select public.current_company_id()))
  with check (id = (select auth.uid()) or company_id = (select public.current_company_id()));
create policy company_access on public.companies for all to authenticated
  using (id = (select public.current_company_id())) with check (id = (select public.current_company_id()));
create policy customers_access on public.customers for all to authenticated
  using (company_id = (select public.current_company_id())) with check (company_id = (select public.current_company_id()));
create policy drivers_access on public.drivers for all to authenticated
  using (company_id = (select public.current_company_id())) with check (company_id = (select public.current_company_id()));
create policy vehicles_access on public.vehicles for all to authenticated
  using (company_id = (select public.current_company_id())) with check (company_id = (select public.current_company_id()));
create policy orders_access on public.orders for all to authenticated
  using (company_id = (select public.current_company_id())) with check (company_id = (select public.current_company_id()));
create policy order_history_access on public.order_status_history for all to authenticated
  using (exists (select 1 from public.orders o where o.id = order_status_history.order_id and o.company_id = (select public.current_company_id())))
  with check (exists (select 1 from public.orders o where o.id = order_status_history.order_id and o.company_id = (select public.current_company_id())));
create policy alerts_access on public.alerts for all to authenticated
  using (company_id = (select public.current_company_id())) with check (company_id = (select public.current_company_id()));
create policy documents_access on public.documents for all to authenticated
  using (company_id = (select public.current_company_id())) with check (company_id = (select public.current_company_id()));
create policy expenses_access on public.expenses for all to authenticated
  using (company_id = (select public.current_company_id())) with check (company_id = (select public.current_company_id()));
create policy locations_access on public.locations for all to authenticated
  using (exists (select 1 from public.vehicles v where v.id = locations.vehicle_id and v.company_id = (select public.current_company_id())))
  with check (exists (select 1 from public.vehicles v where v.id = locations.vehicle_id and v.company_id = (select public.current_company_id())));
create policy problems_access on public.problems for all to authenticated
  using (company_id = (select public.current_company_id())) with check (company_id = (select public.current_company_id()));

do $$
declare table_name text;
begin
  foreach table_name in array array['companies','profiles','customers','drivers','vehicles','orders','order_status_history','alerts','documents','expenses','locations','problems'] loop
    execute format('alter table public.%I enable row level security', table_name);
  end loop;
end $$;
grant all on all tables in schema public to anon, authenticated;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = 'public'
as $$
declare company_uuid uuid;
begin
  insert into public.companies(name, legal_name, country, city, email)
  values ('My Logistics Company', 'My Logistics Company', 'Uzbekistan', 'Tashkent', new.email)
  returning id into company_uuid;
  insert into public.profiles(id, company_id, full_name, role, phone)
  values (new.id, company_uuid,
    coalesce(new.raw_user_meta_data->>'full_name', 'Dispatcher'),
    'admin', new.raw_user_meta_data->>'phone');
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

commit;
