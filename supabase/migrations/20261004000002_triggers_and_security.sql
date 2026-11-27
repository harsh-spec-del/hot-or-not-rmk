-- =====================================================================
-- HOT OR NOT · RMKEC - Migration 002: Triggers, RLS, and Security
-- =====================================================================

-- 1. Helper function to check if current user is admin
CREATE OR REPLACE FUNCTION is_admin()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_admin_email TEXT;
  v_user_email TEXT;
BEGIN
  SELECT value->>'admin_email' INTO v_admin_email
  FROM app_config
  WHERE key = 'system';

  v_user_email := lower(trim(coalesce(
    current_setting('request.jwt.claims', true)::jsonb->>'email',
    ''
  )));

  IF v_admin_email IS NOT NULL AND v_user_email = lower(v_admin_email) THEN
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

-- 2. Domain Enforcement Trigger on auth.users
CREATE OR REPLACE FUNCTION check_rmkec_email_domain()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  clean_email TEXT;
  local_part TEXT;
  domain_part TEXT;
BEGIN
  clean_email := lower(trim(NEW.email));

  IF clean_email NOT LIKE '%@rmkec.ac.in' THEN
    RAISE EXCEPTION 'Access Denied: Only @rmkec.ac.in emails can register.';
  END IF;

  local_part := split_part(clean_email, '@', 1);
  domain_part := split_part(clean_email, '@', 2);

  IF domain_part <> 'rmkec.ac.in' THEN
    RAISE EXCEPTION 'Access Denied: Domain must be exactly rmkec.ac.in.';
  END IF;

  IF position('+' IN local_part) > 0 THEN
    RAISE EXCEPTION 'Access Denied: Email alias (+) is strictly disallowed.';
  END IF;

  NEW.email := clean_email;
  RETURN NEW;
END;
$$;

-- Drop trigger if exists and re-create on auth.users
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'auth' AND table_name = 'users') THEN
    DROP TRIGGER IF EXISTS tr_auth_users_domain_check ON auth.users;
    CREATE TRIGGER tr_auth_users_domain_check
      BEFORE INSERT OR UPDATE OF email ON auth.users
      FOR EACH ROW
      EXECUTE FUNCTION check_rmkec_email_domain();
  END IF;
END $$;

-- 3. Permanent Role Immutability Trigger on profiles
CREATE OR REPLACE FUNCTION check_role_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.role IS NOT NULL AND NEW.role <> OLD.role THEN
    IF NOT is_admin() THEN
      RAISE EXCEPTION 'Permission Denied: Assigned campus role is permanent and cannot be modified.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_profiles_role_immutable ON profiles;
CREATE TRIGGER tr_profiles_role_immutable
  BEFORE UPDATE OF role ON profiles
  FOR EACH ROW
  EXECUTE FUNCTION check_role_immutability();

-- Score columns are server-authoritative: only RPCs (definer) or admin may change elo/duels/wins.
CREATE OR REPLACE FUNCTION check_candidate_scores_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF (NEW.elo <> OLD.elo OR NEW.duels <> OLD.duels OR NEW.wins <> OLD.wins) AND NOT is_admin() THEN
    RAISE EXCEPTION 'Permission Denied: Scores are server-authoritative. Use cast_vote RPC.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_candidates_scores_immutable ON candidates;
CREATE TRIGGER tr_candidates_scores_immutable
  BEFORE UPDATE OF elo, duels, wins ON candidates
  FOR EACH ROW
  EXECUTE FUNCTION check_candidate_scores_immutable();

-- Voter energy/XP/streak/cooldown are server-authoritative: clients may only change arena_* via set_arena RPC.
CREATE OR REPLACE FUNCTION check_voter_scores_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF (coalesce(NEW.energy_left, -1) <> coalesce(OLD.energy_left, -1)
    OR coalesce(NEW.cooldown_until, now()) <> coalesce(OLD.cooldown_until, now())
    OR coalesce(NEW.xp, -1) <> coalesce(OLD.xp, -1)
    OR coalesce(NEW.level, -1) <> coalesce(OLD.level, -1)
    OR coalesce(NEW.streak, -1) <> coalesce(OLD.streak, -1)
    OR coalesce(NEW.reliability::text, '') <> coalesce(OLD.reliability::text, '')) AND NOT is_admin() THEN
    RAISE EXCEPTION 'Permission Denied: Voter energy/XP are server-authoritative. Use next_duel/cast_vote RPCs.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_voters_scores_immutable ON voters;
CREATE TRIGGER tr_voters_scores_immutable
  BEFORE UPDATE ON voters
  FOR EACH ROW
  EXECUTE FUNCTION check_voter_scores_immutable();

