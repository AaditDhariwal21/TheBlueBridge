-- 0016_category_change_requests.sql
-- An approved ambassador asks to change the categories she looks after (add, remove or both,
-- keeping 1 to 3); an admin approves or rejects it with an optional note, as with applications.
-- While a request waits, her current categories and powers stay exactly as they are; approval
-- replaces them with the requested set in one transaction, logged in the admin action log
-- (features/categoryRequests). Additive: new tables, and two new logged actions.
-- Reverted by down/0016_category_change_requests.down.sql.
--
-- A request stores the complete set she asks for (category_change_request_categories), not a
-- diff: what is added and removed is computed against her categories when it is shown.

create table public.category_change_requests (
  request_id  uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.users (user_id) on delete restrict,
  status      text not null default 'pending',
  reviewed_by uuid references public.users (user_id) on delete restrict,
  reviewed_at timestamptz,
  -- The admin's optional note, shown to her like an application's review note.
  review_note text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  -- 'cancelled': withdrawn by her, or closed because she stopped being an ambassador.
  constraint category_change_requests_status_check
    check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  -- Exactly the decided requests carry a reviewer and a time.
  constraint category_change_requests_reviewed_check
    check (
      (reviewed_by is null) = (reviewed_at is null)
      and (reviewed_by is not null) = (status in ('approved', 'rejected'))
    ),
  constraint category_change_requests_review_note_check
    check (
      review_note is null
      or (status in ('approved', 'rejected')
        and review_note = btrim(review_note) and char_length(review_note) between 1 and 500)
    ),
  constraint category_change_requests_timestamps_check
    check (updated_at >= created_at)
);

create table public.category_change_request_categories (
  request_id uuid not null
    references public.category_change_requests (request_id) on delete cascade,
  cat_id     uuid not null references public.categories (cat_id) on delete restrict,
  primary key (request_id, cat_id)
);

create trigger category_change_requests_set_updated_at
  before update on public.category_change_requests
  for each row execute function public.set_updated_at();

-- ------------------------------------------------------------------ indexes
-- 25. At most one waiting request per person, enforced here (unique_violation names this
--     index). Also finds her waiting request.
create unique index category_change_requests_one_pending_key
  on public.category_change_requests (user_id)
  where status = 'pending';

-- 26. Her latest request, waiting or decided (GET /api/me/category-requests/latest).
create index category_change_requests_user_idx
  on public.category_change_requests (user_id, created_at desc, request_id desc);

