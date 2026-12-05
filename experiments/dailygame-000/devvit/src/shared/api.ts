import type { Puzzle } from './engine';
import type { DailyResult, PlayerStats } from './state';

export type CommunityStats = {
  completed: number;
  perfect: number;
};

export type InitResponse = {
  type: 'init';
  username: string;
  postId: string;
  puzzle: Puzzle;
  result: DailyResult | null;
  stats: PlayerStats;
  community: CommunityStats;
};

export type SubmitResponse = {
  type: 'result';
  result: DailyResult;
  stats: PlayerStats;
  community: CommunityStats;
  alreadyCompleted: boolean;
};

export type ErrorResponse = {
  type: 'error';
  message: string;
};
