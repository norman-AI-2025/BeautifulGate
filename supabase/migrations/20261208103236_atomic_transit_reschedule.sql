-- Both departures must move together. Only the app's authorized server route
-- can call this function; each row must still match the version it validated.
begin;

create or replace function public.reschedule_transit_pair(service_date text, trips jsonb)
returns void
language plpgsql
security invoker
set search_path = pg_catalog
as $$
declare
  trip record;
  locked_count integer;
begin
  if jsonb_typeof(trips) is distinct from 'array' or jsonb_array_length(trips) <> 2 then
    raise check_violation using message = 'Exactly two trips are required.';
  end if;
  if trips -> 0 ->> 'id' is not distinct from trips -> 1 ->> 'id' then
    raise check_violation using message = 'Choose two distinct trips.';
  end if;

  -- Match the ordering used by the capacity guard when it is installed.
  perform pg_advisory_xact_lock(721052, 1);
  perform booking.id
  from public.transit_bookings booking
  join jsonb_to_recordset(trips) as item(id text, version timestamptz)
    on item.id = booking.id and item.version = booking.updated_at
  where booking.status in ('pending', 'approved')
  order by booking.id
  for update of booking;
  get diagnostics locked_count = row_count;
  if locked_count <> 2 then
    raise serialization_failure using message = 'The linked trips changed.';
  end if;

  -- The caller orders the writes so a trip vacates its old slot before
  -- the other trip uses it. Any capacity error rolls back both writes.
  for trip in select value ->> 'id' as id, value ->> 'time' as appointment
    from jsonb_array_elements(trips) with ordinality order by ordinality
  loop
    update public.transit_bookings
    set date = service_date, appointment_time = trip.appointment, updated_at = clock_timestamp()
    where id = trip.id;
  end loop;
end;
$$;

revoke execute on function public.reschedule_transit_pair(text, jsonb) from public, anon, authenticated;
grant execute on function public.reschedule_transit_pair(text, jsonb) to service_role;
commit;
