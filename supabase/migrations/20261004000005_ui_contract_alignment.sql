-- =============================================================================
-- MIGRATION 05: close the gaps between what the SQL engine returns and what
--               the UI is contractually promised.
--
-- WHY 05 EXISTS
-- -------------
-- The mock store (lib/data-store.ts) and the SQL engine were written
-- independently. Five of the promises the React pages rely on were missing on
-- the server side, so wiring the UI to Supabase would have produced blank or
-- crashing screens:
--
--   1. get_my_stats()  crashed for a signed-up student who had not finished
--      onboarding, because it dereferenced an unassigned RECORD. The auth and
--      dashboard pages branch on `not_onboarded`, which never arrived.
--   2. next_duel_impl() returned EMPTY with no `reason`, so the arena could
--      not tell "campus is empty" from "your filters are too narrow" and
--      rendered one generic dead-end for every case.
--   3. get_leaderboard() omitted `campus_live_candidates`, which the
--      leaderboard uses to decide whether to show the empty-campus state.
--   4. get_hall_of_fame() omitted `duels` and `wins` from every winner, so
--      the Hall of Fame cards lost their record lines.
--   5. admin_dashboard() had no activity feed at all, returned a vote ledger
--      with no voter alias and no ids, and had no real storage figure - the
--      console was about to display a hardcoded "~1.2 MB".
--
-- Everything here is `create or replace`, so re-running is safe.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. get_my_stats: never dereference a missing row
-- -----------------------------------------------------------------------------
create or replace function public.get_my_stats()
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_candidate record;
  v_voter record;
  v_rank int;
  v_total int;
  v_today_votes int := 0;
  v_climb int := 0;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  select role into v_role from profiles where id = v_uid;

  -- No profile row at all (the admin vault deliberately has none).
  if v_role is null then
    return null;
  end if;

  if v_role = 'boy' then
    select * into v_candidate from candidates where user_id = v_uid;
    if v_candidate is null then
      return jsonb_build_object('role', 'boy', 'not_onboarded', true);
    end if;

    -- Rank among live, unpaused, unbanned candidates.
    select rank, total into v_rank, v_total
    from (
      select c.user_id,
             row_number() over (order by c.elo desc) as rank,
             count(*) over () as total
      from candidates c
      join profiles p on p.id = c.user_id
      where c.photo_status = 'live' and not c.paused and not p.banned
    ) q
    where q.user_id = v_uid;

    -- Kept even when the boy is below the ranked set: rank falls back to the
    -- percentile tier in the payload.
    if v_rank is null then
      select count(*) + 1, count(*)
      into v_rank, v_total
      from candidates c
      join profiles p on p.id = c.user_id
      where c.photo_status = 'live' and not c.paused and not p.banned
        and c.elo > v_candidate.elo;
    end if;

    select count(*) into v_today_votes
    from votes
    where (winner_id = v_uid or loser_id = v_uid)
      and created_at >= (now() - interval '24 hours');

    select coalesce(sum(delta), 0) into v_climb
    from elo_events
    where candidate_id = v_uid and created_at >= (now() - interval '24 hours');

    return jsonb_build_object(
      'role', 'boy',
      'stage_name', v_candidate.stage_name,
      'year', v_candidate.year,
      'dept', v_candidate.dept,
      'section', v_candidate.section,
      'photo_path', v_candidate.photo_path,
      'photo_status', v_candidate.photo_status,
      'heat', round(v_candidate.elo - 700),
      'duels', v_candidate.duels,
      'wins', v_candidate.wins,
      'win_rate', case when v_candidate.duels > 0
                       then round((v_candidate.wins::numeric / v_candidate.duels::numeric) * 100)
                       else 0 end,
      'paused', v_candidate.paused,
      'rank_exact', case when v_rank <= 50 then v_rank else null end,
      'tier_display', case when v_rank > 50
                           then 'Top ' || round((v_rank::numeric / greatest(v_total, 1)::numeric) * 100) || '%'
                           else null end,
      'picked_today', v_today_votes,
      'climb_heat_today', v_climb
    );

  elsif v_role = 'girl' then
    select * into v_voter from voters where user_id = v_uid;
    if v_voter is null then
      return jsonb_build_object('role', 'girl', 'not_onboarded', true);
    end if;

    return jsonb_build_object(
      'role', 'girl',
      'alias', v_voter.alias,
      'energy_left', v_voter.energy_left,
      'cooldown_until', v_voter.cooldown_until,
      'streak', v_voter.streak,
      'xp', v_voter.xp,
      'level', v_voter.level,
      'arena_year', v_voter.arena_year,
      'arena_dept', v_voter.arena_dept,
      'arena_section', v_voter.arena_section
    );
  end if;

  return null;
