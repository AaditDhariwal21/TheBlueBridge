-- Reverts 0015_profile_avatars.sql. Run by hand (Supabase SQL Editor) only after the code that
-- needs it is rolled back, and after the down scripts of any later migrations.
-- WARNING: this forgets every profile photo's key. The objects stay in the R2 bucket (delete
-- the avatars/ prefix there by hand if they should go too).

begin;

alter table public.users
  drop constraint users_avatar_key_check,
  drop column avatar_key;

delete from public.schema_migrations where name = '0015_profile_avatars.sql';

commit;
