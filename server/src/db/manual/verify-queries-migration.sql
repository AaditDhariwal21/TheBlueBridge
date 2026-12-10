-- Checks 0018_queries.sql (Queries) on a database where it has been applied. Read-only: run it
-- in the Supabase SQL Editor (or psql) any time after the migration, and again after
-- `select public.sync_legacy_queries();` has been run following the backend cutover.
--
-- Step 1 (optional, BEFORE applying 0018): record the legacy counts.
--
--   select
--     (select count(*) from public.blogs where type = 'query')                     as legacy_containers,
--     (select count(*) from public.comments c join public.blogs b using (blog_id)
--       where b.type = 'query' and c.parent_comment_id is null)                     as queries,
--     (select count(*) from public.comments c join public.blogs b using (blog_id)
--       where b.type = 'query' and c.parent_comment_id is not null)                 as replies,
--     (select count(*) from public.notifications
--       where type in ('new_query', 'query_reply'))                                 as query_notifications;
--
-- Step 2 (AFTER): run everything below. Every row should say ok = true. `detail` explains what
-- was compared. Legacy rows are left in place by 0018, so the "before" side of each count is
-- computed from them here as well.

with
legacy_blogs as (
  select b.* from public.blogs b where b.type = 'query'
),
legacy_comments as (
  select c.* from public.comments c join legacy_blogs b using (blog_id)
),
-- Each legacy comment with the top-level comment its thread starts from.
legacy_thread as (
  with recursive t as (
    select c.comment_id, c.comment_id as root_id
    from legacy_comments c
    where c.parent_comment_id is null
    union all
    select c.comment_id, t.root_id
    from legacy_comments c
    join t on c.parent_comment_id = t.comment_id
  )
  select * from t
),
-- Queries the purge had already erased are deliberately not copied (see 0018).
legacy_queries as (
  select c.* from legacy_comments c where c.parent_comment_id is null and c.user_id is not null
),
legacy_replies as (
  select c.*, t.root_id
  from legacy_comments c
  join legacy_thread t using (comment_id)
  where c.parent_comment_id is not null
    and t.root_id in (select comment_id from legacy_queries)
),
checks as (
  -- ------------------------------------------------------------- counts
  select 1 as n, 'every legacy query container is a topic' as check_name,
         (select count(*) from legacy_blogs b
           where not exists (select 1 from public.query_topics t where t.topic_id = b.blog_id)) = 0 as ok,
         format('legacy query containers: %s, of them copied: %s',
           (select count(*) from legacy_blogs),
           (select count(*) from public.query_topics t join legacy_blogs b on b.blog_id = t.topic_id))
           as detail
  union all
  select 2, 'every legacy query is a query (same id)',
         (select count(*) from legacy_queries c
           where not exists (select 1 from public.queries q where q.query_id = c.comment_id)) = 0,
         format('legacy queries: %s, copied: %s, erased by the purge and not copied: %s',
           (select count(*) from legacy_queries),
           (select count(*) from public.queries q join legacy_queries c on c.comment_id = q.query_id),
           (select count(*) from legacy_comments c
             where c.parent_comment_id is null and c.user_id is null))
  union all
  select 3, 'every legacy reply is a reply (same id, same query)',
         (select count(*) from legacy_replies c
           where not exists (
             select 1 from public.query_replies r
             where r.reply_id = c.comment_id and r.query_id = c.root_id
           )) = 0,
         format('legacy replies under copied queries: %s, copied: %s, left under erased queries: %s',
           (select count(*) from legacy_replies),
           (select count(*) from public.query_replies r join legacy_replies c on c.comment_id = r.reply_id),
           (select count(*) from legacy_comments c
             where c.parent_comment_id is not null
               and c.comment_id not in (select comment_id from legacy_replies)))

  -- ------------------------------------------------------- faithful copies
  union all
  select 4, 'copied topics keep category, title (without the generated prefix), author and timestamps',
         (select count(*)
            from public.query_topics t
            join legacy_blogs b on b.blog_id = t.topic_id
            join public.blogs_categories bc on bc.blog_id = b.blog_id
           where t.cat_id <> bc.cat_id
              or t.title <> coalesce(nullif(regexp_replace(b.title, '^Official Query Blog - ', ''), ''), b.title)
              or t.description <> b.body
              or t.created_by <> b.user_id or t.created_at <> b.created_at
              or (b.deleted_at is not null and t.deleted_at is null)) = 0,
         'mismatches between query_topics and their legacy blogs'
  union all
  select 5, 'copied queries keep text, author, timestamps and removal',
         (select count(*)
            from public.queries q
            join legacy_queries c on c.comment_id = q.query_id
           where q.topic_id <> c.blog_id or q.user_id <> c.user_id or q.body <> c.body
              or q.created_at <> c.created_at
              or (c.deleted_at is not null and (q.deleted_at is null or q.deleted_at <> c.deleted_at))) = 0,
         'mismatches between queries and their legacy comments'
  union all
  select 6, 'copied replies keep thread, text, author, timestamps and removal',
         (select count(*)
            from public.query_replies r
            join legacy_replies c on c.comment_id = r.reply_id
           where r.parent_reply_id is distinct from nullif(c.parent_comment_id, c.root_id)
              or (c.user_id is null and r.user_id is not null)
              or (c.user_id is not null and r.user_id is not null and (r.user_id <> c.user_id or r.body <> c.body))
              or r.created_at <> c.created_at
              or (c.deleted_at is not null and (r.deleted_at is null or r.deleted_at <> c.deleted_at))) = 0,
         'mismatches between query_replies and their legacy comments'

  -- ----------------------------------------------------------- orphans
  union all
  select 7, 'no query outside a topic, no reply outside its query',
         (select count(*) from public.queries q
           where not exists (select 1 from public.query_topics t where t.topic_id = q.topic_id))
         + (select count(*) from public.query_replies r
             where not exists (select 1 from public.queries q where q.query_id = r.query_id))
         + (select count(*) from public.query_replies r
             join public.query_replies p on p.reply_id = r.parent_reply_id
             where p.query_id <> r.query_id) = 0,
         'orphaned queries + orphaned replies + replies whose parent is in another query'
  union all
  select 8, 'at most one live topic per category',
         (select count(*) from (
            select cat_id from public.query_topics where deleted_at is null
            group by cat_id having count(*) > 1) d) = 0,
         'categories with more than one live topic'

  -- ------------------------------------------------------------ status
  union all
  select 9, 'every query''s status matches its answers',
         (select count(*) from public.queries q
           where q.status <> case when exists (
                   select 1 from public.query_replies r
                   where r.query_id = q.query_id and r.deleted_at is null and r.user_id <> q.user_id
                 ) then 'answered' else 'unanswered' end) = 0,
         format('answered: %s, unanswered: %s',
           (select count(*) from public.queries where status = 'answered'),
           (select count(*) from public.queries where status = 'unanswered'))

  -- ----------------------------------------------------------- privacy
  union all
  select 10, 'no private query came from the migration',
         (select count(*) from public.queries q
           join legacy_queries c on c.comment_id = q.query_id
           where q.visibility <> 'public') = 0,
         format('private queries in total (asked since the new backend went live): %s',
           (select count(*) from public.queries where visibility = 'private'))
  union all
  select 11, 'new tables locked down: RLS on, no policies, no client grants, not published',
         (select count(*) from pg_class c join pg_namespace s on s.oid = c.relnamespace
           where s.nspname = 'public'
             and c.relname in ('query_topics', 'queries', 'query_replies')
             and c.relrowsecurity) = 3
         and not exists (select 1 from pg_policies
           where schemaname = 'public' and tablename in ('query_topics', 'queries', 'query_replies'))
         and not exists (select 1 from information_schema.role_table_grants
           where table_schema = 'public'
             and table_name in ('query_topics', 'queries', 'query_replies')
             and grantee in ('anon', 'authenticated'))
         and not exists (select 1 from pg_publication_tables
           where schemaname = 'public' and tablename in ('query_topics', 'queries', 'query_replies')),
         'pg_class.relrowsecurity, pg_policies, role_table_grants, pg_publication_tables'

  -- ------------------------------------------------------- notifications
  union all
  select 12, 'no notification still points at a legacy query container',
         (select count(*) from public.notifications n join legacy_blogs b on b.blog_id = n.blog_id) = 0,
         format('query notifications now: new_query %s, new_private_query %s, query_reply %s, answer_reply %s',
           (select count(*) from public.notifications where type = 'new_query'),
           (select count(*) from public.notifications where type = 'new_private_query'),
           (select count(*) from public.notifications where type = 'query_reply'),
           (select count(*) from public.notifications where type = 'answer_reply'))
  union all
  select 13, 'query notifications point at what they are about',
         (select count(*) from public.notifications
           where (type in ('new_query', 'new_private_query') and topic_id is null)
              or (type = 'query_reply' and query_id is null)
              or (type = 'answer_reply' and reply_id is null)) = 0,
         'query notifications without their target'
  union all
  -- Informational: someone can lose access after being notified (a category removed, a
  -- demotion). The API hides such notifications and leaves them out of the bell's count.
  select 14, 'private-query notifications held by people no longer eligible (hidden by the API)',
         true,
         format('%s', (select count(*)
            from public.notifications n
            join public.users u on u.user_id = n.recipient_id
            left join public.query_replies r on r.reply_id = n.reply_id
            join public.queries q on q.query_id = coalesce(n.query_id, r.query_id)
            join public.query_topics t on t.topic_id = q.topic_id
           where q.visibility = 'private'
             and q.user_id <> n.recipient_id
             and not (u.status = 'approved' and (u.role = 'admin' or (u.role = 'ambassador'
               and exists (select 1 from public.user_categories uc
                            where uc.user_id = u.user_id and uc.cat_id = t.cat_id))))))
)
select n, check_name, ok, detail from checks order by n;
