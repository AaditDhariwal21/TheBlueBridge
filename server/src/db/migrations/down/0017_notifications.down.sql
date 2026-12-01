-- Reverts 0017_notifications.sql. Run by hand (Supabase SQL Editor) only after the code that
-- needs it is rolled back. The pg_cron extension itself is left installed.
-- WARNING: this deletes every notification, read or not.

begin;

do $$
begin
  -- Nested, so cron.job is only looked up where pg_cron is installed.
  if to_regclass('cron.job') is not null then
    if exists (select 1 from cron.job where jobname = 'purge-read-notifications') then
      perform cron.unschedule('purge-read-notifications');
    end if;
  end if;
end;
$$;

drop function public.purge_read_notifications(interval, integer, integer);
drop index public.user_categories_cat_idx;
drop table public.notifications;

delete from public.schema_migrations where name = '0017_notifications.sql';

commit;
