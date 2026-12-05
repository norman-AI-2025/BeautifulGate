begin;

create table if not exists public.profile_recovery (
  profile_id text primary key references public.profiles(id) on delete cascade,
  last_login_at timestamptz,
  requested_at timestamptz,
  completed_at timestamptz,
  whatsapp_sent_at timestamptz
);

alter table public.profile_recovery enable row level security;
revoke all on public.profile_recovery from public, anon, authenticated;
grant select, insert, update on public.profile_recovery to service_role;

create or replace function public.request_profile_recovery(account_email text)
returns void language sql set search_path = '' as $$
  insert into public.profile_recovery (profile_id, requested_at)
  select id, now() from public.profiles
  where lower(email) = account_email
  on conflict (profile_id) do update
    set requested_at = now(), completed_at = null, whatsapp_sent_at = null
    where profile_recovery.requested_at is null
      or (profile_recovery.completed_at is not null
          and profile_recovery.completed_at < now() - interval '5 minutes');
$$;

revoke all on function public.request_profile_recovery(text) from public, anon, authenticated;
grant execute on function public.request_profile_recovery(text) to service_role;

create or replace function public.complete_profile_recovery(
  target_id text, request_time timestamptz, new_hash text
) returns boolean language plpgsql set search_path = '' as $$
begin
  update public.profile_recovery
    set completed_at = now(), whatsapp_sent_at = null
    where profile_id = target_id and requested_at = request_time and completed_at is null;
  if not found then return false; end if;
  update public.profiles
    set password_hash = new_hash, updated_at = now()
    where id = target_id;
  return true;
end;
$$;

revoke all on function public.complete_profile_recovery(text, timestamptz, text) from public, anon, authenticated;
grant execute on function public.complete_profile_recovery(text, timestamptz, text) to service_role;

commit;
