-- The caller's existing RLS policies apply. The compare and patch run together.
create or replace function public.patch_career_workspace(
  expected_revision timestamptz, changes jsonb, remove_github boolean
) returns timestamptz
language sql security invoker set search_path = ''
as $$
  update public.career_workspaces
     set data = case when remove_github then (data || changes) - 'github'
                     else data || changes end,
         updated_at = greatest(clock_timestamp(), updated_at + interval '1 microsecond')
   where user_id = (select auth.uid())
     and updated_at = expected_revision
     and jsonb_typeof(changes) = 'object'
  returning updated_at;
$$;
revoke all on function public.patch_career_workspace(timestamptz,jsonb,boolean) from public, anon;
grant execute on function public.patch_career_workspace(timestamptz,jsonb,boolean) to authenticated;
