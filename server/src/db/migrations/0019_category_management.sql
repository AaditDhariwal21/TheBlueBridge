-- 0019_category_management.sql
-- Admins add categories and rename or recolour them (never delete; categories stay restricted
-- while in use, 0001). The rules every category name and colour follow, everywhere:
--
--   * a name is stored in one display form: trimmed, single spaces, each word with its first
--     letter capitalised and the rest in lower case (public.category_display_name, the same rule
--     as shared/categories.ts normalizeCategoryName), 2 to 30 characters;
--   * names are unique ignoring case ("Health" and "health" are one category);
--   * the colour is one of a fixed palette of ten (shared/categories.ts CATEGORY_COLORS), and
--     no two categories share one.
--
-- The colour becomes text with a check constraint instead of the enum public.category_color
-- (0005): the palette can then grow by replacing one constraint, and nothing else changes for
-- the API, which reads and writes it as text either way. The five existing colours are the
-- first five of the palette, so no category changes colour.
--
-- Safe on a live database: categories are a handful of rows. Existing names are normalized in
-- place (ids never change, so everything that references a category follows). If two existing
-- names normalize to the same name, or two categories share a colour, this migration stops with
-- an explanation and changes nothing: fix the rows by hand, then run it again.
--
-- Also: the admin action log learns the category actions (created, renamed, recoloured).
-- Reverted by down/0019_category_management.down.sql.

-- ------------------------------------------------------------------- names
create function public.category_display_name(name text) returns text
language sql
immutable
strict
parallel safe
set search_path = ''
as $$
  select coalesce(
    string_agg(upper(left(word, 1)) || lower(substr(word, 2)), ' ' order by position),
    ''
  )
  from regexp_split_to_table(name, '\s+') with ordinality as words(word, position)
  where word <> '';
$$;
revoke all on function public.category_display_name(text) from public, anon, authenticated;

do $$
declare
  clash text;
begin
  select string_agg(format('%L', cat_name), ', ') into clash
  from (
    select c.cat_name
    from public.categories c
    where exists (
      select 1 from public.categories o
      where o.cat_id <> c.cat_id
        and lower(public.category_display_name(o.cat_name))
          = lower(public.category_display_name(c.cat_name))
    )
  ) duplicates;
  if clash is not null then
    raise exception 'categories % have the same name once normalized; rename one first', clash
      using errcode = 'unique_violation', constraint = 'categories_name_lower_key';
  end if;

  select string_agg(format('%L', cat_name), ', ') into clash
  from (
    select c.cat_name
    from public.categories c
    where exists (
      select 1 from public.categories o where o.cat_id <> c.cat_id and o.color = c.color
    )
  ) shared;
  if clash is not null then
    raise exception 'categories % share a colour; give each its own first', clash
      using errcode = 'unique_violation', constraint = 'categories_color_key';
  end if;

  select string_agg(format('%L', cat_name), ', ') into clash
  from public.categories
  where char_length(public.category_display_name(cat_name)) not between 2 and 30;
  if clash is not null then
    raise exception 'categories % need a name of 2 to 30 characters; rename them first', clash
      using errcode = 'check_violation', constraint = 'categories_cat_name_display_check';
  end if;
end;
$$;

update public.categories
set cat_name = public.category_display_name(cat_name)
where cat_name is distinct from public.category_display_name(cat_name);

alter table public.categories
  drop constraint categories_cat_name_check,
  add constraint categories_cat_name_display_check
    check (
      cat_name = public.category_display_name(cat_name)
      and char_length(cat_name) between 2 and 30
    );

-- 46. Names are unique ignoring case: the rule itself, and the lookup the API makes before
--     creating or renaming a category (categories.repository.ts, findCategoryByName).
--     categories_cat_name_key (exact name, 0001) stays: the seed's ON CONFLICT names it.
create unique index categories_name_lower_key on public.categories (lower(cat_name));

-- ----------------------------------------------------------------- colours
alter table public.categories
  alter column color type text using color::text;
drop type public.category_color;

alter table public.categories
  add constraint categories_color_check
    check (color in (
      'pink', 'green', 'blue', 'orange', 'black',
      'purple', 'teal', 'yellow', 'red', 'brown'
    )),
  -- One category per colour. Its unique index is never read by a query.
  add constraint categories_color_key unique (color);

-- -------------------------------------------------------- admin action log
-- New actions target a category (target_type 'category', target_label its name after the
-- action). A rename keeps the names before and after in `details`, a recolour the colours.
alter table public.admin_action_logs
  drop constraint admin_action_logs_action_check,
  add constraint admin_action_logs_action_check
    check (action in (
      'member_approved', 'ambassador_approved', 'member_rejected', 'ambassador_rejected',
      'member_promoted', 'ambassador_demoted',
      'category_request_approved', 'category_request_rejected',
      'query_blog_created', 'query_blog_deleted',
      'query_topic_created', 'query_topic_deleted',
      'category_created', 'category_renamed', 'category_recoloured'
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
      or (action in ('query_topic_created', 'query_topic_deleted') and target_type = 'query_topic')
      or (action in ('category_created', 'category_renamed', 'category_recoloured')
          and target_type = 'category')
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
        when 'category_created' then
          jsonb_typeof(details -> 'color') = 'string'
        when 'category_renamed' then
          jsonb_typeof(details -> 'from') = 'string'
          and jsonb_typeof(details -> 'to') = 'string'
        when 'category_recoloured' then
          jsonb_typeof(details -> 'from') = 'string'
          and jsonb_typeof(details -> 'to') = 'string'
        else details is null
      end,
      false
    ));
