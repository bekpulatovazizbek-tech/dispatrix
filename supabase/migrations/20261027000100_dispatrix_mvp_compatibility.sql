-- Keep the existing logistics schema and expose the shape used by the current UI.
-- Existing company data is retained; this migration only adds compatible fields,
-- views, operational trips, estimates, and private document storage.

begin;

-- Supabase's active grants include broad table privileges for anon/authenticated.
-- RLS does not constrain TRUNCATE, so remove anon access and the bypass privilege.
revoke all privileges on all tables in schema public from public, anon;
revoke truncate, references, trigger on all tables in schema public from public, anon, authenticated;

-- Resolve company membership without exposing a SECURITY DEFINER helper in public.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

create or replace function private.current_company_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.company_id
  from public.profiles as p
  where p.id = (select auth.uid())
  limit 1;
$$;
alter function private.current_company_id() owner to postgres;
revoke all on function private.current_company_id() from public, anon;
grant execute on function private.current_company_id() to authenticated;

-- Move existing tenant policies to the private helper, then remove the public one.
do $$
declare
  p record;
  using_sql text;
  check_sql text;
begin
  for p in
    select schemaname, tablename, policyname, qual, with_check
    from pg_policies
    where schemaname = 'public'
      and (coalesce(qual, '') like '%current_company_id%'
        or coalesce(with_check, '') like '%current_company_id%')
  loop
    -- Replace old unqualified/public helpers without rewriting an existing
    -- private.current_company_id() into private.private.current_company_id().
    using_sql := regexp_replace(
      regexp_replace(p.qual, '(^|[^.])public[.]current_company_id[(][)]', '\1private.current_company_id()', 'g'),
      '(^|[^.])current_company_id[(][)]', '\1private.current_company_id()', 'g');
    check_sql := regexp_replace(
      regexp_replace(p.with_check, '(^|[^.])public[.]current_company_id[(][)]', '\1private.current_company_id()', 'g'),
      '(^|[^.])current_company_id[(][)]', '\1private.current_company_id()', 'g');
    if p.qual is not null and p.with_check is not null then
      execute format('alter policy %I on %I.%I using (%s) with check (%s)', p.policyname, p.schemaname, p.tablename, using_sql, check_sql);
    elsif p.qual is not null then
      execute format('alter policy %I on %I.%I using (%s)', p.policyname, p.schemaname, p.tablename, using_sql);
    elsif p.with_check is not null then
      execute format('alter policy %I on %I.%I with check (%s)', p.policyname, p.schemaname, p.tablename, check_sql);
    end if;
  end loop;
end;
$$;

drop function if exists public.current_company_id();

-- A profile must not be able to move itself into another tenant.
drop policy if exists profile_access on public.profiles;
drop policy if exists profiles_select_self_or_company on public.profiles;
drop policy if exists profiles_update_self on public.profiles;
create policy profiles_select_self_or_company
  on public.profiles for select to authenticated
  using (id = (select auth.uid()) or company_id = (select private.current_company_id()));
create policy profiles_update_self
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));
revoke insert, delete, update on public.profiles from authenticated;
grant update (full_name, phone) on public.profiles to authenticated;

-- Keep the audited per-user company signup behavior, but harden its search path
-- and prevent direct RPC calls. The auth trigger continues to invoke this function.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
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
alter function public.handle_new_user() owner to postgres;
revoke all on function public.handle_new_user() from public, anon, authenticated;

alter table public.companies
  add column if not exists currency text not null default 'KZT';

alter table public.drivers
  add column if not exists name text,
  add column if not exists rating numeric(2,1) check (rating between 0 and 5),
  add column if not exists completed_trips integer not null default 0 check (completed_trips >= 0);

create or replace function public.sync_dispatrix_driver_name()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.name := coalesce(nullif(trim(new.name), ''), new.full_name);
    new.full_name := coalesce(nullif(trim(new.full_name), ''), new.name);
  elsif new.name is distinct from old.name then
    new.full_name := new.name;
  elsif new.full_name is distinct from old.full_name then
    new.name := new.full_name;
  end if;
  return new;
end;
$$;
revoke all on function public.sync_dispatrix_driver_name() from public, anon, authenticated;
drop trigger if exists drivers_sync_dispatrix_name on public.drivers;
create trigger drivers_sync_dispatrix_name
  before insert or update of name, full_name on public.drivers
  for each row execute function public.sync_dispatrix_driver_name();
update public.drivers set name = full_name where name is null;

