-- Apply after schema.sql. The single van shares the same seven spaces per departure.
begin;

create or replace function public.transit_departure_key(booking_date text, appointment text)
returns text
language plpgsql immutable strict
set search_path = pg_catalog
as $$
declare
  day_key text := substring(btrim(booking_date) from '^\d{4}-\d{2}-\d{2}');
  legacy text[];
  clock_parts text[];
  month_number integer;
  hours integer;
  minutes integer;
begin
  if day_key is null then
    legacy := regexp_match(btrim(booking_date), '\m(\d{1,2})\s+([a-z]{3})\s+(\d{4})\M', 'i');
    if legacy is null then return null; end if;
    month_number := array_position(
      array['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'],
      lower(legacy[2])
    );
    if month_number is null then return null; end if;
    day_key := legacy[3] || '-' || lpad(month_number::text, 2, '0') || '-' || lpad(legacy[1], 2, '0');
  end if;

  clock_parts := regexp_match(btrim(appointment), '^(\d{1,2}):(\d{2})\s*(am|pm)?', 'i');
  if clock_parts is null then return null; end if;
  hours := clock_parts[1]::integer;
  minutes := clock_parts[2]::integer;
  if minutes > 59 or hours > 23 then return null; end if;
  if clock_parts[3] is not null then
    if hours < 1 or hours > 12 then return null; end if;
    hours := hours % 12 + case when lower(clock_parts[3]) = 'pm' then 12 else 0 end;
  end if;
  return day_key || ':' || (hours * 60 + minutes)::text;
end;
$$;

create index if not exists transit_bookings_active_departure_idx
  on public.transit_bookings (public.transit_departure_key(date, appointment_time))
  where status <> 'declined';

create or replace function public.enforce_transit_capacity()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
declare
  valid_seats constant text[] := array[
    'Row 1: Front Passenger Seat',
    'Row 2: Passenger Seat 1', 'Row 2: Passenger Seat 2',
    'Row 2: Passenger Seat 3', 'Row 2: Passenger Seat 4',
    'Row 3: Wheelchair Bay 1', 'Row 3: Wheelchair Bay 2'
  ];
  departure text;
  seats text[];
begin
  if new.status = 'declined' then return new; end if;
  if tg_op = 'UPDATE' then
    if old.status <> 'declined' and
       (new.date, new.appointment_time, new.assigned_space) is not distinct from
       (old.date, old.appointment_time, old.assigned_space) then
      return new;
    end if;
  end if;

  departure := public.transit_departure_key(new.date, new.appointment_time);
  seats := array(select btrim(seat) from unnest(string_to_array(new.assigned_space, '+')) as seat);
  if departure is null or cardinality(seats) = 0 or not seats <@ valid_seats or
     cardinality(seats) <> (select count(distinct seat) from unnest(seats) as seat) then
    raise check_violation using message = 'Choose valid, distinct seats and a valid departure time.';
  end if;

  -- Serialize reservations across the single van, including multi-leg inserts.
  perform pg_advisory_xact_lock(721052, 1);
  if exists (
    select 1 from public.transit_bookings as booking
    where booking.id <> new.id and booking.status <> 'declined'
      and public.transit_departure_key(booking.date, booking.appointment_time) = departure
      and seats && array(
        select btrim(seat) from unnest(string_to_array(booking.assigned_space, '+')) as seat
      )
  ) then
    raise unique_violation using message = 'A requested seat is already booked for this departure.';
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_transit_capacity on public.transit_bookings;
create trigger enforce_transit_capacity
before insert or update of date, appointment_time, assigned_space, status
on public.transit_bookings
for each row execute function public.enforce_transit_capacity();

commit;
