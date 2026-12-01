-- Reverts 0016_category_change_requests.sql. Run by hand (Supabase SQL Editor) only after the
-- code that needs it is rolled back, and after the down scripts of any later migrations
-- (0017's notifications reference these requests).
-- The log is append-only, so logged decisions stay: the old checks come back NOT VALID
-- (enforced for new rows, not for the decisions already recorded).
-- WARNING: this deletes every category change request, waiting or decided. Categories already
-- given by an approval stay with their ambassadors.

begin;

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
        else details is null
      end,
      false
    )) not valid,
  drop constraint admin_action_logs_target_type_check,
  add constraint admin_action_logs_target_type_check
    check (
      (action in (
        'member_approved', 'ambassador_approved', 'member_rejected', 'ambassador_rejected',
        'member_promoted', 'ambassador_demoted'
      ) and target_type = 'user')
      or (action in ('query_blog_created', 'query_blog_deleted') and target_type = 'blog')
    ) not valid,
  drop constraint admin_action_logs_action_check,
  add constraint admin_action_logs_action_check
    check (action in (
      'member_approved', 'ambassador_approved', 'member_rejected', 'ambassador_rejected',
      'member_promoted', 'ambassador_demoted',
      'query_blog_created', 'query_blog_deleted'
    )) not valid;

drop table public.category_change_request_categories;
drop table public.category_change_requests;

drop function public.check_category_request_size_for_link();
drop function public.check_category_request_size_for_request();
drop function public.assert_category_request_size(uuid);
drop function public.enforce_category_request_final();
drop function public.enforce_category_request_owner();

delete from public.schema_migrations where name = '0016_category_change_requests.sql';

commit;
