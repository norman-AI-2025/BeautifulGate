-- Keep the authenticated dashboard event stream in sync with these tables.
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'profiles', 'transit_bookings', 'card_products', 'card_work_logs',
    'vehicles', 'driver_leaves'
  ] loop
    if to_regclass(format('public.%I', table_name)) is not null
      and not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = table_name
      )
    then
      execute format('alter publication supabase_realtime add table public.%I', table_name);
    end if;
  end loop;
end $$;
