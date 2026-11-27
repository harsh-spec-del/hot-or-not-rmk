-- =====================================================================
-- HOT OR NOT · RMKEC - Migration 001: Initial Schema
-- =====================================================================

-- Enable pgcrypto for UUIDs and hashing
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Departments Taxonomy
CREATE TABLE IF NOT EXISTS taxonomy_departments (
  code TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true
);

-- Seed Initial Departments (TODO: verify against official RMKEC portal)
INSERT INTO taxonomy_departments (code, label, active) VALUES
  ('CSE', 'Computer Science and Engineering', true),
  ('IT', 'Information Technology', true),
  ('AIDS', 'Artificial Intelligence & Data Science', true),
  ('ECE', 'Electronics & Communication Engineering', true),
  ('EEE', 'Electrical & Electronics Engineering', true),
  ('MECH', 'Mechanical Engineering', true),
  ('CIVIL', 'Civil Engineering', true)
ON CONFLICT (code) DO NOTHING;

-- 2. System Profiles (Attached to auth.users)
CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('boy', 'girl')),
  email_canonical TEXT NOT NULL UNIQUE,
  banned BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Candidates (Boys)
CREATE TABLE IF NOT EXISTS candidates (
  user_id UUID PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  stage_name TEXT NOT NULL CHECK (char_length(stage_name) BETWEEN 3 AND 30),
  year SMALLINT NOT NULL CHECK (year BETWEEN 1 AND 4),
  dept TEXT NOT NULL REFERENCES taxonomy_departments(code),
  section CHAR(1) NOT NULL CHECK (section IN ('A','B','C','D','E','F')),
  photo_path TEXT,
  photo_status TEXT NOT NULL DEFAULT 'pending' CHECK (photo_status IN ('pending', 'live', 'rejected', 'hidden')),
  elo NUMERIC NOT NULL DEFAULT 1200.0,
  duels INT NOT NULL DEFAULT 0,
  wins INT NOT NULL DEFAULT 0,
  paused BOOLEAN NOT NULL DEFAULT false,
  photo_changed_at TIMESTAMPTZ DEFAULT now()
);

-- 4. Voters (Girls) - Completely private to each girl
CREATE TABLE IF NOT EXISTS voters (
  user_id UUID PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  alias TEXT NOT NULL UNIQUE CHECK (char_length(alias) BETWEEN 3 AND 30),
  year SMALLINT NOT NULL CHECK (year BETWEEN 1 AND 4),
  dept TEXT NOT NULL REFERENCES taxonomy_departments(code),
  section CHAR(1) NOT NULL CHECK (section IN ('A','B','C','D','E','F')),
  energy_left INT NOT NULL DEFAULT 50 CHECK (energy_left >= 0 AND energy_left <= 50),
  cooldown_until TIMESTAMPTZ,
  streak INT NOT NULL DEFAULT 0,
  last_active_date DATE,
  xp INT NOT NULL DEFAULT 0,
  level INT NOT NULL DEFAULT 1,
  reliability NUMERIC NOT NULL DEFAULT 1.0,
  arena_year SMALLINT CHECK (arena_year IS NULL OR arena_year BETWEEN 1 AND 4),
  arena_dept TEXT REFERENCES taxonomy_departments(code),
  arena_section CHAR(1) CHECK (arena_section IS NULL OR arena_section IN ('A','B','C','D','E','F'))
);

-- 5. Duels Issued (Ephemeral match tokens)
CREATE TABLE IF NOT EXISTS duels_issued (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  voter_id UUID NOT NULL REFERENCES voters(user_id) ON DELETE CASCADE,
  a_id UUID NOT NULL REFERENCES candidates(user_id) ON DELETE CASCADE,
  b_id UUID NOT NULL REFERENCES candidates(user_id) ON DELETE CASCADE,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '10 minutes'),
  consumed BOOLEAN NOT NULL DEFAULT false,
  CHECK (a_id <> b_id)
);

-- 6. Votes Record
CREATE TABLE IF NOT EXISTS votes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  voter_id UUID NOT NULL REFERENCES voters(user_id) ON DELETE CASCADE,
  winner_id UUID NOT NULL REFERENCES candidates(user_id) ON DELETE CASCADE,
  loser_id UUID NOT NULL REFERENCES candidates(user_id) ON DELETE CASCADE,
  pair_a UUID NOT NULL,
  pair_b UUID NOT NULL,
  weight NUMERIC NOT NULL DEFAULT 1.0,
  is_upset BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_voter_pair UNIQUE(voter_id, pair_a, pair_b),
  CHECK (pair_a < pair_b)
);

-- 7. Elo Event Logs
CREATE TABLE IF NOT EXISTS elo_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_id UUID NOT NULL REFERENCES candidates(user_id) ON DELETE CASCADE,
  delta NUMERIC NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 8. Candidate Reports
CREATE TABLE IF NOT EXISTS reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_id UUID NOT NULL REFERENCES candidates(user_id) ON DELETE CASCADE,
  reporter_voter_id UUID NOT NULL REFERENCES voters(user_id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (char_length(reason) >= 3),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_reporter_candidate UNIQUE (candidate_id, reporter_voter_id)
);

-- 9. Badges
CREATE TABLE IF NOT EXISTS badges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  target_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  badge_type TEXT NOT NULL,
  title TEXT NOT NULL,
  awarded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 10. Announcements
CREATE TABLE IF NOT EXISTS announcements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  priority INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 11. Application Config
CREATE TABLE IF NOT EXISTS app_config (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL
);

-- Seed app config with default admin and voting status
INSERT INTO app_config (key, value) VALUES
  ('system', '{"admin_email": "admin@rmkec.ac.in", "voting_enabled": true, "max_energy": 50, "cooldown_hours": 12}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- 12. Admin Audit Logs
CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_email TEXT NOT NULL,
  action TEXT NOT NULL,
  target_id TEXT,
  details JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Indexes for lightning fast lookups & 5k scale
CREATE INDEX IF NOT EXISTS idx_candidates_live_ranking
  ON candidates(year, dept, section, elo DESC)
  WHERE photo_status = 'live' AND NOT paused;

CREATE INDEX IF NOT EXISTS idx_candidates_overall_elo
  ON candidates(elo DESC)
  WHERE photo_status = 'live' AND NOT paused;

CREATE INDEX IF NOT EXISTS idx_votes_voter ON votes(voter_id);
CREATE INDEX IF NOT EXISTS idx_votes_winner ON votes(winner_id);
CREATE INDEX IF NOT EXISTS idx_votes_loser ON votes(loser_id);
CREATE INDEX IF NOT EXISTS idx_elo_events_created ON elo_events(created_at);
CREATE INDEX IF NOT EXISTS idx_elo_events_candidate ON elo_events(candidate_id, created_at);
CREATE INDEX IF NOT EXISTS idx_duels_issued_voter ON duels_issued(voter_id, expires_at) WHERE NOT consumed;
