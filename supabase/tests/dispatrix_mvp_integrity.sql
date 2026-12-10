-- Integration checks for a disposable local Supabase database only.
-- First apply tests/fixtures/legacy_pre_compatibility_schema.sql, then the
-- compatibility migration, then run this file with psql -v ON_ERROR_STOP=1.
-- Fixture rows and auth-trigger side effects are rolled back at the end.
begin;

create temporary table test_ids on commit drop as
select gen_random_uuid() user_a, gen_random_uuid() user_b,
       null::uuid company_a, null::uuid company_b,
       gen_random_uuid() customer_a, gen_random_uuid() customer_b,
       gen_random_uuid() driver_a, gen_random_uuid() driver_a2, gen_random_uuid() driver_b, gen_random_uuid() driver_b2,
       gen_random_uuid() truck_a, gen_random_uuid() truck_a2, gen_random_uuid() truck_b, gen_random_uuid() truck_b2,
       gen_random_uuid() order_a, gen_random_uuid() order_a2, gen_random_uuid() order_a3,
       gen_random_uuid() order_b, gen_random_uuid() order_b_unused, null::uuid trip_a;

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select user_a,'authenticated','authenticated',user_a::text||'@dispatrix-test.invalid','',now(),
       '{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now(),now()
from test_ids;

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select user_b,'authenticated','authenticated',user_b::text||'@dispatrix-test.invalid','',now(),
       '{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now(),now()
from test_ids;

update test_ids set company_a=(select company_id from public.profiles where id=user_a),
                    company_b=(select company_id from public.profiles where id=user_b);

do $$
begin
  if not exists (
    select 1 from public.locations
    where id='00000000-0000-0000-0000-000000000005'
      and company_id='00000000-0000-0000-0000-000000000001'
      and vehicle_id='00000000-0000-0000-0000-000000000003'
      and driver_id='00000000-0000-0000-0000-000000000002'
      and order_id='00000000-0000-0000-0000-000000000004'
  ) then raise exception 'Legacy linked GPS history was not preserved and assigned to its tenant'; end if;
  if not exists (
    select 1 from public.locations
    where id='00000000-0000-0000-0000-000000000006'
      and company_id is null and vehicle_id is null and driver_id is null and order_id is null
  ) then raise exception 'Unassignable legacy GPS history was not preserved'; end if;
  begin
    delete from public.companies where id='00000000-0000-0000-0000-000000000001';
    raise exception 'Company deletion unexpectedly removed a tenant with retained GPS history';
  exception when foreign_key_violation then null; end;
  if not exists(select 1 from public.locations where id='00000000-0000-0000-0000-000000000005')
     or not exists(select 1 from public.companies where id='00000000-0000-0000-0000-000000000001') then
    raise exception 'Blocked company deletion changed GPS history or company data';
  end if;
end;
$$;

insert into public.customers(id,company_id,name)
select customer_a,company_a,'Customer A' from test_ids
union all select customer_b,company_b,'Customer B' from test_ids;

insert into public.drivers(id,company_id,full_name,status)
select driver_a,company_a,'Driver A','available' from test_ids
union all select driver_a2,company_a,'Driver A2','available' from test_ids
  union all select driver_b,company_b,'Driver B','available' from test_ids
  union all select driver_b2,company_b,'Driver B2','available' from test_ids;
insert into public.vehicles(id,company_id,plate_number,vehicle_type,make_model,capacity_kg,status)
select truck_a,company_a,'TEST-A-1','Tent','Volvo FH 460',40000,'available' from test_ids
union all select truck_a2,company_a,'TEST-A-2','Tent','MAN TGX',18000,'available' from test_ids
  union all select truck_b,company_b,'TEST-B-1','Tent','DAF XF',25000,'available' from test_ids
  union all select truck_b2,company_b,'TEST-B-2','Tent','DAF XF',25000,'available' from test_ids;
