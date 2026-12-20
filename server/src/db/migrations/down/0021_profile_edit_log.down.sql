-- Reverts 0021_profile_edit_log.sql. Run by hand (Supabase SQL Editor) only after the backend
-- that needs it has been rolled back to the previous release.
--
-- Profile-edit entries stay (the log is append-only); the previous checks come back NOT VALID,
-- enforced for new rows only.

begin;

alter table public.admin_action_logs
  drop constraint admin_action_logs_profile_self_check,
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
      or (action in ('category_created', 'category_renamed', 'category_recoloured')
          and target_type = 'category')
    ) not valid,
  drop constraint admin_action_logs_action_check,
  add constraint admin_action_logs_action_check
    check (action in (
      'member_approved', 'ambassador_approved', 'member_rejected', 'ambassador_rejected',
      'member_promoted', 'ambassador_demoted',
      'category_request_approved', 'category_request_rejected',
      'query_blog_created', 'query_blog_deleted',
      'query_topic_created', 'query_topic_deleted',
      'category_created', 'category_renamed', 'category_recoloured'
    )) not valid;

delete from public.schema_migrations where name = '0021_profile_edit_log.sql';

commit;
