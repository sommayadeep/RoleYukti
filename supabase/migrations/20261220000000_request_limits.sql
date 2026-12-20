-- Each account retains at most three counters. No workspace data is changed.
create table if not exists public.roleyukti_request_limits (
  account uuid references auth.users(id) on delete cascade,
  operation text not null,
  period timestamptz not null,
  hits integer not null,
  primary key (account,operation)
);
alter table public.roleyukti_request_limits enable row level security;
revoke all on public.roleyukti_request_limits from public, authenticated, anon;

create or replace function public.take_roleyukti_request(action text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  cap integer := case action when 'github' then 3 when 'upload' then 5 when 'export' then 15 end;
  total integer;
begin
  if caller is null or cap is null then return false; end if;
  insert into public.roleyukti_request_limits as counters(account,operation,period,hits)
    values(caller,action,date_trunc('minute',now()),1)
    on conflict(account,operation) do update set
      hits=case when counters.period=excluded.period then least(counters.hits+1,cap+1) else 1 end,
      period=excluded.period
    returning hits into total;
  return total<=cap;
end;
$$;
revoke all on function public.take_roleyukti_request(text) from public,anon;
grant execute on function public.take_roleyukti_request(text) to authenticated;
