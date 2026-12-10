-- 0018_queries.sql
-- Queries: members ask, the ambassadors of the topic answer. Until now a query was a top-level
-- comment on a blog of type 'query' (one such container per category) and its answers were
-- replies. Queries now have their own tables, and every query is public or private:
--
--   query_topics   one per category at a time, started and removed by admins
--   queries        a question in a topic; `visibility` (public | private) is chosen when it is
--                  asked and never changes; `status` (unanswered | answered) is kept by trigger
--   query_replies  answers and follow-ups under a query, threaded like comments
--
-- A private query, its answers and replies are for its author, the approved ambassadors of its
-- topic's category and admins only. The API enforces that (src/policies/permissions.ts); the
-- database keeps who a query is for from ever changing (visibility, topic, author) and keeps
-- the tables out of reach of every Supabase client role (RLS on, no policies, no grants).
--
-- Expand step of an expand/contract change. Nothing here changes or removes what the
-- previous backend reads or writes, apart from the notifications noted below:
--   * legacy query containers and their comments stay where they are, untouched; everything is
--     copied (same ids, timestamps, authors and soft-delete state) as public queries;
--   * public.sync_legacy_queries() copies again whatever the previous backend wrote after this
--     migration. Run it once right after the new backend is live (docs/DATABASE.md);
--   * blogs.type gets a default ('discussion'), so the new backend never writes it.
-- The contract step (docs/DATABASE.md, "Queries: contract step") later removes the legacy rows,
-- blogs.type and this sync function.
--
-- Notifications: query notifications now point at topics, queries and replies (topic_id,
-- query_id, reply_id), so the aggregation key notifications_unread_key is rebuilt. Until the
-- new backend is live, the previous backend's notification writes fail (logged as
-- "notification not delivered"; the action itself succeeds): apply this migration right
-- before deploying the backend.
--
-- Reverted by down/0018_queries.down.sql, which copies public content posted since back.

-- ------------------------------------------------------------------- topics
create table public.query_topics (
  topic_id    uuid primary key default gen_random_uuid(),
  -- Whose ambassadors answer here, and who sees its private queries. Never changes.
  cat_id      uuid not null references public.categories (cat_id) on delete restrict,
  title       text not null,
  description text not null,
  created_by  uuid not null references public.users (user_id) on delete restrict,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  deleted_by  uuid references public.users (user_id) on delete restrict,
  constraint query_topics_title_check
    check (title = btrim(title) and char_length(title) between 1 and 200),
  constraint query_topics_description_check
    check (char_length(description) between 1 and 20000),
  constraint query_topics_timestamps_check
    check (updated_at >= created_at),
  constraint query_topics_deleted_pair_check
    check ((deleted_at is null) = (deleted_by is null))
);

-- -------------------------------------------------------------------- queries
create table public.queries (
  query_id   uuid primary key default gen_random_uuid(),
  topic_id   uuid not null references public.query_topics (topic_id) on delete cascade,
  user_id    uuid not null references public.users (user_id) on delete restrict,
  -- No default: the asker always chooses.
  visibility text not null,
  -- Kept by triggers (keep_query_status, refresh_query_status): 'answered' while a live
  -- reply by someone other than the asker exists.
  status     text not null default 'unanswered',
  body       text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references public.users (user_id) on delete restrict,
  constraint queries_visibility_check
    check (visibility in ('public', 'private')),
  constraint queries_status_check
    check (status in ('unanswered', 'answered')),
  constraint queries_body_check
    check (char_length(body) between 1 and 5000),
  constraint queries_timestamps_check
    check (updated_at >= created_at),
  constraint queries_deleted_pair_check
    check ((deleted_at is null) = (deleted_by is null))
);

