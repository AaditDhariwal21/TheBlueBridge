-- Reverts 0018_queries.sql. Run by hand (Supabase SQL Editor) only after the backend that needs
-- it has been rolled back to the previous release.
--
-- Public content posted through Queries since 0018 is copied back into the legacy tables first
-- (topics as blogs of type 'query', public queries as top-level comments, their replies as replies), and
-- soft deletes made since are carried over, so the previous backend shows everything public.
--
-- WARNING: private queries have no legacy form (every legacy query is public), so they are
-- NOT copied back: they, their replies and the notifications about them are deleted with the
-- new tables. Back them up first if they must survive a rollback, e.g.
--   pg_dump --data-only --table=public.query_topics --table=public.queries \
--           --table=public.query_replies "$DATABASE_URL" > queries-backup.sql
-- Admin log entries for topics stay (the log is append-only); the old checks come back
-- NOT VALID, enforced for new rows only.

begin;

-- ------------------------------------------------------- copy public content back
update public.blogs b
set deleted_at = t.deleted_at, deleted_by = t.deleted_by
from public.query_topics t
where t.topic_id = b.blog_id and t.deleted_at is not null and b.deleted_at is null;

insert into public.blogs (
  blog_id, user_id, type, title, body, created_at, updated_at, deleted_at, deleted_by
)
select t.topic_id, t.created_by, 'query', t.title, t.description,
       t.created_at, t.updated_at, t.deleted_at, t.deleted_by
from public.query_topics t
where not exists (select 1 from public.blogs b where b.blog_id = t.topic_id);

insert into public.blogs_categories (blog_id, cat_id)
select t.topic_id, t.cat_id
from public.query_topics t
where not exists (select 1 from public.blogs_categories bc where bc.blog_id = t.topic_id);

update public.comments c
set deleted_at = q.deleted_at, deleted_by = q.deleted_by
from public.queries q
where q.query_id = c.comment_id and q.deleted_at is not null and c.deleted_at is null;

insert into public.comments (
  comment_id, blog_id, user_id, parent_comment_id, body,
  created_at, updated_at, deleted_at, deleted_by
)
select q.query_id, q.topic_id, q.user_id, null, q.body,
       q.created_at, q.updated_at, q.deleted_at, q.deleted_by
from public.queries q
where q.visibility = 'public'
  and not exists (select 1 from public.comments c where c.comment_id = q.query_id);

update public.comments c
set deleted_at = r.deleted_at, deleted_by = r.deleted_by
from public.query_replies r
where r.reply_id = c.comment_id and r.deleted_at is not null and c.deleted_at is null;

update public.comments c
set user_id = null, body = null
from public.query_replies r
where r.reply_id = c.comment_id and r.user_id is null and c.user_id is not null;

insert into public.comments (
  comment_id, blog_id, user_id, parent_comment_id, body,
  created_at, updated_at, deleted_at, deleted_by
)
select r.reply_id, q.topic_id, r.user_id, coalesce(r.parent_reply_id, r.query_id), r.body,
       r.created_at, r.updated_at, r.deleted_at, r.deleted_by
from public.query_replies r
join public.queries q on q.query_id = r.query_id
where q.visibility = 'public'
  and not exists (select 1 from public.comments c where c.comment_id = r.reply_id);

-- ------------------------------------------------------------- notifications
alter table public.notifications
  drop constraint notifications_type_check,
  drop constraint notifications_target_check;
drop index public.notifications_unread_key;

-- Nothing about a private query has a legacy form.
delete from public.notifications where type = 'new_private_query';
delete from public.notifications n
using public.queries q
where n.query_id = q.query_id and q.visibility = 'private';
delete from public.notifications n
using public.query_replies r
join public.queries q on q.query_id = r.query_id
where n.reply_id = r.reply_id and q.visibility = 'private';

update public.notifications
set blog_id = topic_id, topic_id = null
where type = 'new_query';

update public.notifications n
set blog_id = q.topic_id, comment_id = q.query_id, query_id = null
from public.queries q
where n.type = 'query_reply' and q.query_id = n.query_id;

