# Database: migrations, data model, indexes

The schema lives in `server/src/db/migrations/` as numbered SQL files, applied in order by
`npm run db:migrate -w server` (each in its own transaction, recorded in
`public.schema_migrations`). The server refuses to start while any migration is pending.
Applied files are never edited; changes are new files. `server/src/db/schema.ts` mirrors
the result for Kysely.

## Migrations, in order

| File                                | What it does                                                                                                                 |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `0001_core_schema.sql`              | Types, tables and declarative constraints                                                                                    |
| `0002_integrity_triggers.sql`       | Cross-row rules (ambassador categories, one query container per category)                                                    |
| `0003_indexes.sql`                  | Secondary indexes 1–11                                                                                                       |
| `0004_lockdown.sql`                 | RLS on, no grants for `anon`/`authenticated`                                                                                 |
| `0005_category_colors.sql`          | `categories.color`                                                                                                           |
| `0006_blog_rich_content.sql`        | `blogs.content` (formatted bodies)                                                                                           |
| `0007_admin_action_logs.sql`        | The append-only admin action log, indexes 15–17                                                                              |
| `0008_member_directory.sql`         | `users.role_rank` and indexes 12–13 (directory, admin member list)                                                           |
| `0009_blog_search.sql`              | `blogs.search_vector` and index 14 (Feed full-text search)                                                                   |
| `0010_admin_member_order.sql`       | Index 18 (admin Community Directory order); drops index 13                                                                   |
| `0011_soft_delete_purge.sql`        | Live-only comment indexes, indexes 19–21, the 30-day purge + pg_cron                                                         |
| `0012_application_review.sql`       | `users.review_note`, rejection actions in the log, index 22                                                                  |
| `0013_profile_details.sql`          | Application option sets, answers on `users`, indexes 23–24, max 3                                                            |
| `0014_role_changes.sql`             | Role changes (promote, demote) in the log, `admin_action_logs.details`                                                       |
| `0015_profile_avatars.sql`          | `users.avatar_key` (profile photo key in R2)                                                                                 |
| `0016_category_change_requests.sql` | Ambassadors' category change requests, indexes 25–28, two log actions                                                        |
| `0017_notifications.sql`            | In-app notifications, indexes 29–35, the 60-day purge of read ones                                                           |
| `0018_queries.sql`                  | Queries (public and private) in their own tables, indexes 36–45 (expand step)                                                |
| `0019_category_management.sql`      | Category names in display form, unique ignoring case (index 46); a palette of 10 unique colours; category actions in the log |
| `0020_anonymous_queries.sql`        | `queries.is_anonymous` (public queries only, never changed)                                                                  |
| `0021_profile_edit_log.sql`         | `profile_edited` in the activity log (the member herself is the actor)                                                       |

To deploy 0007–0010: run `npm run db:migrate:prod -w server` (it applies 0007, 0008, 0009,
0010 in that order), then deploy the server and the client. Each is additive: existing columns,
tables and endpoints are unchanged. 0008 and 0009 add stored generated columns, which
rewrite `users` and `blogs` once (a brief lock; fine at this size).

To deploy 0011–0013: run `npm run db:migrate:prod -w server`, then deploy the server and the
client. All three are additive for existing data (new columns are nullable, new tables start
empty apart from the seeded option sets). 0011 also turns on `pg_cron` and schedules the purge
when it runs in Supabase's `postgres` database (see "Soft delete and the 30-day purge").

To deploy 0014: run `npm run db:migrate:prod -w server`, then deploy the server and the client.
It only adds a nullable column and widens the log's checks; existing entries are unchanged.

To deploy 0015–0017: run `npm run db:migrate:prod -w server` (it applies all three, in order,
each in its own transaction), then deploy the server and the client. All three are additive: one
nullable column, new tables that start empty, new indexes (the tables they index are small,
so building them is instant) and widened log checks; existing rows and endpoints are unchanged.
0017 schedules `purge_read_notifications()` with pg_cron where it runs in Supabase's `postgres`
database. The server refuses to start until they are applied, so apply them first. Set the R2
variables (DEPLOYMENT.md, "Profile photos") before or after; without them photos are off.