-- ------------------------------------------------------------------ replies
-- Answers (by the topic's ambassadors or admins) and the asker's follow-ups. A reply either
-- answers the query (parent_reply_id null) or replies to another reply of the same query.
-- Like comments (0011), a removed reply that still has replies is kept as a placeholder and,
-- 30 days on, scrubbed (author and text erased).
create table public.query_replies (
  reply_id        uuid primary key default gen_random_uuid(),
  query_id        uuid not null references public.queries (query_id) on delete cascade,
  parent_reply_id uuid,
  user_id         uuid references public.users (user_id) on delete restrict,
  body            text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  deleted_by      uuid references public.users (user_id) on delete restrict,
  -- The target of the same-query foreign key below.
  constraint query_replies_reply_id_query_id_key unique (reply_id, query_id),
  -- A reply's parent belongs to the same query (MATCH SIMPLE: skipped for direct answers).
  constraint query_replies_parent_same_query_fkey
    foreign key (parent_reply_id, query_id)
    references public.query_replies (reply_id, query_id)
    on delete cascade,
  constraint query_replies_not_own_parent_check
    check (parent_reply_id <> reply_id),
  constraint query_replies_body_check
    check (char_length(body) between 1 and 5000),
  constraint query_replies_scrubbed_check
    check ((user_id is null) = (body is null)),
  constraint query_replies_scrubbed_deleted_check
    check (user_id is not null or deleted_at is not null),
  constraint query_replies_timestamps_check
    check (updated_at >= created_at),
  constraint query_replies_deleted_pair_check
    check ((deleted_at is null) = (deleted_by is null))
);

create trigger query_topics_set_updated_at
  before update on public.query_topics
  for each row execute function public.set_updated_at();
-- Not on status changes: the status is bookkeeping (below), so copied queries keep the
-- updated_at of the comment they came from.
create trigger queries_set_updated_at
  before update of body, deleted_at, deleted_by on public.queries
  for each row execute function public.set_updated_at();
create trigger query_replies_set_updated_at
  before update on public.query_replies
  for each row execute function public.set_updated_at();

-- --------------------------------------------------------- who a query is for
-- Who may see a private query follows from its visibility, its author and its topic's
-- category, so none of them may change once written. The API has no way to change them; these
-- triggers stop any other statement too.
create function public.enforce_query_immutable() returns trigger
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

create function public.enforce_query_topic_immutable() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.cat_id is distinct from old.cat_id then
    raise exception 'a topic''s category never changes'
      using errcode = 'check_violation', constraint = 'query_topics_category_immutable';
  end if;
  return new;
end;
$$;

create trigger query_topics_immutable
  before update of cat_id on public.query_topics
  for each row execute function public.enforce_query_topic_immutable();

create function public.enforce_query_reply_immutable() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.query_id is distinct from old.query_id
     or new.parent_reply_id is distinct from old.parent_reply_id then
    raise exception 'a reply stays where it was posted'
      using errcode = 'check_violation', constraint = 'query_replies_thread_immutable';
  end if;
  return new;
end;
$$;

create trigger query_replies_immutable
  before update of query_id, parent_reply_id on public.query_replies
  for each row execute function public.enforce_query_reply_immutable();

-- ------------------------------------------------------------------ status
-- Stored rather than derived, so lists can filter and index on it (the private inbox opens on
-- "unanswered"), and kept by the database so no code path can leave it stale: every insert,
-- soft delete, scrub or purge of a reply recomputes it, and a query cannot be written with any
-- other status. Answered = a live reply by someone other than the asker exists (only the
-- topic's ambassadors and admins may reply to someone else's query).

-- query_replies_thread_idx: one index range per query.
create function public.query_has_answer(target_query_id uuid, author_id uuid) returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.query_replies r
    where r.query_id = target_query_id
      and r.deleted_at is null
      and r.user_id <> author_id
  );
$$;

-- A new query has no replies yet; any write of `status` is replaced by the true value.
create function public.keep_query_status() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.status := 'unanswered';
  elsif public.query_has_answer(new.query_id, new.user_id) then
    new.status := 'answered';
  else
    new.status := 'unanswered';
  end if;
  return new;
end;
$$;

create trigger queries_keep_status
  before insert or update of status on public.queries
  for each row execute function public.keep_query_status();

-- After a reply changes. Locks the query row first (FOR NO KEY UPDATE, as in 0002), so
-- concurrent changes to its replies take turns, and each recomputes after seeing the other's
-- committed change: two answers removed at once cannot both leave it 'answered'.
create function public.refresh_query_status() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  target_query_id uuid;
  author_id       uuid;
  current_status  text;
  true_status     text;
begin
  if tg_op = 'DELETE' then
    target_query_id := old.query_id;
  else
    target_query_id := new.query_id;
  end if;

  select q.user_id, q.status into author_id, current_status
  from public.queries q
  where q.query_id = target_query_id
  for no key update;

  if not found then
    return null; -- the query itself is being deleted, and its replies with it
  end if;

  if public.query_has_answer(target_query_id, author_id) then
    true_status := 'answered';
  else
    true_status := 'unanswered';
  end if;
  if true_status <> current_status then
    update public.queries set status = true_status where query_id = target_query_id;
  end if;
  return null;
