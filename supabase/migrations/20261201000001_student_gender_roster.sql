-- =============================================================================
-- Gender/role consistency
--
-- A student's role is not a free choice: a boy must enter as a boy and a girl as
-- a girl. The roster below is populated from the college list
-- (student_list_with_gender_and_email.xlsx) by `npm run db:roster`.
--
-- The roster data is deliberately NOT in this migration: the repository is
-- public and the file holds 164 students' addresses and genders. Only the
-- rules live here; the rows are loaded locally from `supabase/roster.local.json`.
--
-- Enforcement points:
--   * tr_profiles_roster_gender  - the real gate, on every profile insert or
--     role change, whatever client made the request.
--   * my_expected_role()         - lets the signed-in caller learn their own
--     expected role so the UI can say "Don't fuck around you are a boy/girl"
--     before a profile is created. It never reveals anyone else's row.
--
-- Emails absent from the roster are allowed through: the sheet is partial, and
-- locking out an unlisted student would be worse than missing an edge case.
-- Populate those rows and the gate starts applying to them too.
-- =============================================================================

create table if not exists public.student_roster (
  email      text primary key,
  gender     text not null check (gender in ('boy', 'girl')),
  updated_at timestamptz not null default now()
);

comment on table public.student_roster is
  'College roster: canonical email -> true role. Personal data; loaded locally, never committed.';

alter table public.student_roster enable row level security;
revoke all on table public.student_roster from anon, authenticated;

-- -----------------------------------------------------------------------------
-- The gate
-- -----------------------------------------------------------------------------
create or replace function public.enforce_roster_gender()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  expected text;
begin
  select gender into expected
  from public.student_roster
  where email = lower(trim(coalesce(new.email_canonical, '')));

  if expected is not null and expected <> new.role then
    raise exception 'Don''t fuck around you are a %', expected;
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_roster_gender() from public;

drop trigger if exists tr_profiles_roster_gender on public.profiles;
create trigger tr_profiles_roster_gender
  before insert or update of role on public.profiles
  for each row
  execute function public.enforce_roster_gender();

-- -----------------------------------------------------------------------------
-- The caller's own expected role (never anyone else's)
-- -----------------------------------------------------------------------------
create or replace function public.my_expected_role()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select r.gender
  from public.student_roster r
  where r.email = lower(coalesce(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'email',
    ''
  ))
  limit 1;
$$;

revoke all on function public.my_expected_role() from public, anon;
grant execute on function public.my_expected_role() to authenticated;

comment on function public.my_expected_role() is
  'Returns the caller''s roster role, or NULL when the caller is not on the roster.';
