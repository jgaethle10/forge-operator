import type { Evaluation } from './engine';

export type DailyResult = {
  day: string;
  ids: number[];
  evaluation: Evaluation;
  optimum: number;
  score: number;
  perfect: boolean;
};

export type PlayerStats = {
  lastPlayedDay: string | null;
  streak: number;
  bestStreak: number;
  totalPlayed: number;
  totalPerfect: number;
};

export const emptyStats = (): PlayerStats => ({
  lastPlayedDay: null,
  streak: 0,
  bestStreak: 0,
  totalPlayed: 0,
  totalPerfect: 0,
});

export const previousUtcDay = (day: string): string => {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
};

export const recordDailyResult = (
  stats: PlayerStats,
  result: DailyResult
): PlayerStats => {
  if (stats.lastPlayedDay === result.day) return stats;
  const streak = stats.lastPlayedDay === previousUtcDay(result.day) ? stats.streak + 1 : 1;
  return {
    lastPlayedDay: result.day,
    streak,
    bestStreak: Math.max(stats.bestStreak, streak),
    totalPlayed: stats.totalPlayed + 1,
    totalPerfect: stats.totalPerfect + (result.perfect ? 1 : 0),
  };
};