end;
$$;

create trigger query_replies_refresh_status
  after insert or delete on public.query_replies
  for each row execute function public.refresh_query_status();

create trigger query_replies_refresh_status_on_change
  after update of deleted_at, user_id on public.query_replies
  for each row
  when (old.deleted_at is distinct from new.deleted_at or old.user_id is distinct from new.user_id)
  execute function public.refresh_query_status();

-- ------------------------------------------------------------------ indexes
-- Continues the index list of 0003-0017 (docs/DATABASE.md).

-- 36. At most one live topic per category (the rule admins start topics under).
create unique index query_topics_live_category_key
  on public.query_topics (cat_id)
  where deleted_at is null;

-- 37. Public tab, every topic: live public queries, newest first (queries.repository.ts,
--     selectQueries), keyset-paginated. A status filter is checked on the rows it walks.
create index queries_public_idx
  on public.queries (created_at desc, query_id desc)
  where visibility = 'public' and deleted_at is null;

-- 38. One topic's queries by visibility and status, newest first: the Public tab on a topic,
--     the private inbox topic by topic. Not partial, so it also serves the ON DELETE CASCADE
--     when a topic is purged (removed queries are few and filtered out).
create index queries_topic_idx
  on public.queries (topic_id, visibility, status, created_at desc, query_id desc);

-- 39. Private tab for admins (every private query), and the ambassador inbox walked newest
--     first, keyset-paginated.
create index queries_private_idx
  on public.queries (created_at desc, query_id desc)
  where visibility = 'private' and deleted_at is null;

-- 40. One person's live queries, newest first: the Private tab's own queries and the
--     "Queries" activity on a profile.
create index queries_author_idx
  on public.queries (user_id, created_at desc, query_id desc)
  where deleted_at is null;

-- 41. A query with its replies in posting order (selectReplies), whether it has an answer
--     (query_has_answer), reply counts per query, and the ON DELETE CASCADE from a query.
create index query_replies_thread_idx
  on public.query_replies (query_id, created_at, reply_id);

-- 42. The replies to one reply: the ON DELETE CASCADE from a parent reply and the purge's
--     "has replies left" check.
create index query_replies_parent_idx
  on public.query_replies (parent_reply_id)
  where parent_reply_id is not null;

-- 43. One person's live replies, newest first: the "Queries" activity on a profile.
create index query_replies_author_idx
  on public.query_replies (user_id, created_at desc, reply_id desc)
  where deleted_at is null;

-- 44. The purge: queries and replies removed before the cutoff, oldest first. Topics are a
--     handful of rows (one live per category) and are scanned.
create index queries_purge_idx
  on public.queries (deleted_at)
  where deleted_at is not null;
create index query_replies_purge_idx
  on public.query_replies (deleted_at)
  where deleted_at is not null;

-- ---------------------------------------------------------------- lockdown
-- Same backstop as 0004: the API connects as the owner; Supabase's client roles get nothing.
-- None of these tables is in a publication, so Realtime never sees them.
alter table public.query_topics  enable row level security;
alter table public.queries       enable row level security;
alter table public.query_replies enable row level security;
revoke all on public.query_topics, public.queries, public.query_replies from anon, authenticated;

-- ------------------------------------------------------------- legacy copy
-- The new backend never writes blogs.type; every blog it creates is a discussion.
alter table public.blogs alter column type set default 'discussion';

-- Copies legacy query containers (as topics), their top-level comments (as public queries) and
-- every other comment under them (as replies, under the query their thread starts from), with
-- the same ids, authors, text, timestamps and soft-delete state (a topic's title without the
-- generated "Official Query Blog - " prefix), then carries over soft deletes and
-- scrubs made on the legacy side since. Idempotent: run it as often as needed; rows already
-- copied are skipped and nothing is ever undeleted. Never creates a private query.
--
-- A query whose text the purge already erased (a scrubbed placeholder kept only for its
-- replies) is not copied, nor anything under it: in Queries a removed query takes its
-- conversation with it, and these were removed more than 30 days ago.
create function public.sync_legacy_queries() returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_topics          integer;
  v_queries         integer;
  v_replies         integer;
  v_topics_removed  integer;
  v_queries_removed integer;
  v_replies_removed integer;
  v_scrubbed        integer;
  v_skipped_topics  integer;
