-- Reverts 0019_category_management.sql. Run by hand (Supabase SQL Editor) only after the backend
-- that needs it has been rolled back to the previous release.
--
-- Names stay as they are (already in display form, which the old check accepts). Colours go
-- back to the five-value enum: if a category uses one of the five newer colours this stops and
-- changes nothing; recolour it to one of pink, green, blue, orange or black first (two
-- categories may share a colour again once this has run). Admin log entries for category
-- actions stay (the log is append-only); the old checks come back NOT VALID, enforced for new
-- rows only.

begin;

do $$
begin
  if exists (
    select 1 from public.categories
    where color not in ('pink', 'green', 'blue', 'orange', 'black')
  ) then
    raise exception 'a category uses a colour the previous release does not know; recolour it first'
      using errcode = 'check_violation', constraint = 'categories_color_check';
  end if;
end;
$$;

alter table public.categories
  drop constraint categories_color_key,
  drop constraint categories_color_check;
create type public.category_color as enum ('pink', 'green', 'blue', 'orange', 'black');
alter table public.categories
  alter column color type public.category_color using color::public.category_color;

drop index public.categories_name_lower_key;
alter table public.categories
  drop constraint categories_cat_name_display_check,
  add constraint categories_cat_name_check
    check (cat_name = btrim(cat_name) and char_length(cat_name) between 1 and 60);
drop function public.category_display_name(text);

alter table public.admin_action_logs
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
    )) not valid,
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
    ) not valid,
  drop constraint admin_action_logs_action_check,
  add constraint admin_action_logs_action_check
    check (action in (
      'member_approved', 'ambassador_approved', 'member_rejected', 'ambassador_rejected',
      'member_promoted', 'ambassador_demoted',
      'category_request_approved', 'category_request_rejected',
      'query_blog_created', 'query_blog_deleted',
      'query_topic_created', 'query_topic_deleted'
    )) not valid;

delete from public.schema_migrations where name = '0019_category_management.sql';

commit;
