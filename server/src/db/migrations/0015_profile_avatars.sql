-- 0015_profile_avatars.sql
-- Profile photos, stored in Cloudflare R2 (lib/avatarStorage.ts). The database keeps only the
-- object's key; the public URL is built from R2_PUBLIC_BASE_URL in one place, so moving the
-- bucket behind a custom domain is a configuration change. Each upload gets a new random key
-- (avatars/<user id>/<uuid>.webp), served with an immutable cache header; the old object is
-- deleted after the key changes. Additive: existing users have no key (initials are shown).
-- users.avatar_url (0001) was never written by the API and is left as it is.
-- Reverted by down/0015_profile_avatars.down.sql.

alter table public.users
  add column avatar_key text,
  -- A key always lives under the owner's own prefix, so one user's row can never point at
  -- another user's photo.
  add constraint users_avatar_key_check
    check (avatar_key ~ ('^avatars/' || user_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$'));

-- No index: the key is only ever read with its user's row.
