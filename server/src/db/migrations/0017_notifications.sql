-- 0017_notifications.sql
-- In-app notifications (features/notifications). Written by the API after the action they
-- report has committed, and never in its transaction: a failed notification is logged and
-- the action stands. Additive: one new table, its indexes, a purge function and its schedule.
-- Reverted by down/0017_notifications.down.sql.
--
-- Aggregation. While a notification is unread, more events of the same type about the same
-- target for the same person fold into it: `count` goes up and `updated_at` moves (INSERT ...
-- ON CONFLICT on notifications_unread_key, so concurrent events cannot create two rows). Once
-- read, it leaves that index, and the next event starts a fresh row.
--
-- Admin queues ('pending_profiles', 'pending_category_requests') are one standing row per
-- admin (notifications_queue_key). A new item marks it unread again; how many items wait is
-- not stored but counted when the row is read, so it can never go stale when another admin
-- decides. A queue with nothing waiting is not shown and not counted.
--
-- Targets. blog_id / comment_id / category_request_id say what a notification is about, by
-- type (notifications_target_check). They cascade when the target is purged for good (30
-- days after a soft delete); a soft-deleted target is shown as "no longer available".

create table public.notifications (
  notification_id     uuid primary key default gen_random_uuid(),
  recipient_id        uuid not null references public.users (user_id) on delete restrict,
  type                text not null,
  -- Who caused the latest event folded in (null: the system). Never the recipient.
  actor_id            uuid references public.users (user_id) on delete restrict,
  blog_id             uuid references public.blogs (blog_id) on delete cascade,
  comment_id          uuid references public.comments (comment_id) on delete cascade,
  category_request_id uuid
    references public.category_change_requests (request_id) on delete cascade,
  -- Events folded into this row while it was unread.
  count               integer not null default 1,
  read_at             timestamptz,
  created_at          timestamptz not null default now(),
  -- The latest event. Changes only when an event is folded in, never when the row is read,
  -- so it also tells the API whether a row changed after it was shown.
  updated_at          timestamptz not null default now(),
  -- A fixed set (text + check, extended by replacing this constraint). Mirrored by
  -- NOTIFICATION_TYPES in src/db/schema.ts.
  constraint notifications_type_check
    check (type in (
      'blog_comment', 'comment_reply', 'query_reply', 'new_query',
      'application_approved', 'application_rejected', 'promoted', 'demoted',
      'category_request_approved', 'category_request_rejected',
      'pending_profiles', 'pending_category_requests'
    )),
  -- Each type has exactly its kind of target.
  constraint notifications_target_check
    check (case
      when type = 'blog_comment' or type = 'new_query' then
        blog_id is not null and comment_id is null and category_request_id is null
      when type = 'comment_reply' or type = 'query_reply' then
        blog_id is not null and comment_id is not null and category_request_id is null
      when type in ('category_request_approved', 'category_request_rejected') then
        blog_id is null and comment_id is null and category_request_id is not null
      else
        blog_id is null and comment_id is null and category_request_id is null
    end),
  constraint notifications_count_check
    check (count >= 1),
  constraint notifications_not_own_action_check
    check (actor_id is distinct from recipient_id),
  constraint notifications_timestamps_check
    check (updated_at >= created_at)
);

-- ------------------------------------------------------------------ indexes
-- 29. The notification panel: one person's notifications, latest activity first,
--     keyset-paginated on (updated_at, notification_id) (GET /api/me/notifications).
create index notifications_recipient_idx
  on public.notifications (recipient_id, updated_at desc, notification_id desc);

-- 30. The bell: how many unread (GET /api/me/notifications/unread-count), and the rows a
--     "mark as read" may touch.
create index notifications_unread_idx
  on public.notifications (recipient_id)
  where read_at is null;

-- 31. Aggregation: at most one unread row per person, type and target (the ON CONFLICT
--     arbiter). NULLS NOT DISTINCT, so targets a type leaves empty still compare equal.
create unique index notifications_unread_key
  on public.notifications (recipient_id, type, blog_id, comment_id, category_request_id)
  nulls not distinct
  where read_at is null and type not in ('pending_profiles', 'pending_category_requests');

-- 32. Admin queues: one standing row per admin and queue, read or not (the ON CONFLICT arbiter).
create unique index notifications_queue_key
  on public.notifications (recipient_id, type)
  where type in ('pending_profiles', 'pending_category_requests');

-- 33. The ON DELETE CASCADE when the purge removes a blog or a comment for good.
create index notifications_blog_idx
  on public.notifications (blog_id)
  where blog_id is not null;
create index notifications_comment_idx
  on public.notifications (comment_id)
  where comment_id is not null;

-- 34. The purge: read notifications whose latest event is older than the cutoff.
create index notifications_purge_idx
  on public.notifications (updated_at)
  where read_at is not null;

-- No index on actor_id or category_request_id: users and requests are never deleted, and
-- neither is looked up from here.

-- 35. The ambassadors of a category, for the "new query" fan-out (one statement per query),
--     and the ON DELETE RESTRICT check when a category is deleted. One person's categories
--     use the primary key (user_id, cat_id).
create index user_categories_cat_idx
  on public.user_categories (cat_id, user_id);

-- ---------------------------------------------------------------- lockdown
alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;

-- ------------------------------------------------------------------- purge
-- Read notifications go 60 days after their latest event, in batches, like
-- purge_soft_deleted (0011): bounded per run, skipping rows another transaction holds, and a
-- no-op (null) while another run is going. Unread notifications are kept.
create function public.purge_read_notifications(
  retention   interval default interval '60 days',
  batch_size  integer  default 1000,
  max_batches integer  default 100
) returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_cutoff   timestamptz := now() - retention;
  v_batches  integer := 0;
  v_affected integer;
  v_total    integer := 0;
begin
  if retention < interval '0' or batch_size < 1 or max_batches < 1 then
    raise exception 'purge_read_notifications: retention must be >= 0, batch sizes >= 1'
      using errcode = 'invalid_parameter_value';
  end if;
  if not pg_try_advisory_xact_lock(hashtext('public.purge_read_notifications')) then
    return null;
  end if;

  loop
    exit when v_batches >= max_batches;
    with doomed as (
      select n.notification_id
      from public.notifications n
      where n.read_at is not null and n.updated_at < v_cutoff
      order by n.updated_at
      limit batch_size
      for update skip locked
    )
    delete from public.notifications n using doomed d
    where n.notification_id = d.notification_id;
    get diagnostics v_affected = row_count;
    v_batches := v_batches + 1;
    v_total := v_total + v_affected;
    exit when v_affected < batch_size;
  end loop;

  raise log 'purge_read_notifications: % read notifications deleted', v_total;
  return v_total;
end;
$$;
revoke all on function public.purge_read_notifications(interval, integer, integer)
  from public, anon, authenticated;

-- Every day at 03:15 IST (21:45 UTC), after purge_soft_deleted. Scheduled only where pg_cron
-- runs (Supabase's `postgres` database), exactly as in 0011.
do $$
begin
  if current_setting('cron.database_name', true) = current_database() then
    create extension if not exists pg_cron;
    perform cron.schedule(
      'purge-read-notifications',
      '45 21 * * *',
      'select public.purge_read_notifications()'
    );
  else
    raise notice 'pg_cron is not available in this database; purge_read_notifications() is not scheduled';
  end if;
end;
$$;