insert into public.orders(id,company_id,customer_id,order_number,status)
select order_a,company_a,customer_a,'TEST-A-1','new' from test_ids
union all select order_a2,company_a,customer_a,'TEST-A-2','new' from test_ids
union all select order_a3,company_a,customer_a,'TEST-A-3','new' from test_ids
union all select order_b,company_b,customer_b,'TEST-B-1','new' from test_ids
union all select order_b_unused,company_b,customer_b,'TEST-B-2','new' from test_ids;
insert into public.cost_estimates(company_id,order_id) select company_b,order_b from test_ids;
insert into public.trips(company_id,order_id,driver_id,truck_id,status)
select company_b,order_b,driver_b,truck_b,'assigned' from test_ids;
insert into public.expenses(company_id,order_id,category,amount)
select company_b,order_b,'fuel',1 from test_ids;
insert into public.problems(company_id,order_id,problem_type)
select company_b,order_b,'tenant-isolation-fixture' from test_ids;
insert into public.locations(vehicle_id,driver_id,order_id,latitude,longitude,source)
select truck_a,driver_a,order_a,42.0,69.0,'tenant-a-fixture' from test_ids
union all select truck_b,driver_b,order_b,42.1,69.1,'tenant-b-fixture' from test_ids;

grant select,update on test_ids to authenticated;
set local role authenticated;
select set_config('request.jwt.claim.sub',(select user_a::text from test_ids),true);

do $$
declare affected integer;
begin
  if (select count(*) from public.orders) <> 3 then raise exception 'Company A RLS visibility is wrong'; end if;
  if exists(select 1 from public.orders where id=(select order_b from test_ids)) then
    raise exception 'Company A can read Company B order';
  end if;
  update public.orders set notes='cross-tenant edit' where id=(select order_b from test_ids);
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'Company A changed Company B order'; end if;
   if exists(select 1 from public.drivers where id=(select driver_b from test_ids))
      or exists(select 1 from public.drivers where id=(select driver_b2 from test_ids))
      or exists(select 1 from public.vehicles where id=(select truck_b from test_ids))
      or exists(select 1 from public.vehicles where id=(select truck_b2 from test_ids)) then
    raise exception 'Company A can read Company B resources';
  end if;
  if exists(select 1 from public.customers where id=(select customer_b from test_ids)) then
    raise exception 'Company A can read Company B customer';
  end if;
  if exists(select 1 from public.trips where order_id=(select order_b from test_ids))
     or exists(select 1 from public.cost_estimates where order_id=(select order_b from test_ids))
     or exists(select 1 from public.expenses where order_id=(select order_b from test_ids))
     or exists(select 1 from public.problems where order_id=(select order_b from test_ids))
     or exists(select 1 from public.locations where source='tenant-b-fixture')
     or exists(select 1 from public.locations where id='00000000-0000-0000-0000-000000000005') then
    raise exception 'Company A can read Company B operational records';
  end if;
  if not exists(select 1 from public.locations where source='tenant-a-fixture'
      and company_id=(select company_a from test_ids)) then
    raise exception 'Company A cannot read its own GPS history';
  end if;
  if has_table_privilege('anon','public.orders','SELECT')
     or has_table_privilege('authenticated','public.orders','TRUNCATE') then
    raise exception 'Direct anonymous access or RLS-bypassing TRUNCATE privilege remains';
  end if;
  if not (select relrowsecurity from pg_class where oid='public.orders'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.trips'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.cost_estimates'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.customers'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.drivers'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.vehicles'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.expenses'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.problems'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.documents'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.alerts'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.locations'::regclass)
     or not exists(select 1 from pg_constraint where conrelid='public.alerts'::regclass and conname='alerts_priority_check')
     or not exists(select 1 from pg_constraint where conrelid='public.vehicles'::regclass and conname='vehicles_status_check')
     or not exists(select 1 from pg_constraint where conrelid='public.profiles'::regclass and conname='profiles_role_check') then
    raise exception 'RLS or unrelated legacy CHECK constraints were not preserved';
  end if;
  if (select brand from public.vehicles where id=(select truck_a from test_ids)) <> 'Volvo'
     or (select model from public.vehicles where id=(select truck_a from test_ids)) <> 'FH 460'
     or (select capacity_tons from public.vehicles where id=(select truck_a from test_ids)) <> 40
     or (select make_model from public.vehicles where id=(select truck_a from test_ids)) <> 'Volvo FH 460'
     or (select capacity_kg from public.vehicles where id=(select truck_a from test_ids)) <> 40000
  then raise exception 'Vehicle conversion changed source values or converted units incorrectly'; end if;