begin
  perform pg_advisory_xact_lock(hashtext('public.sync_legacy_queries'));

  insert into public.query_topics (
    topic_id, cat_id, title, description, created_by,
    created_at, updated_at, deleted_at, deleted_by
  )
  -- Titles the previous release generated ("Official Query Blog - Finance") lose that prefix.
  select b.blog_id, bc.cat_id,
         coalesce(nullif(regexp_replace(b.title, '^Official Query Blog - ', ''), ''), b.title),
         b.body, b.user_id, b.created_at, b.updated_at, b.deleted_at, b.deleted_by
  from public.blogs b
  join public.blogs_categories bc on bc.blog_id = b.blog_id
  where b.type = 'query'
  -- No conflict target: also skips a legacy live blog whose category already has a live topic
  -- (only possible if both were started around the cutover). Reported as skipped_topics.
  on conflict do nothing;
  get diagnostics v_topics = row_count;

  update public.query_topics t
  set deleted_at = b.deleted_at, deleted_by = b.deleted_by
  from public.blogs b
  where b.blog_id = t.topic_id
    and b.deleted_at is not null
    and t.deleted_at is null;
  get diagnostics v_topics_removed = row_count;

  insert into public.queries (
    query_id, topic_id, user_id, visibility, body,
    created_at, updated_at, deleted_at, deleted_by
  )
  select c.comment_id, c.blog_id, c.user_id, 'public', c.body,
         c.created_at, c.updated_at, c.deleted_at, c.deleted_by
  from public.comments c
  join public.blogs b on b.blog_id = c.blog_id
  join public.query_topics t on t.topic_id = b.blog_id
  where b.type = 'query'
    and c.parent_comment_id is null
    and c.user_id is not null
  on conflict (query_id) do nothing;
  get diagnostics v_queries = row_count;

  update public.queries q
  set deleted_at = c.deleted_at, deleted_by = c.deleted_by
  from public.comments c
  where c.comment_id = q.query_id
    and c.deleted_at is not null
    and q.deleted_at is null;
  get diagnostics v_queries_removed = row_count;

  -- Foreign keys are checked at the end of the statement, so parents and children can be
  -- inserted together in any order.
  with recursive thread as (
    select c.comment_id, c.comment_id as root_id
    from public.comments c
    join public.queries q on q.query_id = c.comment_id
    where c.parent_comment_id is null
    union all
    select c.comment_id, thread.root_id
    from public.comments c
    join thread on c.parent_comment_id = thread.comment_id
  )
  insert into public.query_replies (
    reply_id, query_id, parent_reply_id, user_id, body,
    created_at, updated_at, deleted_at, deleted_by
  )
  select c.comment_id, thread.root_id, nullif(c.parent_comment_id, thread.root_id),
         c.user_id, c.body, c.created_at, c.updated_at, c.deleted_at, c.deleted_by
  from thread
  join public.comments c on c.comment_id = thread.comment_id
  where thread.comment_id <> thread.root_id
  on conflict (reply_id) do nothing;
  get diagnostics v_replies = row_count;

  update public.query_replies r
  set deleted_at = c.deleted_at, deleted_by = c.deleted_by
  from public.comments c
  where c.comment_id = r.reply_id
    and c.deleted_at is not null
    and r.deleted_at is null;
  get diagnostics v_replies_removed = row_count;

  update public.query_replies r
  set user_id = null, body = null
  from public.comments c
  where c.comment_id = r.reply_id
    and c.user_id is null
    and r.user_id is not null;
  get diagnostics v_scrubbed = row_count;

  select count(*) into v_skipped_topics
  from public.blogs b
  where b.type = 'query'
    and not exists (select 1 from public.query_topics t where t.topic_id = b.blog_id);

  return jsonb_build_object(
    'topics_copied', v_topics,
    'queries_copied', v_queries,
    'replies_copied', v_replies,
    'topics_removed', v_topics_removed,
    'queries_removed', v_queries_removed,
    'replies_removed', v_replies_removed,
    'replies_scrubbed', v_scrubbed,
    'skipped_topics', v_skipped_topics
  );
end;
$$;

do $$
declare
  result jsonb := public.sync_legacy_queries();
begin
  raise notice 'sync_legacy_queries: %', result;
end;
$$;

