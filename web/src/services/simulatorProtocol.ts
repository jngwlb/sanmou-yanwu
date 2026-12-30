import type { ReportRound, ReportSide } from '../../../sim/engine/lineup.mjs';

export interface SimHero {
  name: string;
  skills: string[];
  red: number;
  skillRed?: [number, number];
  grade?: number;
  spread: number[] | null;
}

export interface SimTeam {
  formation: string;
  heroes: SimHero[];
}

export interface HeroTotals {
  name: string;
  damage: number;
  healing: number;
}

export interface SkillNotes {
  none: string[];
  generic: string[];
}

export interface PairResult {
  battles: number;
  wins: number;
  losses: number;
  winRate: number;
  rounds: number;
  mine: HeroTotals[];
  theirs: HeroTotals[];
  notes: SkillNotes;
}

export interface FormationSearchResult {
  mine: SimTeam;
  originalWinRate: number;
  bestWinRate: number;
  tested: number;
  refined: number;
  notes: SkillNotes;
}

export interface MatchOpponent {
  weight: number;
  teams: SimTeam[];
}

export interface MatchCandidateResult {
  index: number;
  probability: number;
  pairRates: number[];
  opponents: { index: number; weight: number; probability: number }[];
}

export interface MatchResult {
  candidates: MatchCandidateResult[];
  observations: number;
  seeds: number;
  notes: SkillNotes;
}

export interface CommonTeamResult {
  index: number;
  winRate: number;
}

export interface BattleReportView {
  outcome: 'win' | 'loss' | 'draw';
  rounds: number;
  sides: [ReportSide, ReportSide];
  log: ReportRound[];
}

export interface SimulatorTasks {
  pair: { input: { mine: SimTeam; theirs: SimTeam }; output: PairResult };
  all: {
    input: { mine: SimTeam; teams: SimTeam[][] };
    output: { teams: CommonTeamResult[]; average: number; notes: SkillNotes };
  };
  formations: { input: { mine: SimTeam; theirs: SimTeam }; output: FormationSearchResult };
  match: {
    input: { candidates: SimTeam[][]; opponents: MatchOpponent[] };
    output: MatchResult;
  };
  report: { input: { mine: SimTeam; theirs: SimTeam; seed: number }; output: BattleReportView };
}

export type SimulatorTask = keyof SimulatorTasks;

export type SimulatorRequest = {
  [Task in SimulatorTask]: { id: number; task: Task; input: SimulatorTasks[Task]['input'] };
}[SimulatorTask];

export type SimulatorResponse =
  | { id: number; progress: { done: number; total: number; team?: CommonTeamResult } }
  | { id: number; output: unknown }
  | { id: number; error: string };