alter table public.vehicles
  add column if not exists brand text,
  add column if not exists model text,
  add column if not exists capacity_tons numeric,
  add column if not exists volume_m3 numeric(8,2),
  add column if not exists mileage_km integer,
  add column if not exists maintenance_due date;

-- Split known multi-word manufacturers before using a one-word fallback.
-- The original make_model value is always retained as the source of truth.
create or replace function private.parse_dispatrix_vehicle_name(p_value text)
returns table(brand text, model text)
language plpgsql
immutable
set search_path = ''
as $$
declare
  normalized text := nullif(trim(p_value), '');
  parsed_brand text;
begin
  if normalized is null then
    return query select null::text, null::text;
    return;
  end if;

  if normalized ~* '^Mercedes-Benz([[:space:]]|$)' then
    parsed_brand := substring(normalized from '^[^[:space:]]+');
  elsif normalized ~* '^Mercedes[[:space:]]+Benz([[:space:]]|$)'
     or normalized ~* '^Western[[:space:]]+Star([[:space:]]|$)'
     or normalized ~* '^Great[[:space:]]+Wall([[:space:]]|$)'
     or normalized ~* '^Mack[[:space:]]+Trucks([[:space:]]|$)' then
    parsed_brand := substring(normalized from '^[^[:space:]]+[[:space:]]+[^[:space:]]+');
  else
    parsed_brand := substring(normalized from '^[^[:space:]]+');
  end if;

  return query select parsed_brand,
    nullif(trim(substr(normalized, char_length(parsed_brand) + 1)), '');
end;
$$;
alter function private.parse_dispatrix_vehicle_name(text) owner to postgres;
revoke all on function private.parse_dispatrix_vehicle_name(text) from public, anon;
grant execute on function private.parse_dispatrix_vehicle_name(text) to authenticated, service_role;

-- Preserve make_model/capacity_kg as source fields while backfilling the UI fields.
-- Kilograms divided by 1000 gives metric tonnes without rounding away source precision.
update public.vehicles
set brand = coalesce(brand, (select p.brand from private.parse_dispatrix_vehicle_name(make_model) p)),
    model = coalesce(model, (select p.model from private.parse_dispatrix_vehicle_name(make_model) p)),
    capacity_tons = coalesce(capacity_tons, capacity_kg / 1000.0);

create or replace function public.sync_dispatrix_vehicle_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  parsed_make_model text;
  parsed_brand text;
  parsed_model text;
begin
  if tg_op = 'INSERT' then
    if new.brand is not null or new.model is not null then
      new.make_model := concat_ws(' ', nullif(trim(new.brand), ''), nullif(trim(new.model), ''));
    elsif new.make_model is not null then
      select p.brand,p.model into parsed_brand,parsed_model
      from private.parse_dispatrix_vehicle_name(new.make_model) p;
      new.brand := parsed_brand;
      new.model := parsed_model;
    end if;
    if new.capacity_tons is not null then new.capacity_kg := new.capacity_tons * 1000.0;
    elsif new.capacity_kg is not null then new.capacity_tons := new.capacity_kg / 1000.0; end if;
  else
    if new.brand is distinct from old.brand or new.model is distinct from old.model then
      new.make_model := concat_ws(' ', nullif(trim(new.brand), ''), nullif(trim(new.model), ''));
    elsif new.make_model is distinct from old.make_model then
      select p.brand,p.model into parsed_brand,parsed_model
      from private.parse_dispatrix_vehicle_name(new.make_model) p;
      new.brand := parsed_brand;
      new.model := parsed_model;
    end if;
    if new.capacity_tons is distinct from old.capacity_tons then new.capacity_kg := new.capacity_tons * 1000.0;
    elsif new.capacity_kg is distinct from old.capacity_kg then new.capacity_tons := new.capacity_kg / 1000.0; end if;
  end if;
  return new;
end;
$$;
alter function public.sync_dispatrix_vehicle_fields() owner to postgres;
revoke all on function public.sync_dispatrix_vehicle_fields() from public, anon, authenticated;
drop trigger if exists vehicles_sync_dispatrix_fields on public.vehicles;
create trigger vehicles_sync_dispatrix_fields
  before insert or update of brand, model, make_model, capacity_tons, capacity_kg on public.vehicles
  for each row execute function public.sync_dispatrix_vehicle_fields();