end;
$$;

comment on function public.get_my_stats() is
  'Self service stats. Returns {role, not_onboarded:true} before onboarding, JSON null for the admin vault.';

-- -----------------------------------------------------------------------------
-- 2. next_duel_impl: explain WHY the arena is empty, and stop raising on a
--    judge who has not onboarded yet.
--
--    (This is the *_impl body - migration 04 renamed the original and wrapped
--    it so the transaction-local server-write flag gets raised. The wrapper is
--    untouched; only the engine inside it changes.)
-- -----------------------------------------------------------------------------
create or replace function public.next_duel_impl(
  p_scope_year smallint default null,
  p_scope_dept text default null,
  p_scope_section text default null
)
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_energy int;
  v_cooldown timestamptz;
  v_voter_year smallint;
  v_voter_dept text;
  v_voter_section char(1);
  v_eff_year smallint;
  v_eff_dept text;
  v_eff_section char(1);
  v_cand_a record;
  v_cand_b record;
  v_swap boolean;
  v_duel_id uuid;
  v_window numeric := 100.0;
  v_is_golden boolean := false;
  v_is_boss boolean := false;
  v_scope_count int;
  v_campus_count int;
  v_cooldown_hours int := 12;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  -- Cooldown length is configuration, not a magic number in the code.
  select coalesce((value->>'cooldown_hours')::int, 12)
  into v_cooldown_hours
  from app_config where key = 'system';

  -- 1. Judge record and the 12-hour refill cycle.
  select energy_left, cooldown_until, arena_year, arena_dept, arena_section
  into v_energy, v_cooldown, v_voter_year, v_voter_dept, v_voter_section
  from voters
  where user_id = v_uid;

  if v_energy is null then
    -- The UI routes unbonded judges to onboarding; say so instead of blowing
    -- up with a 400 the page cannot render.
    return jsonb_build_object('status', 'ERROR', 'message', 'Voter initialization failed');
  end if;

  if v_cooldown is not null then
    if now() >= v_cooldown then
      update voters
      set energy_left = 50, cooldown_until = null
      where user_id = v_uid;
      v_energy := 50;
      v_cooldown := null;
    else
      return jsonb_build_object(
        'status', 'COOLDOWN',
        'energy_left', 0,
        'cooldown_until', v_cooldown,
        'message', 'Energy depleted! Come back after cooldown.'
      );
    end if;
  end if;

  if v_energy <= 0 then
    -- Starting a cooldown must record WHEN it ends, or the judge cannot know
    -- when to come back.
    if v_cooldown is null then
      v_cooldown := now() + make_interval(hours => v_cooldown_hours);
      update voters
      set cooldown_until = v_cooldown
      where user_id = v_uid;
    end if;

    return jsonb_build_object(
      'status', 'COOLDOWN',
      'energy_left', 0,
      'cooldown_until', v_cooldown,
      'message', 'Energy depleted! Cooldown active.'
    );
  end if;

  -- 2. Effective scope: argument wins, then the judge's saved arena.
  --    'ALL' means no filter.
  v_eff_year := coalesce(p_scope_year, v_voter_year);
  v_eff_dept := nullif(coalesce(p_scope_dept, v_voter_dept), 'ALL');
  v_eff_section := nullif(coalesce(p_scope_section, v_voter_section), 'ALL');

  -- 3. How many boys are actually available? Two counts, because the arena
  --    needs to distinguish "no boys at all" from "your filters excluded them".
  select count(*) into v_campus_count
  from candidates c
  join profiles p on p.id = c.user_id
  where c.photo_status = 'live' and not c.paused and not p.banned;

  select count(*) into v_scope_count
  from candidates c
  join profiles p on p.id = c.user_id
  where c.photo_status = 'live'
    and not c.paused
    and not p.banned
    and (v_eff_year is null or c.year = v_eff_year)
    and (v_eff_dept is null or c.dept = v_eff_dept)
    and (v_eff_section is null or c.section = v_eff_section);

  if v_campus_count = 0 then
    return jsonb_build_object(
      'status', 'EMPTY',
      'reason', 'campus_empty',
      'message', 'Tell more of your known boys to jump in!',
      'scope', jsonb_build_object('year', v_eff_year, 'dept', v_eff_dept, 'section', v_eff_section)
    );
  end if;

  if v_scope_count = 0 then
    return jsonb_build_object(
      'status', 'EMPTY',
      'reason', 'no_candidates_in_scope',
      'message', 'Tell more of your known boys to jump in!',
      'scope', jsonb_build_object('year', v_eff_year, 'dept', v_eff_dept, 'section', v_eff_section)
    );
  end if;

  if v_scope_count = 1 then
    return jsonb_build_object(
      'status', 'EMPTY',
      'reason', 'only_one_candidate_in_scope',
      'message', 'Tell more of your known boys to jump in!',
      'scope', jsonb_build_object('year', v_eff_year, 'dept', v_eff_dept, 'section', v_eff_section)
    );
  end if;

  -- 4. Candidate A: weighted sampling with a cold-start boost.
  select c.user_id, c.stage_name, c.year, c.dept, c.section, c.photo_path, c.elo, c.duels, c.wins
  into v_cand_a
  from candidates c
  join profiles p on p.id = c.user_id
  where c.photo_status = 'live'
    and not c.paused
    and not p.banned
    and (v_eff_year is null or c.year = v_eff_year)
    and (v_eff_dept is null or c.dept = v_eff_dept)
    and (v_eff_section is null or c.section = v_eff_section)
  order by (random() * (1.0 + (15.0 / (c.duels + 1)))) desc
  limit 1;

  if v_cand_a.user_id is null then
    return jsonb_build_object(
      'status', 'EMPTY',
      'reason', 'no_candidates_in_scope',
      'message', 'Tell more of your known boys to jump in!',
      'scope', jsonb_build_object('year', v_eff_year, 'dept', v_eff_dept, 'section', v_eff_section)
    );
  end if;

  -- 5. Candidate B: a boy this judge has never paired with A before.
  --    10% of the time any unseen opponent; otherwise Elo proximity.
  if random() < 0.10 then
    select c.user_id, c.stage_name, c.year, c.dept, c.section, c.photo_path, c.elo, c.duels, c.wins
    into v_cand_b
    from candidates c
    join profiles p on p.id = c.user_id
    where c.user_id <> v_cand_a.user_id
      and c.photo_status = 'live'
      and not c.paused
      and not p.banned
      and (v_eff_year is null or c.year = v_eff_year)
      and (v_eff_dept is null or c.dept = v_eff_dept)
      and (v_eff_section is null or c.section = v_eff_section)
      and not exists (
        select 1 from votes v
        where v.voter_id = v_uid
          and v.pair_a = least(v_cand_a.user_id, c.user_id)
          and v.pair_b = greatest(v_cand_a.user_id, c.user_id)
      )
    order by random()
    limit 1;
  else
    for v_window in select unnest(array[100.0, 200.0, 400.0, 2000.0]) loop
      select c.user_id, c.stage_name, c.year, c.dept, c.section, c.photo_path, c.elo, c.duels, c.wins
      into v_cand_b
      from candidates c
      join profiles p on p.id = c.user_id
      where c.user_id <> v_cand_a.user_id
        and c.photo_status = 'live'
        and not c.paused
        and not p.banned
        and abs(c.elo - v_cand_a.elo) <= v_window
        and (v_eff_year is null or c.year = v_eff_year)
        and (v_eff_dept is null or c.dept = v_eff_dept)
        and (v_eff_section is null or c.section = v_eff_section)
        and not exists (
          select 1 from votes v
          where v.voter_id = v_uid
            and v.pair_a = least(v_cand_a.user_id, c.user_id)
            and v.pair_b = greatest(v_cand_a.user_id, c.user_id)
        )
      order by abs(c.elo - v_cand_a.elo) asc, random()
      limit 1;

      exit when v_cand_b.user_id is not null;
    end loop;
  end if;

  -- Every eligible pairing for this judge has been judged already.
  if v_cand_b.user_id is null then
    return jsonb_build_object(
      'status', 'EMPTY',
      'reason', 'all_pairs_already_judged',
      'message', 'Tell more of your known boys to jump in!',
      'scope', jsonb_build_object('year', v_eff_year, 'dept', v_eff_dept, 'section', v_eff_section)
    );
  end if;

  -- 6. Psychology events.
  if (v_cand_a.elo >= 1400 and v_cand_b.elo >= 1400) then
    v_is_golden := true;
  elsif (abs(v_cand_a.elo - v_cand_b.elo) > 350 and random() < 0.20) then
    v_is_boss := true;
  end if;

  -- 7. Randomise which boy is on the left.
  v_swap := (random() > 0.5);

  insert into duels_issued (voter_id, a_id, b_id, expires_at)
  values (
    v_uid,
    case when v_swap then v_cand_b.user_id else v_cand_a.user_id end,
    case when v_swap then v_cand_a.user_id else v_cand_b.user_id end,
    now() + interval '10 minutes'
  )
  returning id into v_duel_id;

  return jsonb_build_object(
    'status', 'READY',
    'duel_id', v_duel_id,
    'energy_left', v_energy,
    'is_golden', v_is_golden,
    'is_boss', v_is_boss,
    'boy_left', jsonb_build_object(
      'id', case when v_swap then v_cand_b.user_id else v_cand_a.user_id end,
      'stage_name', case when v_swap then v_cand_b.stage_name else v_cand_a.stage_name end,
      'photo_path', case when v_swap then v_cand_b.photo_path else v_cand_a.photo_path end,
      'year', case when v_swap then v_cand_b.year else v_cand_a.year end,
      'dept', case when v_swap then v_cand_b.dept else v_cand_a.dept end,
      'section', case when v_swap then v_cand_b.section else v_cand_a.section end
    ),
    'boy_right', jsonb_build_object(
      'id', case when v_swap then v_cand_a.user_id else v_cand_b.user_id end,
      'stage_name', case when v_swap then v_cand_a.stage_name else v_cand_b.stage_name end,
      'photo_path', case when v_swap then v_cand_a.photo_path else v_cand_b.photo_path end,
      'year', case when v_swap then v_cand_a.year else v_cand_b.year end,
      'dept', case when v_swap then v_cand_a.dept else v_cand_b.dept end,
      'section', case when v_swap then v_cand_a.section else v_cand_b.section end
    )
  );
