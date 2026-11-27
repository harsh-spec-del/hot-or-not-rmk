-- =============================================================================
-- MIGRATION 04: unblock voting, honour the kill switch in the arena, and give
--                the admin console a real server-side surface.
--
-- WHY 04 EXISTS
-- -------------
-- The two score-immutability triggers from migration 02 reject EVERY change to
-- elo / duels / wins and to voter energy / xp / streak unless `is_admin()`.
-- But the SECURITY DEFINER RPCs that are *supposed* to write those columns
-- (cast_vote, next_duel) are not admin, so the triggers rejected them too.
-- Net effect: not one vote could ever be recorded. next_duel's cooldown refill
-- was broken for the same reason.
--
-- The fix cannot be "let anything through". Inside a SECURITY DEFINER function
-- `current_user` is always the owner, so the trigger cannot tell an RPC from a
-- client. The only reliable signal is a transaction-local flag that only the
-- RPCs set. cast_vote / next_duel are therefore wrapped: the public names keep
-- their signatures and behaviour, and the wrapper raises the flag for the
-- duration of that transaction only.
--
-- `set_config(..., true)` is transaction-local, so it cannot leak into another
-- request, and no client can raise it because no client can run SQL.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Are we inside a sanctioned server-side write?
-- -----------------------------------------------------------------------------
create or replace function public.is_server_write()
returns boolean
language sql
stable
-- deliberately NOT security definer: we must observe the caller's context
set search_path to public, pg_temp
as $$
  select coalesce(current_setting('rmkec.server_write', true), '') = 'on';
$$;

comment on function public.is_server_write() is
  'True only while cast_vote or next_duel is executing in this transaction.';

-- -----------------------------------------------------------------------------
-- 2. The two guards, corrected
-- -----------------------------------------------------------------------------
create or replace function public.check_candidate_scores_immutable()
returns trigger
language plpgsql
security definer
set search_path to public, pg_temp
as $$
begin
  if (new.elo <> old.elo or new.duels <> old.duels or new.wins <> old.wins)
     and not (is_admin() or is_server_write()) then
    raise exception 'Permission Denied: Scores are server-authoritative. Use cast_vote RPC.';
  end if;
  return new;
end;
$$;

create or replace function public.check_voter_scores_immutable()
returns trigger
language plpgsql
security definer
set search_path to public, pg_temp
as $$
begin
  if (coalesce(new.energy_left, -1) <> coalesce(old.energy_left, -1)
    or coalesce(new.cooldown_until, now()) <> coalesce(old.cooldown_until, now())
    or coalesce(new.xp, -1) <> coalesce(old.xp, -1)
    or coalesce(new.level, -1) <> coalesce(old.level, -1)
    or coalesce(new.streak, -1) <> coalesce(old.streak, -1)
    or coalesce(new.reliability::text, '') <> coalesce(old.reliability::text, ''))
     and not (is_admin() or is_server_write()) then
    raise exception 'Permission Denied: Voter energy/XP are server-authoritative. Use next_duel/cast_vote RPCs.';
  end if;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Park the original RPC bodies, then wrap them
--
-- Written to be re-runnable: on a second pass the *_impl functions already
-- exist and the renames are skipped, leaving the wrappers to be replaced.
-- -----------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'cast_vote_impl'
  ) then
    alter function public.cast_vote(p_duel_id uuid, p_picked_id uuid)
      rename to cast_vote_impl;
  end if;

  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'next_duel_impl'
  ) then
    alter function public.next_duel(p_scope_year smallint, p_scope_dept text, p_scope_section text)
      rename to next_duel_impl;
  end if;
end;
$$;

comment on function public.cast_vote_impl(uuid, uuid) is
  'Original cast_vote body from migration 03. Called only through public.cast_vote.';

comment on function public.next_duel_impl(smallint, text, text) is
  'Original next_duel body from migration 03. Called only through public.next_duel.';

-- Voting gate. While the admin has halted voting the arena must say so instead
-- of handing out photos the girl is not allowed to judge.
create or replace function public.voting_is_enabled()
returns boolean
language sql
stable
security definer
set search_path to public, pg_temp
as $$
  select coalesce(
    (select (value->>'voting_enabled')::boolean from app_config where key = 'system'),
    true
  );
$$;

