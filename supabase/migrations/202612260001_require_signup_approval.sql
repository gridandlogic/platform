begin;

-- The existing auth.users trigger creates a profile without specifying is_active.
-- The new default applies to email and Google accounts created after this migration.
alter table public.profiles
  alter column is_active set default false;

commit;