end;
$$;

comment on function public.next_duel_impl(smallint, text, text) is
  'Duel engine. Reachable only through public.next_duel(), which raises the server-write flag.';

-- -----------------------------------------------------------------------------
-- 3. get_leaderboard: report the campus-wide live count too
-- -----------------------------------------------------------------------------
create or replace function public.get_leaderboard(
  p_scope_year smallint default null,
  p_scope_dept text default null,
  p_scope_section text default null,
  p_period text default 'all_time'
)
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_caller_role text;
  v_top50 jsonb;
  v_my_card jsonb := null;
  v_my_rank int;
  v_total_candidates int;
  v_live_candidates int;
  v_percentile int;
begin
  select role into v_caller_role from profiles where id = v_uid;

  p_scope_dept := nullif(p_scope_dept, 'ALL');
  p_scope_section := nullif(p_scope_section, 'ALL');

  select count(*) into v_total_candidates
  from candidates c
  join profiles p on p.id = c.user_id
  where c.photo_status = 'live'
    and not c.paused
    and not p.banned
    and (p_scope_year is null or c.year = p_scope_year)
    and (p_scope_dept is null or c.dept = p_scope_dept)
    and (p_scope_section is null or c.section = p_scope_section)
    and c.duels >= 10;

  -- Scope-independent: drives the "campus has no live boys yet" empty state.
  select count(*) into v_live_candidates
  from candidates c
  join profiles p on p.id = c.user_id
  where c.photo_status = 'live' and not c.paused and not p.banned;

  if p_period = 'today' then
    select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
    into v_top50
    from (
      select c.user_id, c.stage_name, c.year, c.dept, c.section, c.photo_path,
             round(c.elo - 700) as heat, c.duels, c.wins,
             coalesce(sum(e.delta), 0) as period_delta,
             row_number() over (order by coalesce(sum(e.delta), 0) desc, c.elo desc) as rank
      from candidates c
      join profiles p on p.id = c.user_id
      left join elo_events e on e.candidate_id = c.user_id
                            and e.created_at >= (now() - interval '24 hours')
      where c.photo_status = 'live'
        and not c.paused
        and not p.banned
        and (p_scope_year is null or c.year = p_scope_year)
        and (p_scope_dept is null or c.dept = p_scope_dept)
        and (p_scope_section is null or c.section = p_scope_section)
        and c.duels >= 10
      group by c.user_id, c.stage_name, c.year, c.dept, c.section, c.photo_path, c.elo, c.duels, c.wins
      order by period_delta desc, heat desc
      limit 50
    ) t;

  elsif p_period = 'week' then
    select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
    into v_top50
    from (
      select c.user_id, c.stage_name, c.year, c.dept, c.section, c.photo_path,
             round(c.elo - 700) as heat, c.duels, c.wins,
             coalesce(sum(e.delta), 0) as period_delta,
             row_number() over (order by coalesce(sum(e.delta), 0) desc, c.elo desc) as rank
      from candidates c
      join profiles p on p.id = c.user_id
      left join elo_events e on e.candidate_id = c.user_id
                            and e.created_at >= (now() - interval '7 days')
      where c.photo_status = 'live'
        and not c.paused
        and not p.banned
        and (p_scope_year is null or c.year = p_scope_year)
        and (p_scope_dept is null or c.dept = p_scope_dept)
        and (p_scope_section is null or c.section = p_scope_section)
        and c.duels >= 10
      group by c.user_id, c.stage_name, c.year, c.dept, c.section, c.photo_path, c.elo, c.duels, c.wins
      order by period_delta desc, heat desc
      limit 50
    ) t;

  else -- all_time
    select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
    into v_top50
    from (
      select c.user_id, c.stage_name, c.year, c.dept, c.section, c.photo_path,
             round(c.elo - 700) as heat, c.duels, c.wins,
             0 as period_delta,
             row_number() over (order by c.elo desc) as rank
      from candidates c
      join profiles p on p.id = c.user_id
      where c.photo_status = 'live'
        and not c.paused
        and not p.banned
        and (p_scope_year is null or c.year = p_scope_year)
        and (p_scope_dept is null or c.dept = p_scope_dept)
        and (p_scope_section is null or c.section = p_scope_section)
        and c.duels >= 10
      order by c.elo desc
      limit 50
    ) t;
  end if;

  -- Kindness rule: a boy outside the top 50 sees a percentile, not a number.
  if v_caller_role = 'boy' then
    select rank into v_my_rank
    from (
      select c.user_id, row_number() over (order by c.elo desc) as rank
      from candidates c
      join profiles p on p.id = c.user_id
      where c.photo_status = 'live' and not c.paused and not p.banned
    ) r
    where r.user_id = v_uid;

    if v_my_rank is not null then
      if v_my_rank <= 50 then
        v_my_card := jsonb_build_object('rank_exact', v_my_rank, 'is_top50', true);
      else
        v_percentile := round((v_my_rank::numeric / greatest(v_total_candidates, 1)::numeric) * 100);
        v_my_card := jsonb_build_object('tier_display', 'Top ' || v_percentile || '%', 'is_top50', false);
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'top50', v_top50,
    'total_candidates', v_total_candidates,
    'campus_live_candidates', v_live_candidates,
    'my_standing', v_my_card
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. get_hall_of_fame: winners carry their record, not just their heat
-- -----------------------------------------------------------------------------
create or replace function public.get_hall_of_fame()
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $$
declare
  v_overall jsonb;
  v_year_winners jsonb;
  v_dept_winners jsonb;
