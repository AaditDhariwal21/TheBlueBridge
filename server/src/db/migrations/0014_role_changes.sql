-- 0014_role_changes.sql
-- Admins promote an approved member to ambassador (with 1 to 3 categories and the hours a week
-- she offers) and demote an ambassador back to member (categories and hours cleared). Each
-- change and its log entry are written in one transaction by the API
-- (features/members/members.service.ts). Additive only: existing log entries are unchanged.
-- Reverted by down/0014_role_changes.down.sql.
--
-- The log entry of a role change keeps what changed in `details`, a snapshot like
-- target_label (names and labels as they were, so the entry stays readable after a category
-- is renamed or an hours option relabelled):
--   { "fromRole": "member", "toRole": "ambassador",
--     "categories": [{ "id": "…", "name": "Tech" }],       -- given (promotion) or removed (demotion)
--     "weeklyHours": { "code": "3_5", "label": "3–5 hours" } | null }
-- The optional note the admin writes goes in `reason`, like approval notes; the member sees
-- the note of her latest role change on her own account (GET /api/me).

alter table public.admin_action_logs
  add column details jsonb,
  drop constraint admin_action_logs_action_check,
  add constraint admin_action_logs_action_check
    check (action in (
      'member_approved', 'ambassador_approved', 'member_rejected', 'ambassador_rejected',
      'member_promoted', 'ambassador_demoted',
      'query_blog_created', 'query_blog_deleted'
    )),
  drop constraint admin_action_logs_target_type_check,
  add constraint admin_action_logs_target_type_check
    check (
      (action in (
        'member_approved', 'ambassador_approved', 'member_rejected', 'ambassador_rejected',
        'member_promoted', 'ambassador_demoted'
      ) and target_type = 'user')
      or (action in ('query_blog_created', 'query_blog_deleted') and target_type = 'blog')
    ),
  -- Role changes always say what changed; no other action carries details. coalesce, because
  -- a check that evaluates to NULL (missing keys) would otherwise pass.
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
    ));

-- No new index: a member's latest role change is read with admin_action_logs_target_idx (22),
-- which already orders her entries newest first (see docs/DATABASE.md).