To deploy 0018 (Queries): follow "Queries (0018)" below, step by step. It is an expand step:
the order is migration, backend, `sync_legacy_queries()`, frontend, verification.

### Rolling back

Every migration from 0007 on has a down script in `server/src/db/migrations/down/`. Roll the
code back first, then run the down scripts by hand in the Supabase SQL Editor, newest first:
`0018_queries.down.sql` … `0007_admin_action_logs.down.sql`. Each drops what its
migration added and removes its row from `schema_migrations`, so `db:migrate` can apply it
again. 0007's down script deletes the whole admin action log; 0013's deletes the application
answers; 0012's and 0014's keep logged rejections and role changes (the log is append-only) by
restoring the old checks as `NOT VALID` (0014's drops the `details` of role changes; 0016's does the same for category decisions and
deletes the requests); 0015's forgets photo keys (the R2 objects stay); 0017's deletes every
notification and unschedules its purge; 0018's copies public queries back into the legacy
tables but deletes private ones (see "Queries (0018)", Rollback); 0011's unschedules the purge and refuses to run while scrubbed comment
placeholders exist. `test/integration/migrations.test.ts` reverts them all on a database with
data and re-applies them.

## Data model changes

### `admin_action_logs` (0007)

| Column         | Type          | Notes                                                                                                                                                                                                                                                                                                                                                                      |
| -------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `log_id`       | `uuid` PK     |                                                                                                                                                                                                                                                                                                                                                                            |
| `admin_id`     | `uuid`        | FK → `users` (`on delete restrict`)                                                                                                                                                                                                                                                                                                                                        |
| `action`       | `text`        | `member_approved`, `ambassador_approved`, `member_rejected`, `ambassador_rejected` (0012), `member_promoted`, `ambassador_demoted` (0014), `query_blog_created`, `query_blog_deleted` (before 0018), `query_topic_created`, `query_topic_deleted` (0018), `category_created`, `category_renamed`, `category_recoloured` (0019), `profile_edited` (0021) (check constraint) |
| `target_type`  | `text`        | `user`, `blog` (before 0018), `query_topic` or `category` (0019), fixed by the action (check constraint)                                                                                                                                                                                                                                                                   |
| `target_id`    | `uuid`        | **No foreign key**, on purpose (see below)                                                                                                                                                                                                                                                                                                                                 |
| `target_label` | `text`        | The target's name or title at the time, 1–200 characters                                                                                                                                                                                                                                                                                                                   |
| `reason`       | `text` null   | Optional, trimmed, 1–500 characters. For approvals, rejections and role changes, the note to the member                                                                                                                                                                                                                                                                    |
| `details`      | `jsonb` null  | Required for role changes (0014: `fromRole`, `toRole`, `categories`, `weeklyHours`), category requests, and category actions (0019: `{color}` when created, `{from, to}` names or colours when renamed or recoloured)                                                                                                                                                      |
| `created_at`   | `timestamptz` |                                                                                                                                                                                                                                                                                                                                                                            |

- **Deliberate denormalization.** The target is a plain id plus a snapshot label, so removing
  or renaming a target never blocks it or breaks the log, and an entry stays readable.
- **Append-only, in the database.** `UPDATE`, `DELETE` and `TRUNCATE` are revoked from every
  role, the owner (the API's role) included, and triggers reject them even for superusers
  (SQLSTATE `42501`, constraint `admin_action_logs_append_only`). There are no edit or delete
  endpoints.
- **Atomic with its action.** `logAdminAction` (`server/src/features/adminLog/`) refuses to run
  outside a transaction; approvals and query topic creation and removal call it inside their
  own transaction, so the action and its entry commit or roll back together.
- RLS is on with no policies, like every table.

### `users.role_rank` (0008)

`smallint`, generated and stored: `0` admin, `1` ambassador, `2` member. The directory's order
is spelled out here rather than relying on the enum's declaration order.

### `blogs.search_vector` (0009)

`tsvector`, generated and stored: title at weight A, body at weight B, configuration
`simple` (posts mix English with Hindi and Marwari, often transliterated; `english` stemming
would mangle those words and break prefix matching). Search input is turned into a
`to_tsquery` string by `server/src/lib/searchQuery.ts`: only letters, marks and digits survive,
every word must match, and the last is a prefix (`wom` finds `women`).

### Soft delete and the 30-day purge (0011)

Deleting a blog or comment sets `deleted_at` and `deleted_by` (soft delete; there is no
restore). Every read path filters on `deleted_at is null`: the Feed, search, a blog and its
thread, comment counts, "my blogs/comments" and a member's activity (and, from 0018, every
read of Queries). A
deleted blog takes all its comments out of view with it. A deleted comment appears in its
thread only while a live reply hangs beneath it, as a placeholder with no text and no author
(blanked in SQL, `comments.repository.ts` `selectThread`); otherwise it is not returned at all.

