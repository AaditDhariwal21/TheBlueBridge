-- 0020_anonymous_queries.sql
-- A public query can be asked anonymously: its text is shown as usual, but who asked it is not,
-- nor who wrote the asker's own follow-ups under it. The author stays stored (queries.user_id,
-- query_replies.user_id): permissions, notifications and moderation still work from it, and the
-- API decides who is shown (features/queries, queries.repository.ts authorShown). Today nobody
-- else is, admins included.
--
--   * is_anonymous: chosen when the query is asked, never changed (like visibility);
--   * only a public query can be anonymous (queries_anonymous_public_check).
--
-- Safe on a live database: a column with a constant default (no table rewrite); every existing
-- query stays non-anonymous. The previous backend neither writes nor reads the column, so it
-- would show the author of an anonymous query: never roll the backend back past this release
-- while anonymous queries exist (see the down script).
-- Reverted by down/0020_anonymous_queries.down.sql.

alter table public.queries
  add column is_anonymous boolean not null default false,
  add constraint queries_anonymous_public_check
    check (not is_anonymous or visibility = 'public');

-- Who asked, and whether that is shown, never changes once the query is asked.
create or replace function public.enforce_query_immutable() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.visibility is distinct from old.visibility then
    raise exception 'a query''s visibility is chosen when it is asked and never changes'
      using errcode = 'check_violation', constraint = 'queries_visibility_immutable';
  end if;
  if new.is_anonymous is distinct from old.is_anonymous then
    raise exception 'whether a query is anonymous is chosen when it is asked and never changes'
      using errcode = 'check_violation', constraint = 'queries_anonymity_immutable';
  end if;
  if new.topic_id is distinct from old.topic_id or new.user_id is distinct from old.user_id then
    raise exception 'a query stays in its topic and with its author'
      using errcode = 'check_violation', constraint = 'queries_audience_immutable';
  end if;
  return new;
end;
$$;

drop trigger queries_immutable on public.queries;
create trigger queries_immutable
  before update of visibility, is_anonymous, topic_id, user_id on public.queries
  for each row execute function public.enforce_query_immutable();