-- 4. Auto-Hide Candidate Trigger on 3 Distinct Reports
CREATE OR REPLACE FUNCTION tr_check_report_threshold()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_report_count INT;
BEGIN
  SELECT count(DISTINCT reporter_voter_id) INTO v_report_count
  FROM reports
  WHERE candidate_id = NEW.candidate_id;

  IF v_report_count >= 3 THEN
    UPDATE candidates
    SET photo_status = 'hidden'
    WHERE user_id = NEW.candidate_id
      AND photo_status <> 'hidden';

    INSERT INTO admin_audit_logs (admin_email, action, target_id, details)
    VALUES ('system', 'auto_hide_reported_candidate', NEW.candidate_id::text, jsonb_build_object('report_count', v_report_count));
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_auto_hide_on_reports ON reports;
CREATE TRIGGER tr_auto_hide_on_reports
  AFTER INSERT ON reports
  FOR EACH ROW
  EXECUTE FUNCTION tr_check_report_threshold();

-- 5. Enable Row Level Security (RLS) on all tables
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE voters ENABLE ROW LEVEL SECURITY;
ALTER TABLE duels_issued ENABLE ROW LEVEL SECURITY;
ALTER TABLE votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE elo_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE badges ENABLE ROW LEVEL SECURITY;
ALTER TABLE announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE taxonomy_departments ENABLE ROW LEVEL SECURITY;

-- 6. RLS Policies

-- taxonomy_departments: anyone authenticated can read
CREATE POLICY "Public read departments" ON taxonomy_departments
  FOR SELECT TO authenticated USING (active = true);

-- profiles: user reads own row; admin reads all
CREATE POLICY "Users read own profile" ON profiles
  FOR SELECT TO authenticated USING (id = auth.uid() OR is_admin());

CREATE POLICY "Users insert own profile" ON profiles
  FOR INSERT TO authenticated WITH CHECK (id = auth.uid());

CREATE POLICY "Admin update profiles" ON profiles
  FOR UPDATE TO authenticated USING (is_admin());

-- candidates:
-- Anyone can see live unpaused candidates
CREATE POLICY "Public read live candidates" ON candidates
  FOR SELECT TO authenticated
  USING (
    (photo_status = 'live' AND NOT paused)
    OR user_id = auth.uid()
    OR is_admin()
  );

-- Candidate can update their own non-score fields (scores locked via OLD comparison)
DROP POLICY IF EXISTS "Candidate update own row" ON candidates;
CREATE POLICY "Candidate update own row" ON candidates
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (
    user_id = auth.uid()
    AND elo = (SELECT c.elo FROM candidates c WHERE c.user_id = candidates.user_id)
    AND duels = (SELECT c.duels FROM candidates c WHERE c.user_id = candidates.user_id)
    AND wins = (SELECT c.wins FROM candidates c WHERE c.user_id = candidates.user_id)
    AND photo_status IN ('pending', 'live')
  );

-- voters: CRITICAL PRIVACY RULE: Boys can NEVER see girls!
-- Girls can ONLY see their own row
CREATE POLICY "Girls read own voter profile" ON voters
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR is_admin());

CREATE POLICY "Girls update own voter preferences" ON voters
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- duels_issued: Only assigned voter can access
CREATE POLICY "Voter read assigned duels" ON duels_issued
  FOR SELECT TO authenticated
  USING (voter_id = auth.uid());

-- votes: Only the voter herself can see her voting history
CREATE POLICY "Voter read own votes" ON votes
  FOR SELECT TO authenticated
  USING (voter_id = auth.uid() OR is_admin());

-- reports: A girl can insert reports
CREATE POLICY "Voter create report" ON reports
  FOR INSERT TO authenticated
  WITH CHECK (reporter_voter_id = auth.uid());

CREATE POLICY "Admin read reports" ON reports
  FOR SELECT TO authenticated
  USING (is_admin());

-- announcements: Anyone authenticated can read
CREATE POLICY "Public read announcements" ON announcements
  FOR SELECT TO authenticated
  USING (active = true);

-- badges: Anyone authenticated can read
CREATE POLICY "Public read badges" ON badges
  FOR SELECT TO authenticated
  USING (true);

-- app_config: Anyone can read system config; only admin can update
CREATE POLICY "Public read config" ON app_config
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "Admin update config" ON app_config
  FOR UPDATE TO authenticated
  USING (is_admin());

-- admin_audit_logs: Only admin
CREATE POLICY "Admin read logs" ON admin_audit_logs
  FOR SELECT TO authenticated
  USING (is_admin());