-- ----------------------------------------------------------- notifications
-- Query notifications now name a topic ("new queries in Finance"), a query ("replies to your
-- query") or a reply ("replies to your answer"), one target column per type. 'new_private_query'
-- tells a topic's ambassadors about private queries, worded apart from public ones. A
-- notification never carries any text of a query or reply.
alter table public.notifications
  add column topic_id uuid references public.query_topics (topic_id) on delete cascade,
  add column query_id uuid references public.queries (query_id) on delete cascade,
  add column reply_id uuid references public.query_replies (reply_id) on delete cascade,
  drop constraint notifications_type_check,
  drop constraint notifications_target_check;

drop index public.notifications_unread_key;

-- Legacy query notifications point at what was copied above, under the same ids.
update public.notifications n
set topic_id = n.blog_id, blog_id = null
from public.query_topics t
where n.type = 'new_query' and t.topic_id = n.blog_id;

update public.notifications n
set query_id = n.comment_id, blog_id = null, comment_id = null
from public.queries q
where n.type = 'query_reply' and q.query_id = n.comment_id;

update public.notifications n
set type = 'answer_reply', reply_id = n.comment_id, blog_id = null, comment_id = null
from public.query_replies r
where n.type = 'comment_reply' and r.reply_id = n.comment_id;

-- What is left on a legacy query container points at a query the purge already erased (not
-- copied, see above): it could only say "no longer available".
do $$
declare
  removed integer;
begin
  delete from public.notifications n
  using public.blogs b
  where n.blog_id = b.blog_id and b.type = 'query';
  get diagnostics removed = row_count;
  raise notice 'notifications about erased queries removed: %', removed;
end;
$$;

alter table public.notifications
  add constraint notifications_type_check
    check (type in (
      'blog_comment', 'comment_reply',
      'new_query', 'new_private_query', 'query_reply', 'answer_reply',
      'application_approved', 'application_rejected', 'promoted', 'demoted',
      'category_request_approved', 'category_request_rejected',
      'pending_profiles', 'pending_category_requests'
    )),
  add constraint notifications_target_check
    check (case
      when type = 'blog_comment' then
        blog_id is not null and comment_id is null and category_request_id is null
        and topic_id is null and query_id is null and reply_id is null
      when type = 'comment_reply' then
        blog_id is not null and comment_id is not null and category_request_id is null
        and topic_id is null and query_id is null and reply_id is null
      when type in ('new_query', 'new_private_query') then
        blog_id is null and comment_id is null and category_request_id is null
        and topic_id is not null and query_id is null and reply_id is null
      when type = 'query_reply' then
        blog_id is null and comment_id is null and category_request_id is null
        and topic_id is null and query_id is not null and reply_id is null
      when type = 'answer_reply' then
        blog_id is null and comment_id is null and category_request_id is null
        and topic_id is null and query_id is null and reply_id is not null
      when type in ('category_request_approved', 'category_request_rejected') then
        blog_id is null and comment_id is null and category_request_id is not null
        and topic_id is null and query_id is null and reply_id is null
      else
        blog_id is null and comment_id is null and category_request_id is null
        and topic_id is null and query_id is null and reply_id is null
    end);

-- 31. (replaced) Aggregation: at most one unread row per person, type and target (the ON
--     CONFLICT arbiter), now with the query targets.
create unique index notifications_unread_key
  on public.notifications (
    recipient_id, type, blog_id, comment_id, category_request_id, topic_id, query_id, reply_id
  )
  nulls not distinct
  where read_at is null and type not in ('pending_profiles', 'pending_category_requests');

-- 45. The ON DELETE CASCADE when the purge removes a topic, query or reply for good.
create index notifications_topic_idx
  on public.notifications (topic_id)
  where topic_id is not null;
create index notifications_query_idx
  on public.notifications (query_id)
  where query_id is not null;
create index notifications_reply_idx
  on public.notifications (reply_id)
  where reply_id is not null;

-- --------------------------------------------------------- admin action log
-- Admins now start and remove topics. The log is append-only, so entries written before this
-- migration keep their original action names ('query_blog_created', 'query_blog_deleted',
-- target 'blog', with the topic's id); the API shows them under the new names.
alter table public.admin_action_logs
  drop constraint admin_action_logs_action_check,
  add constraint admin_action_logs_action_check
    check (action in (
      'member_approved', 'ambassador_approved', 'member_rejected', 'ambassador_rejected',
      'member_promoted', 'ambassador_demoted',
      'category_request_approved', 'category_request_rejected',
      'query_blog_created', 'query_blog_deleted',
      'query_topic_created', 'query_topic_deleted'
    )),
  drop constraint admin_action_logs_target_type_check,
  add constraint admin_action_logs_target_type_check
    check (
      (action in (
        'member_approved', 'ambassador_approved', 'member_rejected', 'ambassador_rejected',
        'member_promoted', 'ambassador_demoted',
        'category_request_approved', 'category_request_rejected'
      ) and target_type = 'user')
      or (action in ('query_blog_created', 'query_blog_deleted') and target_type = 'blog')
      or (action in ('query_topic_created', 'query_topic_deleted') and target_type = 'query_topic')
    );

-- ------------------------------------------------------------------- purge
-- purge_soft_deleted (0011) now also removes topics, queries and replies 30 days after their
-- soft delete: a topic goes with its queries, a query with its replies (ON DELETE CASCADE),
-- and a removed reply that still has replies is scrubbed, then removed once they are gone.
alter table public.purge_runs
  add column query_topics_deleted   integer not null default 0,
  add column queries_deleted        integer not null default 0,
  add column query_replies_deleted  integer not null default 0,
  add column query_replies_scrubbed integer not null default 0,
  drop constraint purge_runs_counts_check,
  add constraint purge_runs_counts_check
    check (least(
      blogs_deleted, blog_comments_deleted, comments_deleted, comments_scrubbed,
      query_topics_deleted, queries_deleted, query_replies_deleted, query_replies_scrubbed
    ) >= 0);

create or replace function public.purge_soft_deleted(
  retention   interval default interval '30 days',
  batch_size  integer  default 500,
  max_batches integer  default 200
) returns public.purge_runs
language plpgsql
set search_path = ''
as $$
declare
  v_started  timestamptz := clock_timestamp();
  v_cutoff   timestamptz := now() - retention;
  v_batches  integer := 0;
  v_affected integer;
  v_cascaded integer;
  v_blogs    integer := 0;
  v_cascade  integer := 0;
  v_comments integer := 0;
  v_scrubbed integer := 0;
  v_topics   integer := 0;
  v_queries  integer := 0;
  v_replies  integer := 0;
  v_replies_scrubbed integer := 0;
  v_run      public.purge_runs;
begin
  if retention < interval '0' or batch_size < 1 or max_batches < 1 then
    raise exception 'purge_soft_deleted: retention must be >= 0, batch sizes >= 1'
      using errcode = 'invalid_parameter_value';
  end if;
  if not pg_try_advisory_xact_lock(hashtext('public.purge_soft_deleted')) then
    return null;
  end if;

  -- 1. Blogs, with their comments and category links.
  loop
    exit when v_batches >= max_batches;
    with doomed as (
      select b.blog_id
      from public.blogs b
      where b.deleted_at < v_cutoff
      order by b.deleted_at
      limit batch_size
      for update skip locked
    ),
    removed_comments as (
      select count(*)::integer as n from public.comments c where c.blog_id in (select blog_id from doomed)
    ),
    removed as (
      delete from public.blogs b using doomed d where b.blog_id = d.blog_id returning b.blog_id
    )
    select (select count(*)::integer from removed), (select n from removed_comments)
    into v_affected, v_cascaded;
    v_batches := v_batches + 1;
    v_blogs := v_blogs + v_affected;
    v_cascade := v_cascade + v_cascaded;
    exit when v_affected < batch_size;
  end loop;

  -- 2. Comments with no replies left, leaves first. Repeats until nothing more goes, because
  --    each pass can turn removed parents into leaves.
  loop
    exit when v_batches >= max_batches;
    with doomed as (
      select c.comment_id
      from public.comments c
      where c.deleted_at < v_cutoff
        and not exists (select 1 from public.comments r where r.parent_comment_id = c.comment_id)
      order by c.deleted_at
      limit batch_size
      for update skip locked
    )
    delete from public.comments c using doomed d where c.comment_id = d.comment_id;
    get diagnostics v_affected = row_count;
    v_batches := v_batches + 1;
    v_comments := v_comments + v_affected;
    exit when v_affected = 0;
  end loop;

  -- 3. Comments that still hold replies: keep the placeholder, erase text and author.
  loop
    exit when v_batches >= max_batches;
    with doomed as (
      select c.comment_id
      from public.comments c
      where c.deleted_at < v_cutoff and c.user_id is not null
      order by c.deleted_at
      limit batch_size
      for update skip locked
    )
    update public.comments c
    set user_id = null, body = null
    from doomed d
    where c.comment_id = d.comment_id;
    get diagnostics v_affected = row_count;
    v_batches := v_batches + 1;
    v_scrubbed := v_scrubbed + v_affected;
    exit when v_affected < batch_size;
  end loop;

  -- 4. Topics, with their queries and replies.
  loop
    exit when v_batches >= max_batches;
    with doomed as (
      select t.topic_id
      from public.query_topics t
      where t.deleted_at < v_cutoff
      order by t.deleted_at
      limit batch_size
      for update skip locked
    )
    delete from public.query_topics t using doomed d where t.topic_id = d.topic_id;
    get diagnostics v_affected = row_count;
    v_batches := v_batches + 1;
    v_topics := v_topics + v_affected;
    exit when v_affected < batch_size;
  end loop;

  -- 5. Queries, with their replies.
  loop
    exit when v_batches >= max_batches;
    with doomed as (
      select q.query_id
      from public.queries q
      where q.deleted_at < v_cutoff
      order by q.deleted_at
      limit batch_size
      for update skip locked
    )
    delete from public.queries q using doomed d where q.query_id = d.query_id;
    get diagnostics v_affected = row_count;
    v_batches := v_batches + 1;
    v_queries := v_queries + v_affected;
    exit when v_affected < batch_size;
  end loop;

  -- 6. Replies with no replies left, leaves first, as in step 2.
  loop
    exit when v_batches >= max_batches;
    with doomed as (
      select r.reply_id
      from public.query_replies r
      where r.deleted_at < v_cutoff
        and not exists (
          select 1 from public.query_replies c where c.parent_reply_id = r.reply_id
        )
      order by r.deleted_at
      limit batch_size
      for update skip locked
    )
    delete from public.query_replies r using doomed d where r.reply_id = d.reply_id;
    get diagnostics v_affected = row_count;
    v_batches := v_batches + 1;
    v_replies := v_replies + v_affected;
    exit when v_affected = 0;
  end loop;

  -- 7. Replies that still hold replies: keep the placeholder, erase text and author.
  loop
    exit when v_batches >= max_batches;
    with doomed as (
      select r.reply_id
      from public.query_replies r
      where r.deleted_at < v_cutoff and r.user_id is not null
      order by r.deleted_at
      limit batch_size
      for update skip locked
    )
    update public.query_replies r
    set user_id = null, body = null
    from doomed d
    where r.reply_id = d.reply_id;
    get diagnostics v_affected = row_count;
    v_batches := v_batches + 1;
    v_replies_scrubbed := v_replies_scrubbed + v_affected;
    exit when v_affected < batch_size;
  end loop;

  insert into public.purge_runs (
    started_at, finished_at, cutoff, blogs_deleted, blog_comments_deleted,
    comments_deleted, comments_scrubbed, query_topics_deleted, queries_deleted,
    query_replies_deleted, query_replies_scrubbed, complete
  )
  values (
    v_started, clock_timestamp(), v_cutoff, v_blogs, v_cascade,
    v_comments, v_scrubbed, v_topics, v_queries,
    v_replies, v_replies_scrubbed, v_batches < max_batches
  )
  returning * into v_run;

  raise log 'purge_soft_deleted: % blogs (% of their comments), % comments deleted, % scrubbed; % topics, % queries, % replies deleted, % scrubbed',
    v_blogs, v_cascade, v_comments, v_scrubbed, v_topics, v_queries, v_replies, v_replies_scrubbed;
  return v_run;
end;
$$;

-- New functions are executable by PUBLIC by default.
revoke all on function public.enforce_query_immutable() from public, anon, authenticated;
revoke all on function public.enforce_query_topic_immutable() from public, anon, authenticated;
revoke all on function public.enforce_query_reply_immutable() from public, anon, authenticated;
revoke all on function public.query_has_answer(uuid, uuid) from public, anon, authenticated;
revoke all on function public.keep_query_status() from public, anon, authenticated;
revoke all on function public.refresh_query_status() from public, anon, authenticated;
revoke all on function public.sync_legacy_queries() from public, anon, authenticated;
revoke all on function public.purge_soft_deleted(interval, integer, integer)
  from public, anon, authenticated;
