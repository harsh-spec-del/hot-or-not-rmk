-- =============================================================================
-- Copy change + leaderboard launch threshold
--
-- 1. The exhausted-arena message becomes "Your boys haven't got enough balls."
--    (the per-reason subtext in the arena still explains what actually happened).
--
-- 2. get_leaderboard() and get_hall_of_fame() required c.duels >= 10 before a
--    boy appeared. A campus that has cast three votes has boys on 2 duels each,
--    so the ranking page rendered "No candidates found ... with at least 10
--    duels" while the arena clearly had live candidates. A boy now appears as
--    soon as he has been judged at least once.
--
-- The original migrations are left untouched; this file redefines the three
-- functions so a fresh install ends in the same state.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.get_hall_of_fame()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
    where c.photo_status = 'live' and not c.paused and c.duels >= 1 and not p.banned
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
    where c.photo_status = 'live' and not c.paused and c.duels >= 1 and not p.banned
    order by c.year asc, c.elo desc
  ) t;

  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) into v_dept_winners
  from (
    select distinct on (c.dept)
           c.dept, c.user_id, c.stage_name, c.year, c.section, c.photo_path,
           round(c.elo - 700) as heat, c.duels, c.wins
    from candidates c
    join profiles p on p.id = c.user_id
    where c.photo_status = 'live' and not c.paused and c.duels >= 1 and not p.banned
    order by c.dept asc, c.elo desc
  ) t;

  return jsonb_build_object(
    'overall', v_overall,
    'years', v_year_winners,
    'departments', v_dept_winners
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_leaderboard(p_scope_year smallint DEFAULT NULL::smallint, p_scope_dept text DEFAULT NULL::text, p_scope_section text DEFAULT NULL::text, p_period text DEFAULT 'all_time'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
    and c.duels >= 1;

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
        and c.duels >= 1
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
        and c.duels >= 1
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
        and c.duels >= 1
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
$function$;

CREATE OR REPLACE FUNCTION public.next_duel_impl(p_scope_year smallint DEFAULT NULL::smallint, p_scope_dept text DEFAULT NULL::text, p_scope_section text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
      'message', 'Your boys haven''t got enough balls.',
      'scope', jsonb_build_object('year', v_eff_year, 'dept', v_eff_dept, 'section', v_eff_section)
    );
  end if;

  if v_scope_count = 0 then
    return jsonb_build_object(
      'status', 'EMPTY',
      'reason', 'no_candidates_in_scope',
      'message', 'Your boys haven''t got enough balls.',
      'scope', jsonb_build_object('year', v_eff_year, 'dept', v_eff_dept, 'section', v_eff_section)
    );
  end if;

  if v_scope_count = 1 then
    return jsonb_build_object(
      'status', 'EMPTY',
      'reason', 'only_one_candidate_in_scope',
      'message', 'Your boys haven''t got enough balls.',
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
      'message', 'Your boys haven''t got enough balls.',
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
      'message', 'Your boys haven''t got enough balls.',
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
$function$;