end;
$$;

-- A rejected assignment must not update the order, history, alerts, or resources.
update public.drivers set status='offline' where id=(select driver_a2 from test_ids);
do $$
begin
  begin
    insert into public.trips(company_id,order_id,driver_id,truck_id,status)
    select company_a,order_a2,driver_a2,truck_a2,'assigned' from test_ids;
    raise exception 'Trip accepted an offline driver';
  exception when check_violation then null; end;
  if exists(select 1 from public.trips where order_id=(select order_a2 from test_ids))
     or (select status from public.orders where id=(select order_a2 from test_ids)) <> 'new'
     or (select status from public.drivers where id=(select driver_a2 from test_ids)) <> 'offline' then
    raise exception 'Rejected offline assignment left partial changes';
  end if;
end;
$$;
update public.drivers set status='available' where id=(select driver_a2 from test_ids);
update public.vehicles set status='maintenance' where id=(select truck_a2 from test_ids);
do $$
begin
  begin
    insert into public.trips(company_id,order_id,driver_id,truck_id,status)
    select company_a,order_a2,driver_a2,truck_a2,'assigned' from test_ids;
    raise exception 'Trip accepted a vehicle in maintenance';
  exception when check_violation then null; end;
  if exists(select 1 from public.trips where order_id=(select order_a2 from test_ids))
     or (select status from public.orders where id=(select order_a2 from test_ids)) <> 'new'
     or (select status from public.vehicles where id=(select truck_a2 from test_ids)) <> 'maintenance' then
    raise exception 'Rejected maintenance assignment left partial changes';
  end if;
end;
$$;
update public.vehicles set status='available' where id=(select truck_a2 from test_ids);

select set_config('request.jwt.claim.sub',(select user_b::text from test_ids),true);
do $$
declare affected integer;
begin
  if exists(select 1 from public.orders where id=(select order_a from test_ids))
     or exists(select 1 from public.drivers where id=(select driver_a from test_ids))
     or exists(select 1 from public.vehicles where id=(select truck_a from test_ids))
     or exists(select 1 from public.customers where id=(select customer_a from test_ids))
     or exists(select 1 from public.trips where order_id=(select order_a from test_ids))
     or exists(select 1 from public.cost_estimates where order_id=(select order_a from test_ids))
     or exists(select 1 from public.expenses where order_id=(select order_a from test_ids))
     or exists(select 1 from public.problems where order_id=(select order_a from test_ids))
     or exists(select 1 from public.locations where source='tenant-a-fixture') then
    raise exception 'Company B can read Company A data';
  end if;
  if not exists(select 1 from public.locations where source='tenant-b-fixture'
      and company_id=(select company_b from test_ids)) then
    raise exception 'Company B cannot read its own GPS history';
  end if;
  update public.orders set notes='cross-tenant edit' where id=(select order_a from test_ids);
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'Company B changed Company A order'; end if;
  update public.locations set source='cross-tenant edit'
    where id=(select id from public.locations where source='tenant-a-fixture');
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'Company B changed Company A GPS history'; end if;
end;
$$;
select set_config('request.jwt.claim.sub',(select user_a::text from test_ids),true);

-- Legacy and UI-facing vehicle values must round-trip without losing source data.
update public.vehicles set make_model='Mercedes Benz Actros 1845', capacity_kg=40125
where id=(select truck_a2 from test_ids);
do $$
begin
  if (select make_model from public.vehicles where id=(select truck_a2 from test_ids)) <> 'Mercedes Benz Actros 1845'
     or (select brand from public.vehicles where id=(select truck_a2 from test_ids)) <> 'Mercedes Benz'
     or (select model from public.vehicles where id=(select truck_a2 from test_ids)) <> 'Actros 1845'
     or (select capacity_kg from public.vehicles where id=(select truck_a2 from test_ids)) <> 40125
     or (select capacity_tons from public.vehicles where id=(select truck_a2 from test_ids)) <> 40.125 then
    raise exception 'Legacy vehicle update did not synchronize exact UI values';
  end if;
  if (select p.brand from private.parse_dispatrix_vehicle_name('Mercedes-Benz Actros 1845') p) <> 'Mercedes-Benz'
     or (select p.model from private.parse_dispatrix_vehicle_name('Mercedes-Benz Actros 1845') p) <> 'Actros 1845' then
    raise exception 'Hyphenated manufacturer parsing shifted the vehicle model';
  end if;
