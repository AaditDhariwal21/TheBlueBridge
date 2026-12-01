-- Reverts 0014_role_changes.sql. Run by hand (Supabase SQL Editor) only after the code that
-- needs it is rolled back, and after the down scripts of any later migrations.
-- The log is append-only, so logged role changes stay: the old checks come back NOT VALID
-- (enforced for new rows, not for the role changes already recorded).
-- WARNING: this deletes the details (roles, categories, hours) of every logged role change;
-- the entries themselves, with their notes, stay.

begin;

alter table public.admin_action_logs
  drop constraint admin_action_logs_details_check,
  drop column details,
  drop constraint admin_action_logs_target_type_check,
  add constraint admin_action_logs_target_type_check
    check (
      (action in ('member_approved', 'ambassador_approved', 'member_rejected', 'ambassador_rejected')
        and target_type = 'user')
      or (action in ('query_blog_created', 'query_blog_deleted') and target_type = 'blog')
    ) not valid,
  drop constraint admin_action_logs_action_check,
  add constraint admin_action_logs_action_check
    check (action in (
      'member_approved', 'ambassador_approved', 'member_rejected', 'ambassador_rejected',
      'query_blog_created', 'query_blog_deleted'
    )) not valid;

delete from public.schema_migrations where name = '0014_role_changes.sql';

commit;