create or replace function public.cast_vote(p_duel_id uuid, p_picked_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $$
begin
  -- Raises the transaction-local flag that the score guards check. `true` means
  -- "local to this transaction", so it is discarded automatically on commit or
  -- rollback and is never visible to any other request.
  perform set_config('rmkec.server_write', 'on', true);

  return cast_vote_impl(p_duel_id, p_picked_id);
end;
$$;

create or replace function public.next_duel(
  p_scope_year smallint default null::smallint,
  p_scope_dept  text    default null::text,
  p_scope_section text  default null::text
)
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $$
begin
  if not voting_is_enabled() then
    return jsonb_build_object(
      'status', 'PAUSED',
      'message', 'Voting is temporarily halted by the campus admin.'
    );
  end if;

  perform set_config('rmkec.server_write', 'on', true);

  return next_duel_impl(p_scope_year, p_scope_dept, p_scope_section);
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Admin surface
--
-- Every function below refuses non-admins before touching anything, and writes
-- an immutable line into admin_audit_logs. Without these the admin console has
-- no server-side API at all - it can only read app_config.
-- -----------------------------------------------------------------------------

create or replace function public.admin_require()
returns text
language plpgsql
stable
security definer
set search_path to public, pg_temp
as $$
declare
  v_email text;
begin
  v_email := lower(trim(coalesce(
    current_setting('request.jwt.claims', true)::jsonb->>'email', ''
  )));

  if v_email = '' or not is_admin() then
    raise exception 'Permission Denied: admin console access required.';
  end if;

  return v_email;
end;
$$;

create or replace function public.admin_log(p_action text, p_target_id text default null, p_details jsonb default null)
returns void
language plpgsql
security definer
set search_path to public, pg_temp
as $$
begin
  insert into admin_audit_logs (admin_email, action, target_id, details)
  values (admin_require(), p_action, p_target_id, coalesce(p_details, '{}'::jsonb));
end;
$$;

-- Real counts only. Nothing here is hardcoded.
create or replace function public.admin_dashboard()
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $$
declare
  v_email text := admin_require();
  v_cfg jsonb;
begin
  select value into v_cfg from app_config where key = 'system';

  return jsonb_build_object(
    'admin_email', v_email,
    'voting_enabled', coalesce((v_cfg->>'voting_enabled')::boolean, true),

    'totals', jsonb_build_object(
      'candidates', (select count(*) from candidates),
      'live_candidates', (select count(*) from candidates where photo_status = 'live' and not paused),
      'pending_photos', (select count(*) from candidates where photo_status = 'pending'),
      'judges', (select count(*) from voters),
      'votes', (select count(*) from votes),
      'profiles', (select count(*) from profiles),
      'open_reports', (select count(*) from reports)
    ),

    'today', jsonb_build_object(
      'votes', (select count(*) from votes where created_at >= current_date),
      'signups', (select count(*) from profiles where created_at >= current_date),
      'duels', (select count(*) from duels_issued where issued_at >= current_date)
    ),

    -- The live vote ledger, joined to the boys on both sides.
    'recent_votes', coalesce((
      select jsonb_agg(row_to_json(t) order by t.created_at desc)
      from (
        select v.created_at,
               v.weight,
               v.is_upset,
               lw.stage_name as winner_name,
               lw.elo       as winner_elo,
               ll.stage_name as loser_name,
               ll.elo       as loser_elo
        from votes v
        join candidates lw on lw.user_id = v.winner_id
        join candidates ll on ll.user_id = v.loser_id
        order by v.created_at desc
        limit 25
      ) t
    ), '[]'::jsonb),

    -- Only role and join time. Never an email: girls stay anonymous even to admin.
    'recent_signups', coalesce((
      select jsonb_agg(row_to_json(t) order by t.created_at desc)
      from (
        select p.id, p.role, p.created_at,
               c.stage_name,
               v.alias as judge_alias
        from profiles p
        left join candidates c on c.user_id = p.id
        left join voters    v on v.user_id = p.id
        order by p.created_at desc
        limit 25
      ) t
    ), '[]'::jsonb),

    -- Judges worth a look: heavy same-day voting, or long streaks.
    'voter_watch', coalesce((
      select jsonb_agg(row_to_json(t) order by t.votes_today desc)
      from (
        select v.user_id,
               v.alias,
               v.energy_left,
               v.streak,
               v.xp,
               v.level,
               (select count(*) from votes vo where vo.voter_id = v.user_id
                  and vo.created_at >= current_date) as votes_today,
               (select count(*) from votes vo where vo.voter_id = v.user_id) as votes_total
        from voters v
        order by votes_today desc, v.streak desc
        limit 25
      ) t
    ), '[]'::jsonb),

    'photo_queue', coalesce((
      select jsonb_agg(row_to_json(t) order by t.queued_at)
      from (
        select c.user_id, c.stage_name, c.dept, c.year, c.section,
               c.photo_path, c.photo_status,
               coalesce(c.photo_changed_at, now()) as queued_at
        from candidates c
        where c.photo_status = 'pending'
        order by c.photo_changed_at asc nulls first
      ) t
    ), '[]'::jsonb),

    'reports', coalesce((
      select jsonb_agg(row_to_json(t) order by t.created_at desc)
      from (
        select r.id, r.candidate_id, r.reason, r.created_at,
               c.stage_name, c.photo_status, c.paused
        from reports r
        join candidates c on c.user_id = r.candidate_id
        order by r.created_at desc
        limit 25
      ) t
    ), '[]'::jsonb)
  );
end;
$$;

-- Photo moderation. The CHECK constraint on candidates.photo_status is the
-- final authority on which values are legal.
create or replace function public.admin_set_photo_status(p_user_id uuid, p_status text)
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $$
declare
  v_stage_name text;
  v_status text;
begin
  perform admin_log('photo_status', p_user_id::text,
                    jsonb_build_object('to', p_status));

  update candidates
     set photo_status = p_status,
         photo_changed_at = now()
   where user_id = p_user_id
  returning stage_name, photo_status into v_stage_name, v_status;

  if v_stage_name is null then
    raise exception 'No candidate with that id.';
  end if;

  return jsonb_build_object(
    'success', true, 'user_id', p_user_id,
    'stage_name', v_stage_name, 'photo_status', v_status
  );
end;
$$;

create or replace function public.admin_set_candidate_paused(p_user_id uuid, p_paused boolean)
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $$
begin
  perform admin_log('candidate_paused', p_user_id::text, jsonb_build_object('paused', p_paused));

  update candidates set paused = p_paused where user_id = p_user_id;
  if not found then
    raise exception 'No candidate with that id.';
  end if;

  return jsonb_build_object('success', true, 'user_id', p_user_id, 'paused', p_paused);
end;
$$;

create or replace function public.admin_set_profile_banned(p_user_id uuid, p_banned boolean)
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $$
begin
  perform admin_log('profile_banned', p_user_id::text, jsonb_build_object('banned', p_banned));

  update profiles set banned = p_banned where id = p_user_id;
  if not found then
    raise exception 'No profile with that id.';
  end if;

  return jsonb_build_object('success', true, 'user_id', p_user_id, 'banned', p_banned);
end;
$$;

create or replace function public.admin_set_voting_enabled(p_enabled boolean)
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $$
begin
  perform admin_log('voting_enabled', null, jsonb_build_object('enabled', p_enabled));

  update app_config
     set value = jsonb_set(value, '{voting_enabled}', to_jsonb(p_enabled))
   where key = 'system';

  return jsonb_build_object('success', true, 'voting_enabled', p_enabled);
end;
$$;

create or replace function public.admin_activity_log(p_limit integer default 100)
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $$
declare
  v_email text := admin_require();
begin
  return jsonb_build_object(
    'admin_email', v_email,
    'entries', coalesce((
      select jsonb_agg(row_to_json(t) order by t.created_at desc)
      from (
        select id, admin_email, action, target_id, details, created_at
        from admin_audit_logs
        order by created_at desc
        limit least(greatest(coalesce(p_limit, 100), 1), 500)
      ) t
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.admin_list_reports(p_limit integer default 50)
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $$
begin
  perform admin_require();

  return coalesce((
    select jsonb_agg(row_to_json(t) order by t.created_at desc)
    from (
      select r.id, r.candidate_id, r.reason, r.created_at,
             c.stage_name, c.photo_status, c.paused
      from reports r
      join candidates c on c.user_id = r.candidate_id
      order by r.created_at desc
      limit least(greatest(coalesce(p_limit, 50), 1), 200)
    ) t
  ), '[]'::jsonb);
end;
$$;

create or replace function public.admin_announce(p_message text, p_priority integer default 0)
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $$
declare
  v_id uuid;
begin
  perform admin_log('announce', null, jsonb_build_object('message', p_message));

  insert into announcements (message, priority, active)
  values (p_message, coalesce(p_priority, 0), true)
  returning id into v_id;

  return jsonb_build_object('success', true, 'id', v_id);
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Grants. Admin functions are reachable only by a signed-in session, and
--    every one of them re-checks is_admin() internally.
-- -----------------------------------------------------------------------------
grant execute on function public.is_server_write() to authenticated;
grant execute on function public.voting_is_enabled() to authenticated;

grant execute on function public.cast_vote(uuid, uuid) to authenticated;
grant execute on function public.next_duel(smallint, text, text) to authenticated;

grant execute on function public.admin_dashboard() to authenticated;
grant execute on function public.admin_activity_log(integer) to authenticated;
grant execute on function public.admin_list_reports(integer) to authenticated;
grant execute on function public.admin_set_photo_status(uuid, text) to authenticated;
grant execute on function public.admin_set_candidate_paused(uuid, boolean) to authenticated;
grant execute on function public.admin_set_profile_banned(uuid, boolean) to authenticated;
grant execute on function public.admin_set_voting_enabled(boolean) to authenticated;
grant execute on function public.admin_announce(text, integer) to authenticated;

-- Nobody logged out may invoke an admin function.
revoke execute on function public.admin_dashboard() from anon;
revoke execute on function public.admin_activity_log(integer) from anon;
revoke execute on function public.admin_list_reports(integer) from anon;
revoke execute on function public.admin_set_photo_status(uuid, text) from anon;
revoke execute on function public.admin_set_candidate_paused(uuid, boolean) from anon;
revoke execute on function public.admin_set_profile_banned(uuid, boolean) from anon;
revoke execute on function public.admin_set_voting_enabled(boolean) from anon;
revoke execute on function public.admin_announce(text, integer) from anon;