end;
$$;
update public.vehicles set brand='MAN', model='TGX 18.440', capacity_tons=18.75
where id=(select truck_a2 from test_ids);
do $$
begin
  if (select make_model from public.vehicles where id=(select truck_a2 from test_ids)) <> 'MAN TGX 18.440'
     or (select capacity_kg from public.vehicles where id=(select truck_a2 from test_ids)) <> 18750 then
    raise exception 'UI vehicle update did not synchronize legacy fields';
  end if;
end;
$$;

with created as (
  insert into public.trips(company_id,order_id,driver_id,truck_id,status)
  select company_a,order_a,driver_a,truck_a,'assigned' from test_ids returning id
)
update test_ids set trip_a=(select id from created);

do $$
begin
  if (select status from public.orders where id=(select order_a from test_ids)) <> 'assigned'
     or (select status from public.drivers where id=(select driver_a from test_ids)) <> 'on_trip'
     or (select status from public.vehicles where id=(select truck_a from test_ids)) <> 'assigned' then
    raise exception 'Trip creation did not synchronize order and resource statuses';
  end if;
end;
$$;

update public.trips set status='in_transit' where id=(select trip_a from test_ids);
do $$
begin
  if (select status from public.orders where id=(select order_a from test_ids)) <> 'in_transit'
     or (select status from public.drivers where id=(select driver_a from test_ids)) <> 'on_trip'
     or (select status from public.vehicles where id=(select truck_a from test_ids)) <> 'assigned' then
    raise exception 'Transit update did not keep order and resource statuses synchronized';
  end if;
end;
$$;

-- Reassignment releases the previous pair and reserves the new pair.
update public.trips set driver_id=(select driver_a2 from test_ids), truck_id=(select truck_a2 from test_ids)
where id=(select trip_a from test_ids);
do $$
begin
  if (select status from public.drivers where id=(select driver_a from test_ids)) <> 'available'
     or (select status from public.vehicles where id=(select truck_a from test_ids)) <> 'available'
     or (select status from public.drivers where id=(select driver_a2 from test_ids)) <> 'on_trip'
     or (select status from public.vehicles where id=(select truck_a2 from test_ids)) <> 'assigned' then
    raise exception 'Trip reassignment left order resources in inconsistent states';
  end if;
end;
$$;

do $$
begin
  begin
    insert into public.trips(company_id,order_id,driver_id,truck_id,status)
    select company_a,order_a2,driver_a2,truck_a2,'assigned' from test_ids;
    raise exception 'Duplicate active resource assignment unexpectedly succeeded';
  exception when unique_violation then null; end;
end;
$$;

update public.trips set status='delivered' where id=(select trip_a from test_ids);

do $$
begin
  if (select status from public.orders where id=(select order_a from test_ids)) <> 'delivered'
     or (select status from public.drivers where id=(select driver_a from test_ids)) <> 'available'
     or (select status from public.vehicles where id=(select truck_a from test_ids)) <> 'available'
     or (select status from public.drivers where id=(select driver_a2 from test_ids)) <> 'available'
     or (select status from public.vehicles where id=(select truck_a2 from test_ids)) <> 'available'
  then raise exception 'Trip trigger did not atomically update order and resources'; end if;
  if (select count(*) from public.trip_events where trip_id=(select trip_a from test_ids)) < 3
  then raise exception 'Trip event view is not keyed by real trip id'; end if;
  if not exists (select 1 from public.notifications where trip_id=(select trip_a from test_ids))
  then raise exception 'Notification is not keyed by real trip id'; end if;
end;
$$;

