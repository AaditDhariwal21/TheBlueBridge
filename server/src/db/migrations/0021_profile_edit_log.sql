-- 0021_profile_edit_log.sql
-- Approved members, ambassadors and admins edit their own profile without approval; each save
-- that changes something is recorded in the activity log as "<name> edited their profile",
-- without saying which fields changed or what they were.
--
-- The log so far recorded only admins' actions. This entry's actor is the person who edited
-- (admin_action_logs.admin_id holds the actor, whatever their role) and its target is that
-- same person: profile_edited entries are always about oneself
-- (admin_action_logs_profile_self_check). Still append-only (0007); no new column.
--
-- Additive: replaces the log's checks to allow the new action. Safe on a live database.
-- Reverted by down/0021_profile_edit_log.down.sql.

alter table public.admin_action_logs
  drop constraint admin_action_logs_action_check,
  add constraint admin_action_logs_action_check
    check (action in (
      'member_approved', 'ambassador_approved', 'member_rejected', 'ambassador_rejected',
      'member_promoted', 'ambassador_demoted',
      'category_request_approved', 'category_request_rejected',
      'query_blog_created', 'query_blog_deleted',
      'query_topic_created', 'query_topic_deleted',
      'category_created', 'category_renamed', 'category_recoloured',
      'profile_edited'
    )),
  drop constraint admin_action_logs_target_type_check,
  add constraint admin_action_logs_target_type_check
    check (
      (action in (
        'member_approved', 'ambassador_approved', 'member_rejected', 'ambassador_rejected',
        'member_promoted', 'ambassador_demoted',
        'category_request_approved', 'category_request_rejected',
        'profile_edited'
      ) and target_type = 'user')
      or (action in ('query_blog_created', 'query_blog_deleted') and target_type = 'blog')
      or (action in ('query_topic_created', 'query_topic_deleted') and target_type = 'query_topic')
      or (action in ('category_created', 'category_renamed', 'category_recoloured')
          and target_type = 'category')
    ),
  -- No reason and no details: nothing about what changed is kept.
  add constraint admin_action_logs_profile_self_check
    check (
      action <> 'profile_edited'
      or (target_id = admin_id and reason is null and details is null)
    );