update public.notifications n
set type = 'comment_reply', blog_id = q.topic_id, comment_id = r.reply_id, reply_id = null
from public.query_replies r
join public.queries q on q.query_id = r.query_id
where n.type = 'answer_reply' and r.reply_id = n.reply_id;

alter table public.notifications
  drop column topic_id,
  drop column query_id,
  drop column reply_id,
  add constraint notifications_type_check
    check (type in (
      'blog_comment', 'comment_reply', 'query_reply', 'new_query',
      'application_approved', 'application_rejected', 'promoted', 'demoted',
      'category_request_approved', 'category_request_rejected',
      'pending_profiles', 'pending_category_requests'
    )),
  add constraint notifications_target_check
    check (case
      when type = 'blog_comment' or type = 'new_query' then
        blog_id is not null and comment_id is null and category_request_id is null
      when type = 'comment_reply' or type = 'query_reply' then
        blog_id is not null and comment_id is not null and category_request_id is null
      when type in ('category_request_approved', 'category_request_rejected') then
        blog_id is null and comment_id is null and category_request_id is not null
      else
        blog_id is null and comment_id is null and category_request_id is null
    end);

create unique index notifications_unread_key
  on public.notifications (recipient_id, type, blog_id, comment_id, category_request_id)
  nulls not distinct
  where read_at is null and type not in ('pending_profiles', 'pending_category_requests');

-- ------------------------------------------------------------ admin action log
alter table public.admin_action_logs
  drop constraint admin_action_logs_target_type_check,
  add constraint admin_action_logs_target_type_check
    check (
      (action in (
        'member_approved', 'ambassador_approved', 'member_rejected', 'ambassador_rejected',
        'member_promoted', 'ambassador_demoted',
        'category_request_approved', 'category_request_rejected'
      ) and target_type = 'user')
      or (action in ('query_blog_created', 'query_blog_deleted') and target_type = 'blog')
    ) not valid,
  drop constraint admin_action_logs_action_check,
  add constraint admin_action_logs_action_check
    check (action in (
      'member_approved', 'ambassador_approved', 'member_rejected', 'ambassador_rejected',
      'member_promoted', 'ambassador_demoted',
      'category_request_approved', 'category_request_rejected',
      'query_blog_created', 'query_blog_deleted'
    )) not valid;

-- ------------------------------------------------------------------- purge
-- Back to the 0011 version.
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
  v_run      public.purge_runs;
begin
  if retention < interval '0' or batch_size < 1 or max_batches < 1 then
    raise exception 'purge_soft_deleted: retention must be >= 0, batch sizes >= 1'
      using errcode = 'invalid_parameter_value';
  end if;
  if not pg_try_advisory_xact_lock(hashtext('public.purge_soft_deleted')) then
    return null;
  end if;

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

  insert into public.purge_runs (
    started_at, finished_at, cutoff, blogs_deleted, blog_comments_deleted,
    comments_deleted, comments_scrubbed, complete
  )
  values (
    v_started, clock_timestamp(), v_cutoff, v_blogs, v_cascade,
    v_comments, v_scrubbed, v_batches < max_batches
  )
  returning * into v_run;

  raise log 'purge_soft_deleted: % blogs (% of their comments), % comments deleted, % scrubbed',
    v_blogs, v_cascade, v_comments, v_scrubbed;
  return v_run;
end;
$$;

alter table public.purge_runs
  drop constraint purge_runs_counts_check,
  drop column query_topics_deleted,
  drop column queries_deleted,
  drop column query_replies_deleted,
  drop column query_replies_scrubbed,
  add constraint purge_runs_counts_check
    check (least(blogs_deleted, blog_comments_deleted, comments_deleted, comments_scrubbed) >= 0);

-- ------------------------------------------------------------ tables and functions
alter table public.blogs alter column type drop default;

drop table public.query_replies;
drop table public.queries;
drop table public.query_topics;

drop function public.sync_legacy_queries();
drop function public.refresh_query_status();
drop function public.keep_query_status();
drop function public.query_has_answer(uuid, uuid);
drop function public.enforce_query_reply_immutable();
drop function public.enforce_query_topic_immutable();
drop function public.enforce_query_immutable();

delete from public.schema_migrations where name = '0018_queries.sql';

commit;