do $$
declare
  a uuid := (select company_a from test_ids);
  b uuid := (select company_b from test_ids);
  b_order uuid := (select order_b from test_ids);
  b_order_unused uuid := (select order_b_unused from test_ids);
  a_order uuid := (select order_a2 from test_ids);
  assigned_order uuid := (select order_a from test_ids);
  b_driver uuid := (select driver_b2 from test_ids);
  a_driver uuid := (select driver_a2 from test_ids);
  b_truck uuid := (select truck_b2 from test_ids);
  a_truck uuid := (select truck_a2 from test_ids);
begin
  begin insert into public.trips(company_id,order_id,driver_id,truck_id,status)
    values(a,b_order_unused,a_driver,a_truck,'assigned');
    raise exception 'Cross-company order association unexpectedly succeeded';
  exception when foreign_key_violation then null; end;
  begin insert into public.trips(company_id,order_id,driver_id,truck_id,status)
    values(a,a_order,b_driver,a_truck,'assigned');
    raise exception 'Cross-company driver association unexpectedly succeeded';
  exception when foreign_key_violation then null; end;
  begin insert into public.trips(company_id,order_id,driver_id,truck_id,status)
    values(a,a_order,a_driver,b_truck,'assigned');
    raise exception 'Cross-company vehicle association unexpectedly succeeded';
  exception when foreign_key_violation then null; end;
  begin insert into public.cost_estimates(company_id,order_id) values(a,b_order_unused);
    raise exception 'Cross-company estimate association unexpectedly succeeded';
  exception when foreign_key_violation then null; end;
  -- Older application paths write resource IDs directly on orders, so those
  -- references must be tenant-scoped independently of the trips constraints.
  begin update public.orders set driver_id=b_driver where id=assigned_order;
    raise exception 'Cross-company order-to-driver association unexpectedly succeeded';
  exception when foreign_key_violation then null; end;
  begin update public.orders set vehicle_id=b_truck where id=assigned_order;
    raise exception 'Cross-company order-to-vehicle association unexpectedly succeeded';
  exception when foreign_key_violation then null; end;
  begin update public.orders set customer_id=(select customer_b from test_ids) where id=assigned_order;
    raise exception 'Cross-company order-to-customer association unexpectedly succeeded';
  exception when foreign_key_violation then null; end;
  if (select driver_id from public.orders where id=assigned_order) is distinct from a_driver
     or (select vehicle_id from public.orders where id=assigned_order) is distinct from a_truck
     or (select customer_id from public.orders where id=assigned_order) is distinct from (select customer_a from test_ids) then
    raise exception 'Rejected cross-company order resource update changed existing assignments';
  end if;
  begin insert into public.locations(vehicle_id,driver_id,order_id,latitude,longitude)
    values((select truck_a from test_ids),b_driver,(select order_a from test_ids),42.2,69.2);
    raise exception 'Cross-company GPS driver association unexpectedly succeeded';
  exception when foreign_key_violation then null; end;
  begin insert into public.locations(vehicle_id,driver_id,order_id,latitude,longitude)
    values((select truck_a from test_ids),(select driver_a from test_ids),b_order,42.3,69.3);
    raise exception 'Cross-company GPS order association unexpectedly succeeded';
  exception when foreign_key_violation then null; end;
  begin insert into public.locations(company_id,vehicle_id,driver_id,order_id,latitude,longitude)
    values(a,(select truck_b from test_ids),(select driver_a from test_ids),(select order_a from test_ids),42.4,69.4);
    raise exception 'Cross-company GPS vehicle association unexpectedly succeeded';
  exception when foreign_key_violation then null; end;
  begin update public.locations set company_id=b,vehicle_id=null,driver_id=null,order_id=null
    where source='tenant-a-fixture';
    raise exception 'GPS history company ownership change unexpectedly succeeded';
  exception when insufficient_privilege then null; end;
  if not exists(select 1 from public.locations where source='tenant-a-fixture'
      and company_id=a and vehicle_id=(select truck_a from test_ids)
      and driver_id=(select driver_a from test_ids) and order_id=(select order_a from test_ids)) then
    raise exception 'Rejected GPS changes modified existing history';
  end if;
  begin insert into public.expenses(company_id,order_id,category,amount)
    values(a,b_order,'fuel',1);
    raise exception 'Cross-company expense order association unexpectedly succeeded';
  exception when foreign_key_violation then null; end;
  begin insert into public.expenses(company_id,driver_id,category,amount)
    values(a,b_driver,'fuel',1);
    raise exception 'Cross-company expense driver association unexpectedly succeeded';
  exception when foreign_key_violation then null; end;
  begin insert into public.expenses(company_id,vehicle_id,category,amount)
    values(a,b_truck,'fuel',1);
    raise exception 'Cross-company expense vehicle association unexpectedly succeeded';
  exception when foreign_key_violation then null; end;
  begin insert into public.problems(company_id,order_id,problem_type)
    values(a,b_order,'tenant-isolation-test');
    raise exception 'Cross-company problem order association unexpectedly succeeded';
  exception when foreign_key_violation then null; end;
  begin insert into public.problems(company_id,driver_id,problem_type)
    values(a,b_driver,'tenant-isolation-test');
    raise exception 'Cross-company problem driver association unexpectedly succeeded';
  exception when foreign_key_violation then null; end;
  begin insert into public.problems(company_id,vehicle_id,problem_type)
    values(a,b_truck,'tenant-isolation-test');
    raise exception 'Cross-company problem vehicle association unexpectedly succeeded';
  exception when foreign_key_violation then null; end;
  begin update public.drivers set company_id=b where id=(select driver_a from test_ids);
    raise exception 'Driver company ownership change unexpectedly succeeded';
  exception when insufficient_privilege then null; end;
  begin update public.vehicles set company_id=b where id=(select truck_a from test_ids);
    raise exception 'Vehicle company ownership change unexpectedly succeeded';
  exception when insufficient_privilege then null; end;
  if (select company_id from public.drivers where id=(select driver_a from test_ids)) is distinct from a
     or (select company_id from public.vehicles where id=(select truck_a from test_ids)) is distinct from a then
    raise exception 'Rejected resource ownership change altered company ownership';
  end if;
  begin update public.profiles set company_id=(select company_b from test_ids) where id=(select user_a from test_ids);
    raise exception 'Profile company change unexpectedly succeeded';
  exception when insufficient_privilege then null; end;
  begin update public.profiles set role='admin' where id=(select user_a from test_ids);
    raise exception 'Profile role change unexpectedly succeeded';
  exception when insufficient_privilege then null; end;
  begin update public.notifications set title='forged' where id=(select id from public.notifications limit 1);
    raise exception 'Changing notification content unexpectedly succeeded';
  exception when insufficient_privilege then null; end;
  begin update public.notifications set user_id=(select user_b from test_ids) where id=(select id from public.notifications limit 1);
    raise exception 'Changing notification owner unexpectedly succeeded';
  exception when insufficient_privilege then null; end;
