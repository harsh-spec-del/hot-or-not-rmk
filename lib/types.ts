export type Role = "boy" | "girl";

export interface Department {
  code: string;
  label: string;
  active: boolean;
}

export interface Candidate {
  user_id: string;
  stage_name: string;
  year: number;
  dept: string;
  section: string;
  photo_path: string;
  photo_status: "pending" | "live" | "rejected" | "hidden";
  elo: number;
  duels: number;
  wins: number;
  paused: boolean;
}

export interface Voter {
  user_id: string;
  alias: string;
  year: number;
  dept: string;
  section: string;
  energy_left: number;
  cooldown_until: string | null;
  streak: number;
  xp: number;
  level: number;
  arena_year: number | null;
  arena_dept: string | null;
  arena_section: string | null;
}

export interface CandidateSummary {
  id: string;
  stage_name: string;
  photo_path: string;
  year: number;
  dept: string;
  section: string;
}

export interface DuelResponse {
  status: "READY" | "EMPTY" | "COOLDOWN";
  duel_id?: string;
  energy_left?: number;
  cooldown_until?: string | null;
  message?: string;
  is_golden?: boolean;
  is_boss?: boolean;
  boy_left?: CandidateSummary;
  boy_right?: CandidateSummary;
}

export interface VoteResult {
  success: boolean;
  winner_id: string;
  loser_id: string;
  winner_heat: number;
  loser_heat: number;
  winner_delta: number;
  loser_delta: number;
  is_upset: boolean;
  crowd_pct: number;
  energy_left: number;
  cooldown_until: string | null;
  xp: number;
  level: number;
}

export interface LeaderboardItem {
  user_id: string;
  stage_name: string;
  year: number;
  dept: string;
  section: string;
  photo_path: string;
  heat: number;
  duels: number;
  wins: number;
  period_delta: number;
  rank: number;
}

export interface HallOfFame {
  overall: LeaderboardItem | null;
  years: LeaderboardItem[];
  departments: LeaderboardItem[];
}