`public.purge_soft_deleted(retention => '30 days', batch_size => 500, max_batches => 200)`
removes the data for good once `deleted_at` is older than the retention:

1. hard-deletes blogs (comments and category links go by `ON DELETE CASCADE`);
2. hard-deletes comments with no child rows left, repeating so parents go after children;
3. for comments that still have children, erases `body` and `user_id` (`comments_scrubbed_check`:
   both or neither) and keeps the row as a placeholder until a later run finds it childless.

From 0018 it does the same for Queries: a topic removed 30 days ago goes with its queries, a
query with its replies (`ON DELETE CASCADE`), and a removed reply that still has replies is
scrubbed (`query_replies_scrubbed_check`), then deleted once they are gone.

It works in bounded batches (`for update skip locked`), is idempotent, does nothing if another
run holds its advisory lock, and writes one row per run to `public.purge_runs` (counts of blogs,
their cascaded comments, comments deleted, comments scrubbed, from 0018 topics, queries and
replies deleted and replies scrubbed, and whether it finished within its budget). pg_cron runs it daily at **21:30 UTC (03:00 IST)** as job `purge-soft-deleted`.

Check it in the Supabase SQL Editor:

```sql
select * from public.purge_runs order by run_id desc limit 10;           -- what each run removed
select * from cron.job where jobname = 'purge-soft-deleted';              -- the schedule
select status, return_message, start_time from cron.job_run_details
where jobid = (select jobid from cron.job where jobname = 'purge-soft-deleted')
order by start_time desc limit 10;                                       -- did it run, any error
select * from public.purge_soft_deleted();                                -- run it now, by hand
```

### Application review (0012)

`users.review_note` (nullable, trimmed, 1–500 characters) holds the note of the latest decision,
shown to the applicant as "Message from the Blue Bridge team". Approve takes it optionally,
reject requires it; both write it into the admin log's `reason` in the same transaction, so
history survives. Reapplying (`POST /api/me/reapply`, rejected accounts only) replaces the
answers, role and categories, sets the status back to `pending` and clears `review_note`,
`reviewed_by` and `reviewed_at`; the admin sees earlier decisions from the log.

### Role changes (0014)

Admins promote an approved member to ambassador (1 to 3 categories and a weekly-hours option,
as at sign-up) and demote an ambassador to member (`POST /api/admin/members/:id/promote` and
`/demote`, with an optional note). Admins are never promoted or demoted, and no admin changes
their own role. Each change locks the user's row, checks the role again under the lock (a
double submit or a second admin gets `409`), then writes the role, the category links
(inserted, or deleted on demotion), `users.weekly_hours_id` (set, or cleared) and the log entry
in one transaction. Blogs, comments and answers are never touched. The log entry keeps the
note in `reason` and what changed in `details` (a snapshot of names, like `target_label`).
Nothing is copied onto `users`: the member reads the note of her latest role change from the
log through `GET /api/me` (`roleChangeNote`: the note and its date only), using index 22. The
API reads role and categories on every request, so new powers apply on the next request.

### Profile photos (0015)