end;
$$;

update public.notifications set read_at=now()
where id=(select id from public.notifications where trip_id=(select trip_a from test_ids) limit 1);
do $$
begin
  if not exists(select 1 from public.notifications where trip_id=(select trip_a from test_ids) and read_at is not null) then
    raise exception 'Allowed notification read_at update did not persist';
  end if;
end;
$$;

insert into public.cost_estimates(company_id,order_id,distance_km) select company_a,order_a3,125 from test_ids;
insert into public.trips(company_id,order_id,driver_id,truck_id,status)
select company_a,order_a3,driver_a2,truck_a2,'assigned' from test_ids;
insert into public.documents(company_id,order_id,trip_id,driver_id,vehicle_id,document_type,file_name)
select company_a,order_a3,(select id from public.trips where order_id=order_a3),driver_a2,truck_a2,'invoice','fixture.pdf' from test_ids;
insert into public.alerts(company_id,order_id,driver_id,vehicle_id,type,title,message)
select company_a,order_a3,driver_a2,truck_a2,'test','Fixture alert','linked to order' from test_ids;
insert into public.locations(vehicle_id,driver_id,order_id,latitude,longitude)
select truck_a2,driver_a2,order_a3,41.3,69.2 from test_ids;
insert into public.expenses(company_id,order_id,driver_id,vehicle_id,category,amount)
select company_a,order_a3,driver_a2,truck_a2,'fuel',10 from test_ids;
insert into public.problems(company_id,order_id,driver_id,vehicle_id,problem_type)
select company_a,order_a3,driver_a2,truck_a2,'fixture' from test_ids;
insert into public.order_status_history(order_id,status,note)
select order_a3,'new','retained by fixture until order deletion' from test_ids;
delete from public.orders where id=(select order_a3 from test_ids);