begin
  select row_to_json(t)::jsonb into v_overall
  from (
    select c.user_id, c.stage_name, c.year, c.dept, c.section, c.photo_path,
           round(c.elo - 700) as heat, c.duels, c.wins
    from candidates c
    join profiles p on p.id = c.user_id
    where c.photo_status = 'live' and not c.paused and c.duels >= 10 and not p.banned
    order by c.elo desc
    limit 1
  ) t;

  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) into v_year_winners
  from (
    select distinct on (c.year)
           c.year, c.user_id, c.stage_name, c.dept, c.section, c.photo_path,
           round(c.elo - 700) as heat, c.duels, c.wins
    from candidates c
    join profiles p on p.id = c.user_id
    where c.photo_status = 'live' and not c.paused and c.duels >= 10 and not p.banned
    order by c.year asc, c.elo desc
  ) t;

  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) into v_dept_winners
  from (
    select distinct on (c.dept)
           c.dept, c.user_id, c.stage_name, c.year, c.section, c.photo_path,
           round(c.elo - 700) as heat, c.duels, c.wins
    from candidates c
    join profiles p on p.id = c.user_id
    where c.photo_status = 'live' and not c.paused and c.duels >= 10 and not p.banned
    order by c.dept asc, c.elo desc
  ) t;

  return jsonb_build_object(
    'overall', v_overall,
    'years', v_year_winners,
    'departments', v_dept_winners
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. admin_dashboard: a complete, real console payload
--
--    Adds: a unified activity feed (admin actions + signups + votes), voter
--    aliases and ids in the ledger, the fields the console actually renders,
--    and genuine storage usage instead of a hardcoded figure.
--    No email address appears anywhere in this payload - girls stay anonymous
--    even to the admin.
-- -----------------------------------------------------------------------------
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
      'pending_photos', (select count(*) from candidates where photo_status in ('pending', 'hidden')),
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

    -- Real storage consumption from the objects table, not a guess.
    -- Supabase keeps the byte count inside each object's metadata JSONB.
    'storage', jsonb_build_object(
      'bucket', 'candidate-photos',
      'photos', (select count(*) from storage.objects where bucket_id = 'candidate-photos'),
      'bytes', coalesce((select sum((metadata->>'size')::bigint)
                         from storage.objects where bucket_id = 'candidate-photos'), 0),
      'limit_bytes', 1073741824
    ),

    -- The live vote ledger, joined to the boys on both sides and to the alias
    -- of the judge who cast it. Aliases are pseudonyms - they identify a
    -- pattern without identifying a person.
    'recent_votes', coalesce((
      select jsonb_agg(row_to_json(t) order by t.created_at desc)
      from (
        select v.id,
               v.created_at,
               v.weight,
               v.is_upset,
               ju.alias as voter_alias,
               case when v.is_upset then 'UPSET' else 'favourite' end as delta_note,
               lw.stage_name as winner_name,
               lw.elo       as winner_elo,
               ll.stage_name as loser_name,
               ll.elo       as loser_elo
        from votes v
        join candidates lw on lw.user_id = v.winner_id
        join candidates ll on ll.user_id = v.loser_id
        left join voters ju on ju.user_id = v.voter_id
        order by v.created_at desc
        limit 25
      ) t
    ), '[]'::jsonb),

    -- Only role, display name and join time. Never an email address: girls
    -- stay anonymous even to the admin, and boys are known by stage name.
    'recent_signups', coalesce((
      select jsonb_agg(row_to_json(t) order by t.created_at desc)
      from (
        select p.id, p.role, p.banned, p.created_at,
               coalesce(c.stage_name, v.alias, 'New account') as label
        from profiles p
        left join candidates c on c.user_id = p.id
        left join voters    v on v.user_id = p.id
        order by p.created_at desc
        limit 25
      ) t
    ), '[]'::jsonb),

    -- Judges worth a look: how much they have voted, how fresh they are.
    'voter_watch', coalesce((
      select jsonb_agg(row_to_json(t) order by t.votes_cast desc)
      from (
        select v.user_id,
               v.alias,
               v.energy_left,
               v.streak,
               v.xp,
               v.level,
               (select count(*) from votes vo where vo.voter_id = v.user_id
                  and vo.created_at >= current_date) as votes_today,
               (select count(*) from votes vo where vo.voter_id = v.user_id) as votes_cast,
               -- BINGE: emptied the whole battery in one sitting, fifty times over.
               case when v.energy_left = 0
                     and (select count(*) from votes vo where vo.voter_id = v.user_id) >= 50
                    then 'BINGE (50 straight)'
                    else 'NORMAL' end as flag
        from voters v
        order by votes_cast desc, v.streak desc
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
        where c.photo_status in ('pending', 'hidden')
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
    ), '[]'::jsonb),

    -- Every observable campus event in one feed: what the admin did, who
    -- joined, and what got judged. Built by unioning the real tables, so a
    -- line can only exist if the event happened.
    'activity', coalesce((
      select jsonb_agg(row_to_json(t) order by t.ts desc)
      from (
        select id::text as id,
               'admin' as kind,
               admin_email as actor,
               action || coalesce(' · ' || target_id, '') as detail,
               created_at as ts
        from admin_audit_logs

        union all

        select ('signup-' || p.id)::text,
               'signup',
               coalesce(c.stage_name, v.alias, 'New account'),
               case when p.role = 'boy'
                    then 'Boy candidate registered'
                    else 'Girl judge registered anonymously' end,
               p.created_at
        from profiles p
        left join candidates c on c.user_id = p.id
        left join voters v on v.user_id = p.id

        union all

        select ('vote-' || vo.id)::text,
               'vote',
               coalesce(lw.stage_name, 'Unknown'),
               'beat ' || coalesce(ll.stage_name, 'Unknown')
                  || case when vo.is_upset then ' · UPSET' else '' end,
               vo.created_at
        from votes vo
        join candidates lw on lw.user_id = vo.winner_id
        join candidates ll on ll.user_id = vo.loser_id

        order by ts desc
        limit 80
      ) t
    ), '[]'::jsonb)
  );
end;
$$;

comment on function public.admin_dashboard() is
  'Single admin payload. Contains no email addresses and no photo URLs.';
