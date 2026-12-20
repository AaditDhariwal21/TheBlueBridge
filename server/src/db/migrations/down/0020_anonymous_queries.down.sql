-- Reverts 0020_anonymous_queries.sql. Run by hand (Supabase SQL Editor) only after the backend
-- that needs it has been rolled back to the previous release.
--
-- WARNING: the previous release does not know about anonymous queries and shows the author of
-- every query. This stops and changes nothing while an anonymous query exists (removed ones
-- included, until the purge has erased them): it would reveal who asked. Remove them for good
-- first, or keep this release.

begin;

do $$
begin
  if exists (select 1 from public.queries where is_anonymous) then
    raise exception 'anonymous queries exist; reverting would reveal who asked them'
      using errcode = 'check_violation', constraint = 'queries_anonymous_public_check';
  end if;
end;
$$;

drop trigger queries_immutable on public.queries;

create or replace function public.enforce_query_immutable() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.visibility is distinct from old.visibility then
    raise exception 'a query''s visibility is chosen when it is asked and never changes'
      using errcode = 'check_violation', constraint = 'queries_visibility_immutable';
  end if;
  if new.topic_id is distinct from old.topic_id or new.user_id is distinct from old.user_id then
    raise exception 'a query stays in its topic and with its author'
      using errcode = 'check_violation', constraint = 'queries_audience_immutable';
  end if;
  return new;
end;
$$;

create trigger queries_immutable
  before update of visibility, topic_id, user_id on public.queries
  for each row execute function public.enforce_query_immutable();

alter table public.queries
  drop constraint queries_anonymous_public_check,
  drop column is_anonymous;

delete from public.schema_migrations where name = '0020_anonymous_queries.sql';

commit;