-- Order columns used by the current dispatcher interface.
alter table public.orders
  add column if not exists cargo text,
  add column if not exists customer_name text,
  add column if not exists pickup_location text,
  add column if not exists delivery_location text,
  add column if not exists pickup_date date,
  add column if not exists delivery_date date,
  add column if not exists truck_type text,
  add column if not exists price_amount numeric(14,2),
  add column if not exists currency text not null default 'KZT',
  add column if not exists priority text not null default 'normal',
  add column if not exists notes text not null default '',
  add column if not exists intermediate_stops jsonb not null default '[]'::jsonb;

alter table public.orders
  alter column order_number set default ('DSP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)));

-- The active schema was audited: this is the existing orders status constraint.
-- Drop only that known constraint; leave every other CHECK constraint intact.
alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders
  drop constraint if exists orders_dispatrix_status_check;
alter table public.orders
  add constraint orders_dispatrix_status_check
  check (status in ('new','prepared','assigned','loading','loaded','in_transit','border','customs','unloading','delivered','delayed','cancelled','closed'));
alter table public.orders
  drop constraint if exists orders_dispatrix_priority_check;
alter table public.orders
  add constraint orders_dispatrix_priority_check check (priority in ('normal','high'));
create or replace function public.sync_dispatrix_order_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.cargo := coalesce(new.cargo, new.cargo_description);
    new.cargo_description := coalesce(new.cargo_description, new.cargo);
    new.pickup_location := coalesce(new.pickup_location, new.pickup_city, new.pickup_address);
    new.pickup_city := coalesce(new.pickup_city, new.pickup_location);
    new.delivery_location := coalesce(new.delivery_location, new.delivery_city, new.delivery_address);
    new.delivery_city := coalesce(new.delivery_city, new.delivery_location);
    new.pickup_date := coalesce(new.pickup_date, new.pickup_at::date);
    new.pickup_at := coalesce(new.pickup_at, new.pickup_date::timestamp at time zone 'UTC');
    new.delivery_date := coalesce(new.delivery_date, new.delivery_deadline::date);
    new.delivery_deadline := coalesce(new.delivery_deadline, new.delivery_date::timestamp at time zone 'UTC');
    if new.price_amount is null then new.price_amount := new.revenue; else new.revenue := new.price_amount; end if;
  else
    if new.cargo is distinct from old.cargo then new.cargo_description := new.cargo;
    elsif new.cargo_description is distinct from old.cargo_description then new.cargo := new.cargo_description; end if;
    if new.pickup_location is distinct from old.pickup_location then new.pickup_city := new.pickup_location;
    elsif new.pickup_city is distinct from old.pickup_city then new.pickup_location := new.pickup_city; end if;
    if new.delivery_location is distinct from old.delivery_location then new.delivery_city := new.delivery_location;
    elsif new.delivery_city is distinct from old.delivery_city then new.delivery_location := new.delivery_city; end if;
    if new.pickup_date is distinct from old.pickup_date then new.pickup_at := new.pickup_date::timestamp at time zone 'UTC';
    elsif new.pickup_at is distinct from old.pickup_at then new.pickup_date := new.pickup_at::date; end if;
    if new.delivery_date is distinct from old.delivery_date then new.delivery_deadline := new.delivery_date::timestamp at time zone 'UTC';
    elsif new.delivery_deadline is distinct from old.delivery_deadline then new.delivery_date := new.delivery_deadline::date; end if;
    if new.price_amount is distinct from old.price_amount then new.revenue := coalesce(new.price_amount, 0);
    elsif new.revenue is distinct from old.revenue then new.price_amount := new.revenue; end if;
  end if;
  return new;
end;
$$;
revoke all on function public.sync_dispatrix_order_fields() from public, anon, authenticated;
drop trigger if exists orders_sync_dispatrix_fields on public.orders;
create trigger orders_sync_dispatrix_fields
  before insert or update on public.orders
  for each row execute function public.sync_dispatrix_order_fields();
update public.orders set
  cargo = coalesce(cargo, cargo_description),
  customer_name = coalesce(customer_name, (select c.name from public.customers c where c.id = orders.customer_id)),
  pickup_location = coalesce(pickup_location, pickup_city, pickup_address),
  delivery_location = coalesce(delivery_location, delivery_city, delivery_address),
  pickup_date = coalesce(pickup_date, pickup_at::date),
  delivery_date = coalesce(delivery_date, delivery_deadline::date),
  price_amount = coalesce(price_amount, revenue);

-- A dispatcher trip is the operational execution of an order.
-- Unique company/id indexes are referenced by composite foreign keys below.
create unique index if not exists orders_company_id_id_key on public.orders(company_id, id);
create unique index if not exists drivers_company_id_id_key on public.drivers(company_id, id);
create unique index if not exists vehicles_company_id_id_key on public.vehicles(company_id, id);
create unique index if not exists customers_company_id_id_key on public.customers(company_id, id);

-- Orders must not refer to another tenant's customer either.
alter table public.orders
  drop constraint if exists orders_customer_id_fkey,
  drop constraint if exists orders_company_customer_fkey,
  add constraint orders_company_customer_fkey
    foreign key (company_id, customer_id) references public.customers(company_id, id) on delete set null (customer_id);

-- Orders also carry direct resource references used by older UI/API paths.
-- Replace the global-ID-only FKs so an order cannot point across companies.
alter table public.orders
  drop constraint if exists orders_driver_id_fkey,
  drop constraint if exists orders_vehicle_id_fkey,
  drop constraint if exists orders_company_driver_fkey,
  drop constraint if exists orders_company_vehicle_fkey,
  add constraint orders_company_driver_fkey
    foreign key (company_id, driver_id) references public.drivers(company_id, id) on delete set null (driver_id),
  add constraint orders_company_vehicle_fkey
    foreign key (company_id, vehicle_id) references public.vehicles(company_id, id) on delete set null (vehicle_id);

-- Keep operational metadata tenant-consistent as well. Existing rows are
-- retained; any cross-company legacy references make this transaction fail
-- so they can be audited and repaired explicitly before retrying.
alter table public.expenses
  drop constraint if exists expenses_order_id_fkey,
  drop constraint if exists expenses_driver_id_fkey,
  drop constraint if exists expenses_vehicle_id_fkey,
  drop constraint if exists expenses_company_order_fkey,
  drop constraint if exists expenses_company_driver_fkey,
  drop constraint if exists expenses_company_vehicle_fkey,
  add constraint expenses_company_order_fkey
    foreign key (company_id, order_id) references public.orders(company_id, id) on delete cascade,
  add constraint expenses_company_driver_fkey
    foreign key (company_id, driver_id) references public.drivers(company_id, id) on delete set null (driver_id),
  add constraint expenses_company_vehicle_fkey
    foreign key (company_id, vehicle_id) references public.vehicles(company_id, id) on delete set null (vehicle_id);

alter table public.problems
  drop constraint if exists problems_order_id_fkey,
  drop constraint if exists problems_driver_id_fkey,
  drop constraint if exists problems_vehicle_id_fkey,
  drop constraint if exists problems_company_order_fkey,
  drop constraint if exists problems_company_driver_fkey,
  drop constraint if exists problems_company_vehicle_fkey,
  add constraint problems_company_order_fkey
    foreign key (company_id, order_id) references public.orders(company_id, id) on delete cascade,
  add constraint problems_company_driver_fkey
    foreign key (company_id, driver_id) references public.drivers(company_id, id) on delete set null (driver_id),
  add constraint problems_company_vehicle_fkey
    foreign key (company_id, vehicle_id) references public.vehicles(company_id, id) on delete set null (vehicle_id);

-- Assign GPS history to a tenant only when all linked resources agree. Keep
-- unassigned legacy rows in place, but reject ambiguous historical ownership.
alter table public.locations add column if not exists company_id uuid;
do $$
begin
  if exists (
    select 1
    from public.locations as l
    left join public.vehicles as v on v.id = l.vehicle_id
    left join public.drivers as d on d.id = l.driver_id
    left join public.orders as o on o.id = l.order_id
    where (l.company_id is not null and v.company_id is not null and l.company_id <> v.company_id)
       or (l.company_id is not null and d.company_id is not null and l.company_id <> d.company_id)
       or (l.company_id is not null and o.company_id is not null and l.company_id <> o.company_id)
       or (v.company_id is not null and d.company_id is not null and v.company_id <> d.company_id)
       or (v.company_id is not null and o.company_id is not null and v.company_id <> o.company_id)
       or (d.company_id is not null and o.company_id is not null and d.company_id <> o.company_id)
  ) then
    raise exception 'Conflicting company ownership in legacy GPS history; review locations before retrying'
      using errcode = '23514';
  end if;
end;
$$;
update public.locations as l
set company_id = source.tenant_id
from (
  select l2.id, coalesce(v.company_id, d.company_id, o.company_id) as tenant_id
  from public.locations as l2
  left join public.vehicles as v on v.id = l2.vehicle_id
  left join public.drivers as d on d.id = l2.driver_id
  left join public.orders as o on o.id = l2.order_id
) as source
where l.id = source.id and l.company_id is null and source.tenant_id is not null;

-- Legacy rows with no tenant-bearing reference remain preserved and unassigned.
-- New writes need a company; the trigger derives it for existing app callers.
alter table public.locations drop constraint if exists locations_company_required_check;
alter table public.locations
  add constraint locations_company_required_check check (company_id is not null) not valid;

create or replace function public.validate_dispatrix_location_tenant()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  linked_company uuid;
  record_company uuid;
begin
  record_company := new.company_id;
  if record_company is null then
    if new.vehicle_id is not null then
      select v.company_id into record_company from public.vehicles as v where v.id = new.vehicle_id;
    elsif new.driver_id is not null then
      select d.company_id into record_company from public.drivers as d where d.id = new.driver_id;
    elsif new.order_id is not null then
      select o.company_id into record_company from public.orders as o where o.id = new.order_id;
    end if;
  end if;
  if record_company is null then
    raise exception 'GPS history must identify its company or a company-owned resource'
      using errcode = '23514';
  end if;
  if new.vehicle_id is not null then
    select v.company_id into linked_company from public.vehicles as v where v.id = new.vehicle_id;
    if linked_company is distinct from record_company then
      raise exception 'GPS vehicle belongs to a different company' using errcode = '23503';
    end if;
  end if;
  if new.driver_id is not null then
    select d.company_id into linked_company from public.drivers as d where d.id = new.driver_id;
    if linked_company is distinct from record_company then
      raise exception 'GPS driver belongs to a different company' using errcode = '23503';
    end if;
  end if;
  if new.order_id is not null then
    select o.company_id into linked_company from public.orders as o where o.id = new.order_id;
    if linked_company is distinct from record_company then
      raise exception 'GPS order belongs to a different company' using errcode = '23503';
    end if;
  end if;
  new.company_id := record_company;
  return new;
end;
$$;
revoke all on function public.validate_dispatrix_location_tenant() from public, anon, authenticated;
drop trigger if exists locations_validate_dispatrix_tenant on public.locations;
create trigger locations_validate_dispatrix_tenant
  before insert or update of company_id, vehicle_id, driver_id, order_id on public.locations
  for each row execute function public.validate_dispatrix_location_tenant();

alter table public.locations
  drop constraint if exists locations_vehicle_id_fkey,
  drop constraint if exists locations_driver_id_fkey,
  drop constraint if exists locations_order_id_fkey,
  drop constraint if exists locations_company_id_fkey,
  drop constraint if exists locations_company_vehicle_fkey,
  drop constraint if exists locations_company_driver_fkey,
  drop constraint if exists locations_company_order_fkey,
  add constraint locations_company_id_fkey
    foreign key (company_id) references public.companies(id) on delete restrict,
  add constraint locations_company_vehicle_fkey
    foreign key (company_id, vehicle_id) references public.vehicles(company_id, id) on delete restrict,
  add constraint locations_company_driver_fkey
    foreign key (company_id, driver_id) references public.drivers(company_id, id) on delete set null (driver_id),
  add constraint locations_company_order_fkey
    foreign key (company_id, order_id) references public.orders(company_id, id) on delete set null (order_id);

drop policy if exists locations_access on public.locations;
create policy locations_access on public.locations for all to authenticated
  using (company_id = (select private.current_company_id()))
  with check (company_id = (select private.current_company_id()));

create table if not exists public.trips (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  order_id uuid not null unique,
  driver_id uuid,
  truck_id uuid,
  status text not null default 'assigned' check (status in ('new','assigned','loading','in_transit','border','customs','unloading','delivered','delayed','cancelled')),
  eta timestamptz,
  current_location text,
  location_updated_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.trips
  drop constraint if exists trips_company_order_fkey,
  drop constraint if exists trips_company_driver_fkey,
  drop constraint if exists trips_company_truck_fkey,
  add constraint trips_company_order_fkey
    foreign key (company_id, order_id) references public.orders(company_id, id) on delete cascade,
  add constraint trips_company_driver_fkey
    foreign key (company_id, driver_id) references public.drivers(company_id, id) on delete set null (driver_id),
  add constraint trips_company_truck_fkey
    foreign key (company_id, truck_id) references public.vehicles(company_id, id) on delete set null (truck_id);
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.trips'::regclass and conname = 'trips_company_id_id_key'
  ) then
    alter table public.trips add constraint trips_company_id_id_key unique(company_id, id);
  end if;
end;
$$;
alter table public.trips enable row level security;
drop policy if exists trips_company_access on public.trips;
create policy trips_company_access on public.trips for all to authenticated
  using (company_id = (select private.current_company_id()))
  with check (company_id = (select private.current_company_id()));
revoke all on public.trips from public, anon, authenticated;
grant select, insert, update on public.trips to authenticated;
create unique index if not exists trips_active_driver_unique
  on public.trips(driver_id) where driver_id is not null and status not in ('delivered','cancelled');
create unique index if not exists trips_active_vehicle_unique
  on public.trips(truck_id) where truck_id is not null and status not in ('delivered','cancelled');

-- Views keep the existing UI names while the database retains its original model.
create or replace view public.company_memberships with (security_invoker = true) as
  select id as user_id, company_id,
    case role when 'admin' then 'owner' else role end as role,
    full_name as display_name, created_at
  from public.profiles where company_id is not null;
revoke all on public.company_memberships from public, anon, authenticated;
grant select on public.company_memberships to authenticated;

create or replace view public.trucks with (security_invoker = true) as
  select id, company_id, brand, model, plate_number as number,
    vehicle_type as type, status, capacity_tons, volume_m3, mileage_km,
    maintenance_due, created_at
  from public.vehicles;
revoke all on public.trucks from public, anon, authenticated;
grant select, insert, update, delete on public.trucks to authenticated;

-- Cost estimates are forecasts, separate from actual expenses.
create table if not exists public.cost_estimates (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  order_id uuid not null unique,
  distance_km numeric(10,2) not null default 0 check (distance_km >= 0),
  fuel_liters_per_100_km numeric(7,2) not null default 0 check (fuel_liters_per_100_km >= 0),
  fuel_price_per_liter numeric(12,2) not null default 0 check (fuel_price_per_liter >= 0),
  fuel_type text not null default 'ДТ',
  fuel_price_checked_at date,
  tolls numeric(14,2) not null default 0 check (tolls >= 0),
  driver_pay numeric(14,2) not null default 0 check (driver_pay >= 0),
  commission_percent numeric(5,2) not null default 0 check (commission_percent between 0 and 100),
  currency text not null default 'KZT',
  route_duration_minutes integer check (route_duration_minutes >= 0),
  route_updated_at timestamptz,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
alter table public.cost_estimates
  drop constraint if exists cost_estimates_company_order_fkey,
  add constraint cost_estimates_company_order_fkey
    foreign key (company_id, order_id) references public.orders(company_id, id) on delete cascade;
alter table public.cost_estimates enable row level security;
drop policy if exists cost_estimates_company_access on public.cost_estimates;
create policy cost_estimates_company_access on public.cost_estimates for all to authenticated
  using (company_id = (select private.current_company_id()))
  with check (company_id = (select private.current_company_id()));
revoke all on public.cost_estimates from public, anon, authenticated;
grant select, insert, update, delete on public.cost_estimates to authenticated;

-- Fit existing documents to the app's storage metadata shape.
alter table public.documents
  add column if not exists trip_id uuid,
  add column if not exists type text not null default 'other',
  add column if not exists content_type text;
alter table public.documents
  drop constraint if exists documents_order_id_fkey,
  drop constraint if exists documents_driver_id_fkey,
  drop constraint if exists documents_vehicle_id_fkey,
  drop constraint if exists documents_company_order_fkey,
  drop constraint if exists documents_company_trip_fkey,
  drop constraint if exists documents_company_driver_fkey,
  drop constraint if exists documents_company_vehicle_fkey;
alter table public.documents
  add constraint documents_company_order_fkey
    foreign key (company_id, order_id) references public.orders(company_id, id) on delete cascade,
  add constraint documents_company_trip_fkey
    foreign key (company_id, trip_id) references public.trips(company_id, id) on delete set null (trip_id),
  add constraint documents_company_driver_fkey
    foreign key (company_id, driver_id) references public.drivers(company_id, id) on delete set null (driver_id),
  add constraint documents_company_vehicle_fkey
    foreign key (company_id, vehicle_id) references public.vehicles(company_id, id) on delete set null (vehicle_id);

-- Alerts and status history are exposed under the names already used by the UI.
alter table public.alerts
  add column if not exists user_id uuid references auth.users(id) on delete set null,
  add column if not exists read_at timestamptz;
alter table public.alerts
  drop constraint if exists alerts_order_id_fkey,
  drop constraint if exists alerts_driver_id_fkey,
  drop constraint if exists alerts_vehicle_id_fkey,
  drop constraint if exists alerts_company_order_fkey,
  drop constraint if exists alerts_company_driver_fkey,
  drop constraint if exists alerts_company_vehicle_fkey;
alter table public.alerts
  add constraint alerts_company_order_fkey
    foreign key (company_id, order_id) references public.orders(company_id, id) on delete cascade,
  add constraint alerts_company_driver_fkey
    foreign key (company_id, driver_id) references public.drivers(company_id, id) on delete set null (driver_id),
  add constraint alerts_company_vehicle_fkey
    foreign key (company_id, vehicle_id) references public.vehicles(company_id, id) on delete set null (vehicle_id);

create or replace view public.notifications with (security_invoker = true) as
  select a.id, a.company_id, a.user_id, t.id as trip_id,
    a.type, a.title, a.message, a.read_at, a.created_at
  from public.alerts as a
  left join public.trips as t
    on t.company_id = a.company_id and t.order_id = a.order_id;
revoke all on public.notifications from public, anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

-- Keep notification acknowledgement as the only writable alert field.
revoke update on public.alerts from public, anon, authenticated;
revoke update (id, company_id, order_id, vehicle_id, driver_id, type, priority, title, message,
  acknowledged, created_at, user_id) on public.alerts from public, anon, authenticated;
grant update (read_at) on public.alerts to authenticated;

create or replace function public.mark_dispatrix_notification_read()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id
    or new.company_id is distinct from old.company_id
    or new.user_id is distinct from old.user_id
    or new.trip_id is distinct from old.trip_id
    or new.type is distinct from old.type
    or new.title is distinct from old.title
    or new.message is distinct from old.message
    or new.created_at is distinct from old.created_at then
    raise exception 'Only read_at can be changed on notifications' using errcode = '42501';
  end if;
  update public.alerts set read_at = new.read_at where id = old.id;
  return new;
end;
$$;
alter function public.mark_dispatrix_notification_read() owner to postgres;
revoke all on function public.mark_dispatrix_notification_read() from public, anon, authenticated;
drop trigger if exists notifications_mark_dispatrix_read on public.notifications;
create trigger notifications_mark_dispatrix_read
  instead of update on public.notifications
  for each row execute function public.mark_dispatrix_notification_read();

create or replace view public.trip_events with (security_invoker = true) as
  select h.id, t.id as trip_id, coalesce(h.note, h.status) as message, h.created_at
  from public.order_status_history as h
  join public.trips as t on t.order_id = h.order_id;
revoke all on public.trip_events from public, anon, authenticated;
grant select on public.trip_events to authenticated;

create or replace function public.sync_dispatrix_trip()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  event_text text;
  alert_type text;
  alert_title text;
  driver_state text;
  vehicle_state text;
  driver_requires_available boolean;
  vehicle_requires_available boolean;
begin
  -- Lock selected resources before changing any related row. Invalid/offline
  -- resources abort the whole trip statement before status/history/alert writes.
  if new.status not in ('delivered','cancelled') then
    if new.driver_id is not null then
      select d.status into driver_state
      from public.drivers as d
      where d.id = new.driver_id and d.company_id = new.company_id
      for update;
      if tg_op = 'INSERT' then
        driver_requires_available := true;
      else
        driver_requires_available := old.driver_id is distinct from new.driver_id
          or old.status in ('delivered','cancelled');
      end if;
      if driver_state is null
        or (driver_requires_available and driver_state is distinct from 'available')
        or (not driver_requires_available and driver_state not in ('available','on_trip')) then
        raise exception 'Driver % is not available for this trip', new.driver_id using errcode = '23514';
      end if;
    end if;
    if new.truck_id is not null then
      select v.status into vehicle_state
      from public.vehicles as v
      where v.id = new.truck_id and v.company_id = new.company_id
      for update;
      if tg_op = 'INSERT' then
        vehicle_requires_available := true;
      else
        vehicle_requires_available := old.truck_id is distinct from new.truck_id
          or old.status in ('delivered','cancelled');
      end if;
      if vehicle_state is null
        or (vehicle_requires_available and vehicle_state is distinct from 'available')
        or (not vehicle_requires_available and vehicle_state not in ('available','assigned')) then
        raise exception 'Vehicle % is not available for this trip', new.truck_id using errcode = '23514';
      end if;
    end if;
  end if;

  update public.orders
  set status = new.status, driver_id = new.driver_id, vehicle_id = new.truck_id,
      updated_at = new.updated_at
  where id = new.order_id and company_id = new.company_id;

  if tg_op = 'UPDATE' then
    if old.driver_id is distinct from new.driver_id and old.driver_id is not null then
      update public.drivers set status = 'available' where id = old.driver_id and company_id = new.company_id;
    end if;
    if old.truck_id is distinct from new.truck_id and old.truck_id is not null then
      update public.vehicles set status = 'available' where id = old.truck_id and company_id = new.company_id;
    end if;
  end if;

  if new.status in ('delivered','cancelled') then
    update public.drivers set status = 'available' where id = new.driver_id and company_id = new.company_id;
    update public.vehicles set status = 'available' where id = new.truck_id and company_id = new.company_id;
  else
    update public.drivers set status = 'on_trip' where id = new.driver_id and company_id = new.company_id;
    update public.vehicles set status = 'assigned' where id = new.truck_id and company_id = new.company_id;
  end if;

  if tg_op = 'INSERT' then
    event_text := 'Создана перевозка и назначены ресурсы';
    alert_type := 'assignment';
    alert_title := 'Обновлена перевозка';
  else
    if old.status is distinct from new.status then
      event_text := 'Статус перевозки: ' || old.status || ' → ' || new.status;
      alert_type := case when new.status = 'delayed' then 'delay' else 'status' end;
      alert_title := case when new.status = 'delayed' then 'Перевозка задерживается' else 'Изменён статус перевозки' end;
    else
      event_text := 'Назначение водителя или машины изменено';
      alert_type := 'assignment';
      alert_title := 'Обновлено назначение ресурсов';
    end if;
  end if;

  insert into public.order_status_history(order_id, status, note, changed_by)
  values (new.order_id, new.status, event_text, (select auth.uid()));
  insert into public.alerts(company_id, order_id, driver_id, vehicle_id, type, title, message, user_id)
  values (new.company_id, new.order_id, new.driver_id, new.truck_id, alert_type, alert_title, event_text, (select auth.uid()));
  return new;
end;
$$;
revoke all on function public.sync_dispatrix_trip() from public, anon, authenticated;
drop trigger if exists trips_sync_dispatrix on public.trips;
create trigger trips_sync_dispatrix
  after insert or update of status, driver_id, truck_id on public.trips
  for each row execute function public.sync_dispatrix_trip();

-- Order/company cascades remove trips; release still-existing resources atomically.
create or replace function public.release_dispatrix_trip_resources()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.driver_id is not null then
    update public.drivers as d set status = 'available'
    where d.id = old.driver_id and d.company_id = old.company_id
      and not exists (
        select 1 from public.trips as t
        where t.driver_id = d.id and t.company_id = d.company_id
          and t.status not in ('delivered', 'cancelled')
      );
  end if;
  if old.truck_id is not null then
    update public.vehicles as v set status = 'available'
    where v.id = old.truck_id and v.company_id = old.company_id
      and not exists (
        select 1 from public.trips as t
        where t.truck_id = v.id and t.company_id = v.company_id
          and t.status not in ('delivered', 'cancelled')
      );
  end if;
  return old;
end;
$$;
alter function public.release_dispatrix_trip_resources() owner to postgres;
revoke all on function public.release_dispatrix_trip_resources() from public, anon, authenticated;
drop trigger if exists trips_release_dispatrix_resources on public.trips;
create trigger trips_release_dispatrix_resources
  after delete on public.trips
  for each row execute function public.release_dispatrix_trip_resources();

-- Keep documents private and scope every object to the company folder.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('trip-documents', 'trip-documents', false, 15728640, array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists dispatrix_trip_documents_select on storage.objects;
create policy dispatrix_trip_documents_select on storage.objects for select to authenticated
  using (bucket_id = 'trip-documents' and (storage.foldername(name))[1] = (select private.current_company_id())::text);
drop policy if exists dispatrix_trip_documents_insert on storage.objects;
create policy dispatrix_trip_documents_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'trip-documents' and (storage.foldername(name))[1] = (select private.current_company_id())::text);
drop policy if exists dispatrix_trip_documents_delete on storage.objects;
create policy dispatrix_trip_documents_delete on storage.objects for delete to authenticated
  using (bucket_id = 'trip-documents' and (storage.foldername(name))[1] = (select private.current_company_id())::text);

commit;
