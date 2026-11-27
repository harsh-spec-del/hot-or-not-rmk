-- =====================================================================
-- HOT OR NOT · RMKEC - Migration 003: Core Engine RPCs
-- =====================================================================

-- 1. Onboard Boy (Candidate)
CREATE OR REPLACE FUNCTION onboard_boy(
  p_stage_name TEXT,
  p_year SMALLINT,
  p_dept TEXT,
  p_section CHAR(1),
  p_photo_path TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID;
  v_canonical_email TEXT;
  v_existing_role TEXT;
  v_res JSONB;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  v_canonical_email := lower(trim((SELECT email FROM auth.users WHERE id = v_uid)));
  IF v_canonical_email IS NULL OR split_part(v_canonical_email, '@', 2) <> 'rmkec.ac.in' OR position('+' IN split_part(v_canonical_email, '@', 1)) > 0 THEN
    RAISE EXCEPTION 'Access Denied: Only @rmkec.ac.in accounts permitted (no + aliases).';
  END IF;

  SELECT role INTO v_existing_role FROM profiles WHERE id = v_uid;
  IF v_existing_role IS NOT NULL AND v_existing_role <> 'boy' THEN
    RAISE EXCEPTION 'Permission Denied: Assigned campus role is permanent and cannot be modified.';
  END IF;

  -- Ensure profile exists with role 'boy'
  INSERT INTO profiles (id, role, email_canonical)
  VALUES (v_uid, 'boy', v_canonical_email)
  ON CONFLICT (id) DO UPDATE SET
    email_canonical = EXCLUDED.email_canonical;

  -- Insert or update candidate details
  INSERT INTO candidates (
    user_id, stage_name, year, dept, section, photo_path, photo_status, elo, duels, wins, paused
  ) VALUES (
    v_uid, p_stage_name, p_year, p_dept, p_section, p_photo_path, 'pending', 1200.0, 0, 0, false
  )
  ON CONFLICT (user_id) DO UPDATE SET
    stage_name = EXCLUDED.stage_name,
    year = EXCLUDED.year,
    dept = EXCLUDED.dept,
    section = EXCLUDED.section,
    photo_path = coalesce(EXCLUDED.photo_path, candidates.photo_path);

  RETURN jsonb_build_object(
    'success', true,
    'user_id', v_uid,
    'role', 'boy',
    'status', 'pending'
  );
END;
$$;

-- 2. Onboard Girl (Judge)
CREATE OR REPLACE FUNCTION onboard_girl(
  p_alias TEXT,
  p_year SMALLINT,
  p_dept TEXT,
  p_section CHAR(1),
  p_arena_year SMALLINT DEFAULT NULL,
  p_arena_dept TEXT DEFAULT NULL,
  p_arena_section CHAR(1) DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID;
  v_canonical_email TEXT;
  v_existing_role TEXT;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  v_canonical_email := lower(trim((SELECT email FROM auth.users WHERE id = v_uid)));
  IF v_canonical_email IS NULL OR split_part(v_canonical_email, '@', 2) <> 'rmkec.ac.in' OR position('+' IN split_part(v_canonical_email, '@', 1)) > 0 THEN
    RAISE EXCEPTION 'Access Denied: Only @rmkec.ac.in accounts permitted (no + aliases).';
  END IF;

  SELECT role INTO v_existing_role FROM profiles WHERE id = v_uid;
  IF v_existing_role IS NOT NULL AND v_existing_role <> 'girl' THEN
    RAISE EXCEPTION 'Permission Denied: Assigned campus role is permanent and cannot be modified.';
  END IF;

  -- Ensure profile exists with role 'girl'
  INSERT INTO profiles (id, role, email_canonical)
  VALUES (v_uid, 'girl', v_canonical_email)
  ON CONFLICT (id) DO UPDATE SET
    email_canonical = EXCLUDED.email_canonical;

  -- Insert or update voter record
  INSERT INTO voters (
    user_id, alias, year, dept, section, energy_left, streak, last_active_date, xp, level,
    arena_year, arena_dept, arena_section
  ) VALUES (
    v_uid, p_alias, p_year, p_dept, p_section, 50, 1, CURRENT_DATE, 0, 1,
    p_arena_year, p_arena_dept, p_arena_section
  )
  ON CONFLICT (user_id) DO UPDATE SET
    alias = EXCLUDED.alias,
    year = EXCLUDED.year,
    dept = EXCLUDED.dept,
    section = EXCLUDED.section;

  RETURN jsonb_build_object(
    'success', true,
    'user_id', v_uid,
    'role', 'girl',
    'alias', p_alias
  );
END;
$$;

-- 3. Set Arena Settings (Girl)
CREATE OR REPLACE FUNCTION set_arena(
  p_arena_year SMALLINT,
  p_arena_dept TEXT,
  p_arena_section CHAR(1)
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  UPDATE voters
  SET
    arena_year = p_arena_year,
    arena_dept = p_arena_dept,
    arena_section = p_arena_section
  WHERE user_id = v_uid;

  RETURN jsonb_build_object('success', true);
END;
$$;

-- 4. Toggle Pause (Candidate)
CREATE OR REPLACE FUNCTION toggle_pause()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_current BOOLEAN;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT paused INTO v_current FROM candidates WHERE user_id = v_uid;
  IF v_current IS NULL THEN
    RAISE EXCEPTION 'Candidate not found';
  END IF;

  UPDATE candidates
  SET paused = NOT v_current
  WHERE user_id = v_uid;

  RETURN jsonb_build_object('success', true, 'paused', NOT v_current);
END;
$$;

-- 5. Next Duel RPC
CREATE OR REPLACE FUNCTION next_duel(
  p_scope_year SMALLINT DEFAULT NULL,
  p_scope_dept TEXT DEFAULT NULL,
  p_scope_section TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_energy INT;
  v_cooldown TIMESTAMPTZ;
  v_voter_year SMALLINT;
  v_voter_dept TEXT;
  v_voter_section CHAR(1);
  v_eff_year SMALLINT;
  v_eff_dept TEXT;
  v_eff_section CHAR(1);
  v_cand_a RECORD;
  v_cand_b RECORD;
  v_swap BOOLEAN;
  v_duel_id UUID;
  v_window NUMERIC := 100.0;
  v_candidate_count INT;
  v_is_golden BOOLEAN := false;
  v_is_boss BOOLEAN := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  -- 1. Check voter record & handle 12-hour cooldown reset
  SELECT energy_left, cooldown_until, arena_year, arena_dept, arena_section
  INTO v_energy, v_cooldown, v_voter_year, v_voter_dept, v_voter_section
  FROM voters
  WHERE user_id = v_uid;

  IF v_energy IS NULL THEN
    RAISE EXCEPTION 'Voter profile not initialized';
  END IF;

  -- If cooldown active
  IF v_cooldown IS NOT NULL THEN
    IF now() >= v_cooldown THEN
      -- Refill to 50
      UPDATE voters
      SET energy_left = 50, cooldown_until = NULL
      WHERE user_id = v_uid;
      v_energy := 50;
      v_cooldown := NULL;
    ELSE
      RETURN jsonb_build_object(
        'status', 'COOLDOWN',
        'energy_left', 0,
        'cooldown_until', v_cooldown,
        'message', 'Energy depleted! Come back after cooldown.'
      );
    END IF;
  END IF;

  IF v_energy <= 0 THEN
    RETURN jsonb_build_object(
      'status', 'COOLDOWN',
      'energy_left', 0,
      'cooldown_until', v_cooldown,
      'message', 'Energy depleted! Cooldown active.'
    );
  END IF;

  -- Determine effective scope (argument overrides voter arena preferences; 'ALL' = no filter)
  v_eff_year := coalesce(p_scope_year, v_voter_year);
  v_eff_dept := NULLIF(coalesce(p_scope_dept, v_voter_dept), 'ALL');
  v_eff_section := NULLIF(coalesce(p_scope_section, v_voter_section), 'ALL');

  -- Count available live unpaused candidates in scope
  SELECT count(*) INTO v_candidate_count
  FROM candidates c
  JOIN profiles p ON p.id = c.user_id
  WHERE c.photo_status = 'live'
    AND NOT c.paused
    AND NOT p.banned
    AND (v_eff_year IS NULL OR c.year = v_eff_year)
    AND (v_eff_dept IS NULL OR c.dept = v_eff_dept)
    AND (v_eff_section IS NULL OR c.section = v_eff_section);

  IF v_candidate_count < 2 THEN
    RETURN jsonb_build_object(
      'status', 'EMPTY',
      'message', 'Tell more of your known boys to jump in!'
    );
  END IF;

  -- 2. Pick Candidate A using weighted sampling with cold-start boost for low duels
  SELECT c.user_id, c.stage_name, c.year, c.dept, c.section, c.photo_path, c.elo, c.duels, c.wins
  INTO v_cand_a
  FROM candidates c
  JOIN profiles p ON p.id = c.user_id
  WHERE c.photo_status = 'live'
    AND NOT c.paused
    AND NOT p.banned
    AND (v_eff_year IS NULL OR c.year = v_eff_year)
    AND (v_eff_dept IS NULL OR c.dept = v_eff_dept)
    AND (v_eff_section IS NULL OR c.section = v_eff_section)
  ORDER BY (random() * (1.0 + (15.0 / (c.duels + 1)))) DESC
  LIMIT 1;

  IF v_cand_a.user_id IS NULL THEN
    RETURN jsonb_build_object(
      'status', 'EMPTY',
      'message', 'Tell more of your known boys to jump in!'
    );
  END IF;

  -- 3. Pick Candidate B
  -- 10% wildcard chance
  IF random() < 0.10 THEN
    -- Pick any random unseen candidate in scope
    SELECT c.user_id, c.stage_name, c.year, c.dept, c.section, c.photo_path, c.elo, c.duels, c.wins
    INTO v_cand_b
    FROM candidates c
    JOIN profiles p ON p.id = c.user_id
    WHERE c.user_id <> v_cand_a.user_id
      AND c.photo_status = 'live'
      AND NOT c.paused
      AND NOT p.banned
      AND (v_eff_year IS NULL OR c.year = v_eff_year)
      AND (v_eff_dept IS NULL OR c.dept = v_eff_dept)
      AND (v_eff_section IS NULL OR c.section = v_eff_section)
      AND NOT EXISTS (
        SELECT 1 FROM votes v
        WHERE v.voter_id = v_uid
          AND v.pair_a = least(v_cand_a.user_id, c.user_id)
          AND v.pair_b = greatest(v_cand_a.user_id, c.user_id)
      )
    ORDER BY random()
    LIMIT 1;
  ELSE
    -- Elo proximity window matching: +/-100, widening to +/-200, +/-400, then any
    FOR v_window IN SELECT unnest(ARRAY[100.0, 200.0, 400.0, 2000.0]) LOOP
      SELECT c.user_id, c.stage_name, c.year, c.dept, c.section, c.photo_path, c.elo, c.duels, c.wins
      INTO v_cand_b
      FROM candidates c
      JOIN profiles p ON p.id = c.user_id
      WHERE c.user_id <> v_cand_a.user_id
        AND c.photo_status = 'live'
        AND NOT c.paused
        AND NOT p.banned
        AND abs(c.elo - v_cand_a.elo) <= v_window
        AND (v_eff_year IS NULL OR c.year = v_eff_year)
        AND (v_eff_dept IS NULL OR c.dept = v_eff_dept)
        AND (v_eff_section IS NULL OR c.section = v_eff_section)
        AND NOT EXISTS (
          SELECT 1 FROM votes v
          WHERE v.voter_id = v_uid
            AND v.pair_a = least(v_cand_a.user_id, c.user_id)
            AND v.pair_b = greatest(v_cand_a.user_id, c.user_id)
        )
      ORDER BY abs(c.elo - v_cand_a.elo) ASC, random()
      LIMIT 1;

      EXIT WHEN v_cand_b.user_id IS NOT NULL;
    END LOOP;
  END IF;

  -- Exhaustion check: if no unseen opponent was found for A, check if scope is fully exhausted
  IF v_cand_b.user_id IS NULL THEN
    RETURN jsonb_build_object(
      'status', 'EMPTY',
      'message', 'Tell more of your known boys to jump in!'
    );
  END IF;

  -- 4. Check for psychology events: Golden Duel (both high Elo) or Boss Battle
  IF (v_cand_a.elo >= 1400 AND v_cand_b.elo >= 1400) THEN
    v_is_golden := true;
  ELSIF (abs(v_cand_a.elo - v_cand_b.elo) > 350 AND random() < 0.20) THEN
    v_is_boss := true;
  END IF;

  -- 5. Randomize Left/Right display
  v_swap := (random() > 0.5);

  -- 6. Issue duel token
  INSERT INTO duels_issued (voter_id, a_id, b_id, expires_at)
  VALUES (
    v_uid,
    CASE WHEN v_swap THEN v_cand_b.user_id ELSE v_cand_a.user_id END,
    CASE WHEN v_swap THEN v_cand_a.user_id ELSE v_cand_b.user_id END,
    now() + INTERVAL '10 minutes'
  )
  RETURNING id INTO v_duel_id;

  RETURN jsonb_build_object(
    'status', 'READY',
    'duel_id', v_duel_id,
    'energy_left', v_energy,
    'is_golden', v_is_golden,
    'is_boss', v_is_boss,
    'boy_left', jsonb_build_object(
      'id', CASE WHEN v_swap THEN v_cand_b.user_id ELSE v_cand_a.user_id END,
      'stage_name', CASE WHEN v_swap THEN v_cand_b.stage_name ELSE v_cand_a.stage_name END,
      'photo_path', CASE WHEN v_swap THEN v_cand_b.photo_path ELSE v_cand_a.photo_path END,
      'year', CASE WHEN v_swap THEN v_cand_b.year ELSE v_cand_a.year END,
      'dept', CASE WHEN v_swap THEN v_cand_b.dept ELSE v_cand_a.dept END,
      'section', CASE WHEN v_swap THEN v_cand_b.section ELSE v_cand_a.section END
    ),
    'boy_right', jsonb_build_object(
      'id', CASE WHEN v_swap THEN v_cand_a.user_id ELSE v_cand_b.user_id END,
      'stage_name', CASE WHEN v_swap THEN v_cand_a.stage_name ELSE v_cand_b.stage_name END,
      'photo_path', CASE WHEN v_swap THEN v_cand_a.photo_path ELSE v_cand_b.photo_path END,
      'year', CASE WHEN v_swap THEN v_cand_a.year ELSE v_cand_b.year END,
      'dept', CASE WHEN v_swap THEN v_cand_a.dept ELSE v_cand_b.dept END,
      'section', CASE WHEN v_swap THEN v_cand_a.section ELSE v_cand_b.section END
    )
  );
END;
$$;

-- 6. Cast Vote RPC
CREATE OR REPLACE FUNCTION cast_vote(
  p_duel_id UUID,
  p_picked_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_duel RECORD;
  v_winner_id UUID;
  v_loser_id UUID;
  v_first_lock UUID;
  v_second_lock UUID;
  v_winner RECORD;
  v_loser RECORD;
  v_energy INT;
  v_cooldown TIMESTAMPTZ;
  v_voter_votes_cand_winner INT;
  v_voter_votes_cand_loser INT;
  v_weight NUMERIC := 1.0;
  v_k_winner NUMERIC;
  v_k_loser NUMERIC;
  v_expected_winner NUMERIC;
  v_delta_winner NUMERIC;
  v_delta_loser NUMERIC;
  v_is_upset BOOLEAN := false;
  v_new_energy INT;
  v_new_cooldown TIMESTAMPTZ := NULL;
  v_new_streak INT;
  v_last_active DATE;
  v_new_xp INT;
  v_new_level INT;
  v_crowd_winner_wins INT;
  v_crowd_total_duels INT;
  v_crowd_pct INT := 50;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  -- Voting kill switch (admin halt)
  IF EXISTS (SELECT 1 FROM app_config WHERE key = 'system' AND (value->>'voting_enabled')::boolean = false) THEN
    RAISE EXCEPTION 'Voting is temporarily halted by campus admin.';
  END IF;

  -- 1. Fetch and validate duel token
  SELECT id, voter_id, a_id, b_id, issued_at, expires_at, consumed
  INTO v_duel
  FROM duels_issued
  WHERE id = p_duel_id;

  IF v_duel.id IS NULL THEN
    RAISE EXCEPTION 'Invalid duel ID';
  END IF;

  IF v_duel.voter_id <> v_uid THEN
    RAISE EXCEPTION 'Duel belongs to another voter';
  END IF;

  IF v_duel.consumed THEN
    RAISE EXCEPTION 'Duel has already been completed';
  END IF;

  IF now() > v_duel.expires_at THEN
    RAISE EXCEPTION 'Duel expired';
  END IF;

  -- Anti-bot / click-farm latency check (minimum 600 ms)
  IF (EXTRACT(EPOCH FROM (now() - v_duel.issued_at)) * 1000) < 600 THEN
    -- Invalidate duel to prevent fast click spam
    UPDATE duels_issued SET consumed = true WHERE id = p_duel_id;
    RAISE EXCEPTION 'Vote too fast! Take time to judge.';
  END IF;

  -- Validate picked ID
  IF p_picked_id = v_duel.a_id THEN
    v_winner_id := v_duel.a_id;
    v_loser_id := v_duel.b_id;
  ELSIF p_picked_id = v_duel.b_id THEN
    v_winner_id := v_duel.b_id;
    v_loser_id := v_duel.a_id;
  ELSE
    RAISE EXCEPTION 'Picked candidate is not part of this duel';
  END IF;

  -- Check voter energy (lock voter row)
  SELECT energy_left, cooldown_until, streak, last_active_date, xp, level
  INTO v_energy, v_cooldown, v_new_streak, v_last_active, v_new_xp, v_new_level
  FROM voters
  WHERE user_id = v_uid
  FOR UPDATE;

  IF v_energy IS NULL THEN
    RAISE EXCEPTION 'Voter profile not initialized';
  END IF;

  -- Expired cooldown refills here too (next_duel also refills, but vote must not require extra next_duel)
  IF v_cooldown IS NOT NULL AND now() >= v_cooldown THEN
    v_energy := 50;
    v_cooldown := NULL;
    UPDATE voters SET energy_left = 50, cooldown_until = NULL WHERE user_id = v_uid;
  END IF;

  IF v_energy <= 0 THEN
    RAISE EXCEPTION 'Out of energy! Cooldown in progress.';
  END IF;

  -- Mark duel consumed
  UPDATE duels_issued SET consumed = true WHERE id = p_duel_id;

  -- Order candidate IDs to acquire row locks deterministically (avoid deadlocks)
  IF v_winner_id < v_loser_id THEN
    v_first_lock := v_winner_id;
    v_second_lock := v_loser_id;
  ELSE
    v_first_lock := v_loser_id;
    v_second_lock := v_winner_id;
  END IF;

  -- Lock candidates in ascending order
  PERFORM user_id FROM candidates WHERE user_id = v_first_lock FOR UPDATE;
  PERFORM user_id FROM candidates WHERE user_id = v_second_lock FOR UPDATE;

  SELECT * INTO v_winner FROM candidates WHERE user_id = v_winner_id;
  SELECT * INTO v_loser FROM candidates WHERE user_id = v_loser_id;

  IF v_winner.user_id IS NULL OR v_loser.user_id IS NULL THEN
    RAISE EXCEPTION 'Candidate record not found or was removed';
  END IF;

  -- Re-check eligibility after token issue: hidden/paused/banned boys gain nothing
  IF v_winner.photo_status <> 'live' OR v_winner.paused OR v_loser.photo_status <> 'live' OR v_loser.paused THEN
    RAISE EXCEPTION 'Candidate is no longer eligible for votes';
  END IF;
  IF EXISTS (SELECT 1 FROM profiles WHERE id IN (v_winner_id, v_loser_id) AND banned) THEN
    RAISE EXCEPTION 'Candidate is no longer eligible for votes';
  END IF;

  -- Voter weight decay per candidate: 0.7^(prior_votes) to floor 0.2
  SELECT count(*) INTO v_voter_votes_cand_winner
  FROM votes
  WHERE voter_id = v_uid AND (winner_id = v_winner_id OR loser_id = v_winner_id);

  SELECT count(*) INTO v_voter_votes_cand_loser
  FROM votes
  WHERE voter_id = v_uid AND (winner_id = v_loser_id OR loser_id = v_loser_id);

  v_weight := greatest(0.2, (0.7 ^ greatest(v_voter_votes_cand_winner, v_voter_votes_cand_loser)));

  -- Dynamic K-factor (48 for <= 15 duels, 32 for <= 50 duels, 20 thereafter)
  v_k_winner := CASE
    WHEN v_winner.duels <= 15 THEN 48.0
    WHEN v_winner.duels <= 50 THEN 32.0
    ELSE 20.0
  END;

  v_k_loser := CASE
    WHEN v_loser.duels <= 15 THEN 48.0
    WHEN v_loser.duels <= 50 THEN 32.0
    ELSE 20.0
  END;

  -- Elo formula
  v_expected_winner := 1.0 / (1.0 + (10.0 ^ ((v_loser.elo - v_winner.elo) / 400.0)));
  v_delta_winner := round(v_k_winner * (1.0 - v_expected_winner) * v_weight);
  v_delta_loser := round(v_k_loser * (0.0 - (1.0 - v_expected_winner)) * v_weight);

  IF v_loser.elo > v_winner.elo THEN
    v_is_upset := true;
  END IF;

  -- Update winner candidate
  UPDATE candidates
  SET
    elo = elo + v_delta_winner,
    duels = duels + 1,
    wins = wins + 1
  WHERE user_id = v_winner_id;

  -- Update loser candidate
  UPDATE candidates
  SET
    elo = elo + v_delta_loser,
    duels = duels + 1
  WHERE user_id = v_loser_id;

  -- Record vote (unique constraint ensures no duplicate vote by this voter on this pair)
  INSERT INTO votes (
    voter_id, winner_id, loser_id, pair_a, pair_b, weight, is_upset
  ) VALUES (
    v_uid,
    v_winner_id,
    v_loser_id,
    least(v_winner_id, v_loser_id),
    greatest(v_winner_id, v_loser_id),
    v_weight,
    v_is_upset
  );

  -- Record elo events for daily/weekly heat tracking
  INSERT INTO elo_events (candidate_id, delta) VALUES
    (v_winner_id, v_delta_winner),
    (v_loser_id, v_delta_loser);

  -- Deduct energy (preserve active cooldown; only set new 12h cooldown when depleted)
  v_new_energy := v_energy - 1;
  IF v_new_energy <= 0 THEN
    v_new_energy := 0;
    v_new_cooldown := now() + INTERVAL '12 hours';
  ELSE
    v_new_cooldown := v_cooldown;
  END IF;

  -- XP, level & streak (streak was previously read but never written)
  v_new_xp := coalesce(v_new_xp, 0) + 10;
  v_new_level := (v_new_xp / 100) + 1;
  IF v_last_active = CURRENT_DATE THEN
    -- same day: keep streak
    NULL;
  ELSIF v_last_active = CURRENT_DATE - 1 THEN
    v_new_streak := coalesce(v_new_streak, 0) + 1;
  ELSE
    v_new_streak := 1;
  END IF;

  UPDATE voters
  SET
    energy_left = v_new_energy,
    cooldown_until = v_new_cooldown,
    xp = v_new_xp,
    level = v_new_level,
    streak = coalesce(v_new_streak, 1),
    last_active_date = CURRENT_DATE
  WHERE user_id = v_uid;

  -- Calculate crowd agreement stats for winner
  SELECT wins, duels INTO v_crowd_winner_wins, v_crowd_total_duels
  FROM candidates WHERE user_id = v_winner_id;

  IF v_crowd_total_duels > 0 THEN
    v_crowd_pct := round((v_crowd_winner_wins::numeric / v_crowd_total_duels::numeric) * 100);
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'winner_id', v_winner_id,
    'loser_id', v_loser_id,
    'winner_heat', round(v_winner.elo + v_delta_winner - 700),
    'loser_heat', round(v_loser.elo + v_delta_loser - 700),
    'winner_delta', v_delta_winner,
    'loser_delta', v_delta_loser,
    'is_upset', v_is_upset,
    'crowd_pct', v_crowd_pct,
    'energy_left', v_new_energy,
    'cooldown_until', v_new_cooldown,
    'xp', v_new_xp,
    'level', v_new_level
  );
END;
$$;

-- 7. Get Leaderboard RPC
CREATE OR REPLACE FUNCTION get_leaderboard(
  p_scope_year SMALLINT DEFAULT NULL,
  p_scope_dept TEXT DEFAULT NULL,
  p_scope_section TEXT DEFAULT NULL,
  p_period TEXT DEFAULT 'all_time'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_caller_role TEXT;
  v_top50 JSONB;
  v_my_card JSONB := NULL;
  v_my_rank INT;
  v_total_candidates INT;
  v_percentile INT;
BEGIN
  -- Determine caller role
  SELECT role INTO v_caller_role FROM profiles WHERE id = v_uid;

  -- Normalize 'ALL' scope sentinel to NULL (no filter)
  p_scope_dept := NULLIF(p_scope_dept, 'ALL');
  p_scope_section := NULLIF(p_scope_section, 'ALL');

  -- Count total eligible candidates in scope
  SELECT count(*) INTO v_total_candidates
  FROM candidates c
  JOIN profiles p ON p.id = c.user_id
  WHERE c.photo_status = 'live'
    AND NOT c.paused
    AND NOT p.banned
    AND (p_scope_year IS NULL OR c.year = p_scope_year)
    AND (p_scope_dept IS NULL OR c.dept = p_scope_dept)
    AND (p_scope_section IS NULL OR c.section = p_scope_section)
    AND c.duels >= 10; -- Must have completed 10 duels to exit Rookie status

  -- Top 50 boys
  IF p_period = 'today' THEN
    SELECT coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
    INTO v_top50
    FROM (
      SELECT
        c.user_id,
        c.stage_name,
        c.year,
        c.dept,
        c.section,
        c.photo_path,
        round(c.elo - 700) AS heat,
        c.duels,
        c.wins,
        coalesce(sum(e.delta), 0) AS period_delta,
        ROW_NUMBER() OVER (ORDER BY coalesce(sum(e.delta), 0) DESC, c.elo DESC) AS rank
      FROM candidates c
      JOIN profiles p ON p.id = c.user_id
      LEFT JOIN elo_events e ON e.candidate_id = c.user_id AND e.created_at >= (now() - INTERVAL '24 hours')
      WHERE c.photo_status = 'live'
        AND NOT c.paused
        AND NOT p.banned
        AND (p_scope_year IS NULL OR c.year = p_scope_year)
        AND (p_scope_dept IS NULL OR c.dept = p_scope_dept)
        AND (p_scope_section IS NULL OR c.section = p_scope_section)
        AND c.duels >= 10
      GROUP BY c.user_id, c.stage_name, c.year, c.dept, c.section, c.photo_path, c.elo, c.duels, c.wins
      ORDER BY period_delta DESC, heat DESC
      LIMIT 50
    ) t;

  ELSIF p_period = 'week' THEN
    SELECT coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
    INTO v_top50
    FROM (
      SELECT
        c.user_id,
        c.stage_name,
        c.year,
        c.dept,
        c.section,
        c.photo_path,
        round(c.elo - 700) AS heat,
        c.duels,
        c.wins,
        coalesce(sum(e.delta), 0) AS period_delta,
        ROW_NUMBER() OVER (ORDER BY coalesce(sum(e.delta), 0) DESC, c.elo DESC) AS rank
      FROM candidates c
      JOIN profiles p ON p.id = c.user_id
      LEFT JOIN elo_events e ON e.candidate_id = c.user_id AND e.created_at >= (now() - INTERVAL '7 days')
      WHERE c.photo_status = 'live'
        AND NOT c.paused
        AND NOT p.banned
        AND (p_scope_year IS NULL OR c.year = p_scope_year)
        AND (p_scope_dept IS NULL OR c.dept = p_scope_dept)
        AND (p_scope_section IS NULL OR c.section = p_scope_section)
        AND c.duels >= 10
      GROUP BY c.user_id, c.stage_name, c.year, c.dept, c.section, c.photo_path, c.elo, c.duels, c.wins
      ORDER BY period_delta DESC, heat DESC
      LIMIT 50
    ) t;

  ELSE -- all_time
    SELECT coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
    INTO v_top50
    FROM (
      SELECT
        c.user_id,
        c.stage_name,
        c.year,
        c.dept,
        c.section,
        c.photo_path,
        round(c.elo - 700) AS heat,
        c.duels,
        c.wins,
        0 AS period_delta,
        ROW_NUMBER() OVER (ORDER BY c.elo DESC) AS rank
      FROM candidates c
      JOIN profiles p ON p.id = c.user_id
      WHERE c.photo_status = 'live'
        AND NOT c.paused
        AND NOT p.banned
        AND (p_scope_year IS NULL OR c.year = p_scope_year)
        AND (p_scope_dept IS NULL OR c.dept = p_scope_dept)
        AND (p_scope_section IS NULL OR c.section = p_scope_section)
        AND c.duels >= 10
      ORDER BY c.elo DESC
      LIMIT 50
    ) t;
  END IF;

  -- Kindness Rule for Candidate: If candidate rank > 50, show percentile tier instead of bottom ranking
  IF v_caller_role = 'boy' THEN
    SELECT rank INTO v_my_rank
    FROM (
      SELECT c.user_id, ROW_NUMBER() OVER (ORDER BY c.elo DESC) AS rank
      FROM candidates c
      JOIN profiles p ON p.id = c.user_id
      WHERE c.photo_status = 'live' AND NOT c.paused AND NOT p.banned
    ) r
    WHERE r.user_id = v_uid;

    IF v_my_rank IS NOT NULL THEN
      IF v_my_rank <= 50 THEN
        v_my_card := jsonb_build_object(
          'rank_exact', v_my_rank,
          'is_top50', true
        );
      ELSE
        v_percentile := round((v_my_rank::numeric / greatest(v_total_candidates, 1)::numeric) * 100);
        v_my_card := jsonb_build_object(
          'tier_display', 'Top ' || v_percentile || '%',
          'is_top50', false
        );
      END IF;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'top50', v_top50,
    'total_candidates', v_total_candidates,
    'my_standing', v_my_card
  );
END;
$$;

-- 8. Get Hall of Fame RPC
CREATE OR REPLACE FUNCTION get_hall_of_fame()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_overall JSONB;
  v_year_winners JSONB;
  v_dept_winners JSONB;
BEGIN
  -- Overall Champion (exclude banned)
  SELECT row_to_json(t)::jsonb INTO v_overall
  FROM (
    SELECT c.user_id, c.stage_name, c.year, c.dept, c.section, c.photo_path, round(c.elo - 700) AS heat
    FROM candidates c
    JOIN profiles p ON p.id = c.user_id
    WHERE c.photo_status = 'live' AND NOT c.paused AND c.duels >= 10 AND NOT p.banned
    ORDER BY c.elo DESC
    LIMIT 1
  ) t;

  -- Year Winners (1, 2, 3, 4)
  SELECT coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_year_winners
  FROM (
    SELECT DISTINCT ON (c.year)
      c.year, c.user_id, c.stage_name, c.dept, c.section, c.photo_path, round(c.elo - 700) AS heat
    FROM candidates c
    JOIN profiles p ON p.id = c.user_id
    WHERE c.photo_status = 'live' AND NOT c.paused AND c.duels >= 10 AND NOT p.banned
    ORDER BY c.year ASC, c.elo DESC
  ) t;

  -- Dept Winners
  SELECT coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_dept_winners
  FROM (
    SELECT DISTINCT ON (c.dept)
      c.dept, c.user_id, c.stage_name, c.year, c.section, c.photo_path, round(c.elo - 700) AS heat
    FROM candidates c
    JOIN profiles p ON p.id = c.user_id
    WHERE c.photo_status = 'live' AND NOT c.paused AND c.duels >= 10 AND NOT p.banned
    ORDER BY c.dept ASC, c.elo DESC
  ) t;

  RETURN jsonb_build_object(
    'overall', v_overall,
    'years', v_year_winners,
    'departments', v_dept_winners
  );
END;
$$;

-- 9. Get My Stats RPC
CREATE OR REPLACE FUNCTION get_my_stats()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_role TEXT;
  v_candidate RECORD;
  v_voter RECORD;
  v_rank INT;
  v_total INT;
  v_today_votes INT := 0;
  v_climb INT := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT role INTO v_role FROM profiles WHERE id = v_uid;

  IF v_role = 'boy' THEN
    SELECT * INTO v_candidate FROM candidates WHERE user_id = v_uid;

    -- Calculate rank (exclude banned)
    SELECT rank, total INTO v_rank, v_total
    FROM (
      SELECT
        c.user_id,
        ROW_NUMBER() OVER (ORDER BY c.elo DESC) AS rank,
        COUNT(*) OVER () AS total
      FROM candidates c
      JOIN profiles p ON p.id = c.user_id
      WHERE c.photo_status = 'live' AND NOT c.paused AND NOT p.banned
    ) q
    WHERE q.user_id = v_uid;

    -- Picked times today
    SELECT count(*) INTO v_today_votes
    FROM votes
    WHERE (winner_id = v_uid OR loser_id = v_uid)
      AND created_at >= (now() - INTERVAL '24 hours');

    -- Climb in last 24h
    SELECT coalesce(sum(delta), 0) INTO v_climb
    FROM elo_events
    WHERE candidate_id = v_uid AND created_at >= (now() - INTERVAL '24 hours');

    RETURN jsonb_build_object(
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
      'win_rate', CASE WHEN v_candidate.duels > 0 THEN round((v_candidate.wins::numeric / v_candidate.duels::numeric) * 100) ELSE 0 END,
      'paused', v_candidate.paused,
      'rank_exact', CASE WHEN v_rank <= 50 THEN v_rank ELSE NULL END,
      'tier_display', CASE WHEN v_rank > 50 THEN 'Top ' || round((v_rank::numeric / greatest(v_total, 1)::numeric) * 100) || '%' ELSE NULL END,
      'picked_today', v_today_votes,
      'climb_heat_today', v_climb
    );

  ELSIF v_role = 'girl' THEN
    SELECT * INTO v_voter FROM voters WHERE user_id = v_uid;

    RETURN jsonb_build_object(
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
  ELSE
    RETURN jsonb_build_object('role', NULL);
  END IF;
END;
$$;