-- 27. The admin queue: waiting requests, oldest first (GET /api/admin/category-requests), and
--     whether any are waiting (the admins' notification).
create index category_change_requests_pending_idx
  on public.category_change_requests (created_at, request_id)
  where status = 'pending';

-- 28. The ON DELETE RESTRICT check when a category is deleted. One request's categories use
--     the primary key (request_id, cat_id).
create index category_change_request_categories_cat_idx
  on public.category_change_request_categories (cat_id);

-- ------------------------------------------------------------------- rules
-- Only an approved ambassador opens a request. Her row is locked first (as for her
-- categories, 0002), so a concurrent demotion and a new request are serialised.
create function public.enforce_category_request_owner() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  owner record;
begin
  select role, status into owner
  from public.users
  where user_id = new.user_id
  for no key update;

  if owner.role is distinct from 'ambassador' or owner.status is distinct from 'approved' then
    raise exception 'only an approved ambassador can request a category change'
      using errcode = 'check_violation', constraint = 'category_change_requests_ambassador_only';
  end if;
  return new;
end;
$$;

create trigger category_change_requests_owner
  before insert on public.category_change_requests
  for each row execute function public.enforce_category_request_owner();

-- A decision is final: once a request leaves 'pending' its status never changes again, so a
-- second admin (or a retried click) can never apply or reverse it twice.
create function public.enforce_category_request_final() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status <> 'pending' and new.status is distinct from old.status then
    raise exception 'a decided or cancelled category change request cannot change'
      using errcode = 'check_violation', constraint = 'category_change_requests_final';
  end if;
  return new;
end;
$$;

create trigger category_change_requests_final
  before update of status on public.category_change_requests
  for each row execute function public.enforce_category_request_final();

-- A request asks for 1 to 3 categories. Checked at COMMIT (deferred), because the request and
-- its categories are written by separate statements in one transaction.
create function public.assert_category_request_size(target_request_id uuid) returns void
language plpgsql
set search_path = ''
as $$
declare
  category_count integer;
begin
  if not exists (
    select 1 from public.category_change_requests where request_id = target_request_id
  ) then
    return; -- removed in this transaction, its categories with it
  end if;

  select count(*) into category_count
  from public.category_change_request_categories
  where request_id = target_request_id;

  if category_count not between 1 and 3 then
    raise exception 'a category change request asks for 1 to 3 categories'
      using errcode = 'check_violation', constraint = 'category_change_requests_category_count';
  end if;
end;
$$;

create function public.check_category_request_size_for_request() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform public.assert_category_request_size(new.request_id);
  return null;
end;
$$;

create function public.check_category_request_size_for_link() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op <> 'INSERT' then
    perform public.assert_category_request_size(old.request_id);
  end if;
  if tg_op <> 'DELETE' then
    perform public.assert_category_request_size(new.request_id);
  end if;
  return null;
end;
$$;

create constraint trigger category_change_requests_size
  after insert on public.category_change_requests
  deferrable initially deferred
  for each row execute function public.check_category_request_size_for_request();

create constraint trigger category_change_request_categories_size
  after insert or update or delete on public.category_change_request_categories
  deferrable initially deferred
  for each row execute function public.check_category_request_size_for_link();

-- New functions are executable by PUBLIC by default; 0004 only revoked the ones it saw.
revoke all on function public.enforce_category_request_owner() from public, anon, authenticated;
revoke all on function public.enforce_category_request_final() from public, anon, authenticated;
revoke all on function public.assert_category_request_size(uuid) from public, anon, authenticated;
revoke all on function public.check_category_request_size_for_request()
  from public, anon, authenticated;
revoke all on function public.check_category_request_size_for_link()
  from public, anon, authenticated;

-- ---------------------------------------------------------------- lockdown
alter table public.category_change_requests           enable row level security;
alter table public.category_change_request_categories enable row level security;
revoke all on public.category_change_requests, public.category_change_request_categories
  from anon, authenticated;

-- ------------------------------------------------------- admin action log
-- Decisions join the logged actions (mirrored by ADMIN_ACTIONS in src/db/schema.ts). The
-- target is the ambassador; `reason` holds the note; `details` keeps what was asked:
--   { "requestId": "…", "from": [{ "id", "name" }], "to": [{ "id", "name" }] }
-- (her categories before, and the requested set, named as they were). Existing entries are
-- unchanged.
alter table public.admin_action_logs
  drop constraint admin_action_logs_action_check,
  add constraint admin_action_logs_action_check
    check (action in (
      'member_approved', 'ambassador_approved', 'member_rejected', 'ambassador_rejected',
      'member_promoted', 'ambassador_demoted',
      'category_request_approved', 'category_request_rejected',
      'query_blog_created', 'query_blog_deleted'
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
    ),
  drop constraint admin_action_logs_details_check,
  add constraint admin_action_logs_details_check
    check (coalesce(
      case action
        when 'member_promoted' then
          details ->> 'fromRole' = 'member'
          and details ->> 'toRole' = 'ambassador'
          and jsonb_typeof(details -> 'categories') = 'array'
          and jsonb_array_length(details -> 'categories') between 1 and 3
          and jsonb_typeof(details -> 'weeklyHours') = 'object'
        when 'ambassador_demoted' then
          details ->> 'fromRole' = 'ambassador'
          and details ->> 'toRole' = 'member'
          and jsonb_typeof(details -> 'categories') = 'array'
          and jsonb_typeof(details -> 'weeklyHours') in ('object', 'null')
        when 'category_request_approved' then
          jsonb_typeof(details -> 'requestId') = 'string'
          and jsonb_typeof(details -> 'from') = 'array'
          and jsonb_typeof(details -> 'to') = 'array'
          and jsonb_array_length(details -> 'to') between 1 and 3
        when 'category_request_rejected' then
          jsonb_typeof(details -> 'requestId') = 'string'
          and jsonb_typeof(details -> 'from') = 'array'
          and jsonb_typeof(details -> 'to') = 'array'
          and jsonb_array_length(details -> 'to') between 1 and 3
        else details is null
      end,
      false
    ));
