-- =============================================================================
-- Widen the cohort lock to 25CS314
--
-- The college list includes roll 314, so the block is now 000..314. Only the
-- upper bound and the wording change; every other rule from
-- 20261130000001_email_range_lock.sql still stands:
--
--   * real signups (session_user supabase_auth_admin) take the range check;
--   * direct SQL provisioning (session_user postgres) is exempt so the admin
--     bootstrap and audit fixtures keep working;
--   * 25CS000 is a valid roll and is allowed to exist.
-- =============================================================================

create or replace function public.check_rmkec_email_domain()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  clean_email text;
  local_part  text;
  domain_part text;
  serial      integer;
  range_error constant text :=
    'Don''t fuck around: only 25CS000-25CS314 @rmkec.ac.in accounts are allowed.';
begin
  clean_email := lower(trim(coalesce(new.email, '')));

  if clean_email = '' then
    raise exception 'Access Denied: An email address is required.';
  end if;

  if clean_email not like '%@rmkec.ac.in' then
    raise exception 'Access Denied: Only @rmkec.ac.in emails can register.';
  end if;

  local_part  := split_part(clean_email, '@', 1);
  domain_part := split_part(clean_email, '@', 2);

  if domain_part <> 'rmkec.ac.in' then
    raise exception 'Access Denied: Domain must be exactly rmkec.ac.in.';
  end if;

  if position('+' in local_part) > 0 then
    raise exception 'Access Denied: Email alias (+) is strictly disallowed.';
  end if;

  if session_user not in ('postgres', 'supabase_admin') then
    if local_part !~ '^25cs[0-9]{3}$' then
      raise exception '%', range_error;
    end if;

    serial := right(local_part, 3)::integer;
    if serial < 0 or serial > 314 then
      raise exception '%', range_error;
    end if;
  end if;

  new.email := clean_email;
  return new;
end;
$$;

comment on function public.check_rmkec_email_domain() is
  'Locks student signups to 25CS000-25CS314 @rmkec.ac.in. Direct SQL provisioning (session_user postgres) is exempt.';