do $$
begin
  if exists (select 1 from public.trips where order_id=(select order_a3 from test_ids))
     or (select status from public.drivers where id=(select driver_a2 from test_ids)) <> 'available'
     or (select status from public.vehicles where id=(select truck_a2 from test_ids)) <> 'available'
  then raise exception 'Order cascade must remove its trip and release remaining resources'; end if;
  if exists(select 1 from public.cost_estimates where order_id=(select order_a3 from test_ids))
     or exists(select 1 from public.documents where order_id=(select order_a3 from test_ids))
     or exists(select 1 from public.alerts where order_id=(select order_a3 from test_ids))
     or exists(select 1 from public.order_status_history where order_id=(select order_a3 from test_ids))
     or exists(select 1 from public.expenses where order_id=(select order_a3 from test_ids))
     or exists(select 1 from public.problems where order_id=(select order_a3 from test_ids)) then
    raise exception 'Order deletion did not follow the documented cascade behavior';
  end if;
  if (select count(*) from public.locations where order_id is null and driver_id=(select driver_a2 from test_ids)) <> 1 then
    raise exception 'Order deletion should preserve location history and clear only its order reference';
  end if;
end;
$$;

-- Resource deletion preserves linked records; a truck with GPS history is
-- protected by RESTRICT instead of cascading away its location records.
insert into public.documents(company_id,driver_id,vehicle_id,document_type,file_name)
select company_a,driver_a2,truck_a2,'license','resource-doc.pdf' from test_ids;
insert into public.alerts(company_id,driver_id,vehicle_id,type,title,message)
select company_a,driver_a2,truck_a2,'test','Resource alert','preserve metadata' from test_ids;
insert into public.expenses(company_id,driver_id,vehicle_id,category,amount)
select company_a,driver_a2,truck_a2,'fuel',5 from test_ids;
insert into public.problems(company_id,driver_id,vehicle_id,problem_type)
select company_a,driver_a2,truck_a2,'resource fixture' from test_ids;
delete from public.drivers where id=(select driver_a2 from test_ids);
do $$
begin
  if not exists(select 1 from public.trips where id=(select trip_a from test_ids) and driver_id is null)
     or not exists(select 1 from public.documents where file_name='resource-doc.pdf' and driver_id is null and vehicle_id=(select truck_a2 from test_ids))
     or not exists(select 1 from public.alerts where title='Resource alert' and driver_id is null and vehicle_id=(select truck_a2 from test_ids))
     or not exists(select 1 from public.expenses where amount=5 and driver_id is null and vehicle_id=(select truck_a2 from test_ids))
     or not exists(select 1 from public.problems where problem_type='resource fixture' and driver_id is null and vehicle_id=(select truck_a2 from test_ids))
     or not exists(select 1 from public.locations where vehicle_id=(select truck_a2 from test_ids) and driver_id is null) then
    raise exception 'Deleting a driver lost related records or failed to clear nullable references';
  end if;
end;
$$;
do $$
begin
  begin
    delete from public.vehicles where id=(select truck_a2 from test_ids);
    raise exception 'Vehicle with GPS history was unexpectedly deleted';
  exception when foreign_key_violation then null; end;
  if not exists(select 1 from public.vehicles where id=(select truck_a2 from test_ids))
     or not exists(select 1 from public.locations where vehicle_id=(select truck_a2 from test_ids))
     or not exists(select 1 from public.documents where file_name='resource-doc.pdf' and vehicle_id=(select truck_a2 from test_ids)) then
    raise exception 'Blocked vehicle deletion lost related records';
  end if;
end;
$$;

delete from public.customers where id=(select customer_a from test_ids);
do $$
begin
  if not exists(select 1 from public.orders where id=(select order_a from test_ids) and customer_id is null)
     or not exists(select 1 from public.orders where id=(select order_a2 from test_ids) and customer_id is null) then
    raise exception 'Deleting a customer should preserve orders and clear only customer references';
  end if;
end;
$$;

reset role;
rollback;
