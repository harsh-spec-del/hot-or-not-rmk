-- =============================================================================
-- Cohort lock: only 25CS000 .. 25CS310 may register
--
-- The owner wants the roll-call consistent for this launch: one department, one
-- batch, one contiguous block of roll numbers. Any address outside that block is
-- rejected with a blunt message, because a friendly one invites retries.
--
-- Where the check lives matters:
--
--   * The trigger on auth.users is the real gate. GoTrue signs students up as
--     `session_user = supabase_auth_admin`, so every genuine signup takes the
--     range check, no matter what the client sends.
--   * Migrations, the reserved admin bootstrap and the audit harness connect as
--     `postgres`. They skip the range check so the console account and the test
--     fixtures can still be provisioned. A student cannot reach that path.
--   * The domain, '+' alias and canonicalisation rules are unchanged.
--
-- Changing the block later means writing a new migration, not editing this one.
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
    'Don''t fuck around: only 25CS000-25CS310 @rmkec.ac.in accounts are allowed.';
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

  -- Trusted provisioning path only (see the header note).
  if session_user not in ('postgres', 'supabase_admin') then
    if local_part !~ '^25cs[0-9]{3}$' then
      raise exception '%', range_error;
    end if;

    serial := right(local_part, 3)::integer;
    if serial < 0 or serial > 310 then
      raise exception '%', range_error;
    end if;
  end if;

  new.email := clean_email;
  return new;
end;
$$;

comment on function public.check_rmkec_email_domain() is
  'Locks student signups to 25CS000-25CS310 @rmkec.ac.in. Direct SQL provisioning (session_user postgres) is exempt.';