`users.avatar_key` (nullable) is the object key of the photo in R2:
`avatars/<user_id>/<uuid>.webp` (`users_avatar_key_check` ties the prefix to the row's own id).
The URL is never stored; the API builds it from `R2_PUBLIC_BASE_URL`. The old
`users.avatar_url` (0001) was never written and stays unused.

### Category change requests (0016)

| Object                                     | Notes                                                                                            |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `category_change_requests`                 | `user_id`, `status` (pending, approved, rejected, cancelled), `reviewed_by`/`_at`, `review_note` |
| `category_change_request_categories`       | The full set asked for: `(request_id, cat_id)`, 1 to 3 per request (deferred check)              |
| `category_change_requests_one_pending_key` | Partial unique index: at most one waiting request per person                                     |

Triggers: only an approved ambassador opens one (her row locked first); a decided or cancelled
request never changes status again. Approval locks her row, then the request, re-checks both,
replaces `user_categories` with the requested set, records the decision and writes
`category_request_approved` (or `_rejected`) to the log with `details` `{ requestId, from, to }`,
all in one transaction. Repeating the same decision is a no-op; a demotion cancels a waiting
request in its own transaction.

### Notifications (0017)

`notifications`: `recipient_id`, `type` (12 kinds, checked), `actor_id` (never the recipient),
`blog_id` / `comment_id` / `category_request_id` (by type, checked; cascade when the purge
removes the target for good), `count`, `read_at`, `created_at`, `updated_at` (the latest event;
not touched by reading, so it doubles as the row's version).

- **Aggregation:** `notifications_unread_key`, unique on (recipient, type, targets)
  `NULLS NOT DISTINCT` where unread, is the `ON CONFLICT` arbiter: an event for an unread row
  adds 1 to `count`; once read, the next event starts a new row. Concurrent events serialise on
  the index entry (tested with a held lock).
- **Admin queues:** `pending_profiles` and `pending_category_requests` are one row per admin
  (`notifications_queue_key`); a new item marks it unread again. The number is counted when read,
  and a queue with nothing waiting is neither listed nor counted.
- **Reading:** marking read takes the ids **and** versions shown; a row that changed since stays
  unread.
- **Retention:** `purge_read_notifications()` (pg_cron, daily 03:15 IST) deletes read rows whose
  latest event is over 60 days old, in batches, like `purge_soft_deleted()`. Unread rows stay.

### Queries (0018)

Members ask; the approved ambassadors of the topic's category (and admins) answer. Until 0018
a query was a top-level comment on a blog of type `query` (one such container per category)
and its answers were replies. Queries now live in their own tables.

| Table           | Notes                                                                                                                      |
| --------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `query_topics`  | One live per category (`query_topics_live_category_key`); `cat_id`, `title`, `description`, `created_by`, soft delete      |
| `queries`       | `topic_id`, `user_id` (the asker), `visibility` (`public` or `private`, no default), `status` (`unanswered` or `answered`) |
| `query_replies` | `query_id`, `parent_reply_id` (same query: `query_replies_parent_same_query_fkey`), `user_id`, `body`, soft delete, scrub  |

**Why dedicated tables, not a visibility column on `blogs`/`comments`.** Every read of blogs and
comments (the Feed, search and its index, counts, profiles, notifications, the purge) would
have to remember to exclude private rows; one forgotten filter leaks a private question.
Separate tables make that impossible: no blog or comment query can ever return a query, and
every read of a query goes through one repository whose SQL carries the visibility rule
(`visibleQuery` in `src/policies/permissions.ts`). They also get their own indexes, and the
blogs tables lose the special cases.

- **Visibility, topic and author never change.** No endpoint can change them, and triggers
  (`queries_immutable`, `query_topics_immutable`, `query_replies_immutable`) reject any
  statement that tries (SQLSTATE `23514`, constraint `queries_visibility_immutable` and so on).
- **Status is stored, kept by the database.** `keep_query_status` sets it on every write to a
  query (a new query is `unanswered`; a write of `status` is replaced by the true value) and
  `refresh_query_status` recomputes it, with the query's row locked, after any reply is
  inserted, removed or scrubbed: `answered` while a live reply by someone other than the asker
  exists (only the topic's ambassadors and admins can reply to someone else's query). Stored
  rather than derived, so lists filter and index on it; trigger-kept, so no code path
  (create, delete, moderation, purge, migration) can let it drift. An answer by an ambassador
  who later loses the category or role still counts.
- **Who sees a private query:** its author, approved ambassadors whose categories include the
  topic's, and approved admins, checked on every request from the database (never from the
  token). Anyone else gets the same 404 as for a query that doesn't exist.
- **Lockdown:** RLS on with no policies, no grants to `anon` or `authenticated`, and no table
  in any publication, so Supabase clients and Realtime see nothing (`lockdown.test.ts`).
- **Notifications:** new columns `topic_id`, `query_id`, `reply_id` (cascade with the purge).
  `new_query` and `new_private_query` (a topic's ambassadors), `query_reply` (the asker),
  `answer_reply` (whoever was replied to). They never carry text. `notifications_unread_key`
  (31) is rebuilt with the new columns.
- **Admin log:** `query_topic_created` and `query_topic_deleted` (target `query_topic`). Entries
  from before keep their stored names; the API shows them under the new ones.

**Migration of existing data.** 0018 copies every legacy query container as a topic, every
top-level comment under it as a **public** query and every reply as a reply, with the same
ids, authors, text, timestamps and soft-delete state (a topic's generated title loses its
"Official Query Blog - " prefix), backfills `status` from the copied replies, and points
existing query notifications at the copies. A query whose text the purge already erased is
not copied (in Queries a removed query takes its thread with it), and notifications about it
are deleted. The legacy rows themselves are not touched.

#### Deploying 0018 (expand step)

The previous backend keeps working on the legacy rows while 0018 is applied: nothing it reads
or writes changes, except that its notification writes fail (logged as "notification not
delivered"; the action itself succeeds) until the new backend is live. Keep that window short.

1. **Before**, optionally, record the legacy counts: step 1 of
   `server/src/db/manual/verify-queries-migration.sql` (read-only).
2. **Migration:** `npm run db:migrate:prod -w server` (applies 0018 in one transaction).
3. **Backend:** deploy the server right away. It refuses to start until 0018 is applied.
4. **Catch-up copy:** in the Supabase SQL Editor run `select public.sync_legacy_queries();`
   once the new backend is live. It copies whatever the previous backend wrote between steps
   2 and 3 and returns the counts as JSON. It is idempotent: run it again whenever you like
   (a second run returns all zeros), and it never undeletes anything or creates a private
   query.
5. **Frontend:** deploy the client. Until it is live, open tabs of the previous client get no
   query notifications (the API sends those only with `?include=queries`, which the new client
   sends) and their old query screens show their error state.
6. **Verify:** run the whole of `verify-queries-migration.sql` (read-only); every row's `ok`
   must be `true` (row 14 is informational). It checks that every legacy topic, query and reply
   was copied with its id, text, author, timestamps and removal, orphans, one live topic per
   category, every status against its answers, that no migrated query is private, the
   lockdown (RLS, policies, grants, publications) and notification targets. Compare its counts
   with step 1's.

#### Rollback

Roll the code back first (client, then server), then run `down/0018_queries.down.sql` by hand.
It copies public topics, queries and replies posted since 0018 back into the legacy tables and
carries over soft deletes, then drops the new tables. **Private queries have no legacy form and
are deleted**; back them up first if they must survive (the script's header has the
`pg_dump` command).

#### Contract step (a later release)

Once the new release has run for a while and the verification is clean, a later migration:
runs `sync_legacy_queries()` a last time and drops it; deletes the legacy query containers
(their comments go by cascade); drops `blogs.type`, its enum and the type checks in
`assert_blog_category_rules`, the `blogs_query_panel_idx` index, and rebuilds the Feed and
search indexes without the type predicate; removes the `type = 'discussion'` filters and
`BlogsTable.type` from the code; and makes query notifications the default, removing the
`include=queries` parameter.

### Application answers (0013)

| Object                                                                          | Kind                | Notes                                                             |
| ------------------------------------------------------------------------------- | ------------------- | ----------------------------------------------------------------- |
| `jodhpur_connections`, `journey_stages`, `join_reasons`, `weekly_hours_options` | lookup tables       | `code` (stable, used by the API), `label`, `sort_order`, `active` |
| `user_jodhpur_connections`, `user_join_reasons`                                 | junctions           | `(user_id, option_id)` primary key, reverse index on the option   |
| `users.journey_stage_id`, `users.weekly_hours_id`                               | FKs (single choice) | Weekly hours only for ambassadors (check)                         |
| `users.connection_other`, `journey_stage_other`, `join_reason_other`            | text                | The "Other" answer; set only while Other is chosen                |
| `users.maiden_name`, `city`, `state`, `country_code`                            | text                | Country is ISO 3166-1 alpha-2 (`shared/countries.ts`)             |
| `users.school_pass_year` (smallint), `school_name`                              |                     | School name only if the school was in Jodhpur                     |
| `users.college_pass_year` (text), `college_name`                                |                     | A year or `'NA'`; NULL means "not answered yet" (existing users)  |
| `users.highest_degree`, `profession`, `linkedin_url`                            | text                | LinkedIn: https on linkedin.com only (check)                      |

Options change with plain SQL: add a row, edit a `label` or `sort_order`, or retire one with
`active = false` (kept for the people who chose it, no longer offered). The code `other` is
the one that asks for free text. Every new column is nullable because existing members have
none of this yet; the API (`features/users/users.schemas.ts`) is the single gate that makes the
answers mandatory on every new application and reapplication. Once existing members' details
are loaded, the columns can be tightened with `NOT NULL` in a new migration.

An ambassador may now have up to 3 categories (the `user_categories_rules` trigger raises
`user_categories_max_three`).

Email is still stored only in Supabase Auth. Profile endpoints read it with a join on
`auth.users` in the same query, never copying it into `public` and never one lookup per user.

## Indexes added

Numbering continues the list in `0003_indexes.sql`.

| #   | Index                                                 | Serves                                                                |
| --- | ----------------------------------------------------- | --------------------------------------------------------------------- |
| 12  | `users_directory_idx`                                 | `GET /members`: `(role_rank, lower(name), user_id)` where approved    |
| 13  | `users_admin_list_idx`                                | Dropped by 0010 (the admin list no longer sorts by join date)         |
| 14  | `blogs_search_idx`                                    | Feed search: GIN on `search_vector`, live discussion blogs only       |
| 15  | `admin_action_logs_recent_idx`                        | Activity log, newest first                                            |
| 16  | `admin_action_logs_admin_idx`                         | Activity log for one admin (also the `admin_id` FK check)             |
| 17  | `admin_action_logs_action_idx`                        | Activity log for one action                                           |
| 18  | `users_admin_directory_idx`                           | `GET /admin/members`: `(role_rank, lower(name), user_id)`, any status |
| 4   | `comments_thread_idx` (0011)                          | Now live comments only: a thread, comment counts, last activity       |
| 5   | `comments_top_level_idx` (0011)                       | Now live top-level comments only: query counts                        |
| 19  | `comments_blog_idx`                                   | Every comment of a blog: the cascade when the purge deletes a blog    |
| 20  | `blogs_purge_idx`                                     | The purge: deleted blogs by `deleted_at` (partial, deleted only)      |
| 21  | `comments_purge_idx`                                  | The purge: deleted comments by `deleted_at` (partial, deleted only)   |
| 22  | `admin_action_logs_target_idx`                        | One user's decisions, newest first (admin record; latest role change) |
| 23  | `user_jodhpur_connections_option_idx`                 | Members by connection; the restrict check when an option goes         |
| 24  | `user_join_reasons_option_idx`                        | Members by reason; the restrict check when an option goes             |
| 25  | `category_change_requests_one_pending_key`            | One waiting request per person (unique, partial); finds hers          |
| 26  | `category_change_requests_user_idx`                   | Her latest request                                                    |
| 27  | `category_change_requests_pending_idx`                | The admin queue, and "is anything waiting"                            |
| 28  | `category_change_request_categories_cat_idx`          | The restrict check when a category is deleted                         |
| 29  | `notifications_recipient_idx`                         | The panel: one person's notifications, latest activity first          |
| 30  | `notifications_unread_idx`                            | The bell's count (partial: unread)                                    |
| 31  | `notifications_unread_key`                            | Aggregation arbiter (unique, partial: unread, not queues)             |
| 32  | `notifications_queue_key`                             | Admin queue arbiter (unique, partial: queue types)                    |
| 33  | `notifications_blog_idx`, `_comment_idx`              | The cascade when the purge removes a blog or comment                  |
| 34  | `notifications_purge_idx`                             | The read-notification purge (partial: read)                           |
| 35  | `user_categories_cat_idx`                             | A category's ambassadors (new-query fan-out); category restrict check |
| 31  | `notifications_unread_key` (0018)                     | Rebuilt with `topic_id`, `query_id`, `reply_id`                       |
| 36  | `query_topics_live_category_key`                      | One live topic per category (unique, partial)                         |
| 37  | `queries_public_idx`                                  | Public tab, every topic, newest first (partial: live public)          |
| 38  | `queries_topic_idx`                                   | One topic by visibility and status, newest first; topic cascade       |
| 39  | `queries_private_idx`                                 | Private tab (admins), the inbox newest first (partial: live private)  |
| 40  | `queries_author_idx`                                  | One person's queries: own private ones, profile activity              |
| 41  | `query_replies_thread_idx`                            | A query's thread, its answer check and reply counts; query cascade    |
| 42  | `query_replies_parent_idx`                            | Replies to a reply: the cascade and the purge's "has replies" check   |
| 43  | `query_replies_author_idx`                            | One person's replies: profile activity                                |
| 44  | `queries_purge_idx`, `query_replies_purge_idx`        | The purge (partial: deleted only)                                     |
| 45  | `notifications_topic_idx`, `_query_idx`, `_reply_idx` | The cascade when the purge removes a topic, query or reply            |
| 46  | `categories_name_lower_key` (0019, unique)            | A category name taken, ignoring case (add and rename)                 |

Already present and reused: `users_referral_code_idx` (11, who used a code: the account
page's and the admin panel's referral lists), `users_pending_queue_idx` (10, the pending
filter, scanned backwards), and the `blogs_categories` primary key plus
`blogs_categories_cat_idx` (9, the category filter).

## Query plans

`test/integration/queryPlans.test.ts` captures the exact SQL of each new list query and
checks it can use its index (it fails if a query's shape stops matching). Measured with
`EXPLAIN ANALYZE` on 20,000 users, 20,000 blogs and 5,000 log entries (Postgres 17):

| Query                                  | Plan                                                                    | Time    |
| -------------------------------------- | ----------------------------------------------------------------------- | ------- |
| Directory, first page                  | Index Scan `users_directory_idx`, no sort                               | 0.04 ms |
| Directory, page from the middle        | Index Scan, `Index Cond: ROW(role_rank, lower(name), user_id) > ROW(…)` | 0.05 ms |
| Admin members (0010), unfiltered       | Index Scan `users_admin_directory_idx` in order, no sort (plan test)    | —       |
| Admin members, pending only            | Index Scan Backward `users_pending_queue_idx`                           | 0.04 ms |
| Feed, two categories                   | Index Scan `blogs_feed_idx` + `blogs_categories_pkey` semi-join         | 0.7 ms  |
| Feed search, no hits ("women lead")    | Bitmap Index Scan `blogs_search_idx`, then rank, top-N                  | 3 ms    |
| Feed search, broad prefix (1,036 hits) | Bitmap Index Scan `blogs_search_idx`, rank all hits, top-N              | 56 ms   |
| Activity log (any filter)              | Index Scan `admin_action_logs_recent_idx`                               | 0.06 ms |

Notes:

- With only four actions and one admin in the sample, the planner rightly walks
  `admin_action_logs_recent_idx` and filters; the per-admin and per-action indexes take over
  when a filter is selective (the plan test proves they are usable).
- Relevance order has to rank every match before taking the top 10, so a very broad search
  (a short prefix matching thousands of posts) costs tens of milliseconds. At this
  community's size that is fine; if the Feed grows to hundreds of thousands of posts, cap the
  number of candidates ranked.
- Every keyset pagination compares the full sort key including the id, so equal timestamps,
  equal names and equal ranks never skip or repeat a row (tested at page boundaries).
