begin;

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('customer', 'driver', 'admin', 'officer'));

alter table public.transit_bookings
  add column if not exists booked_by text,
  add column if not exists passenger_relationship text
    check (passenger_relationship in ('family', 'friend'));

update public.profiles
set role = 'officer', is_approved = true
where lower(email) = 'dfy09@yahoo.com' and role = 'customer';

commit;
