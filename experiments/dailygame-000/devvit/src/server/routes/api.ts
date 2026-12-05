import { context, redis, reddit } from '@devvit/web/server';
import { Hono } from 'hono';
import type { CommunityStats, ErrorResponse, InitResponse, SubmitResponse } from '../../shared/api';
import { createPuzzle, evaluatePlan, scorePlan, solvePuzzle } from '../../shared/engine';
import { emptyStats, recordDailyResult, type DailyResult, type PlayerStats } from '../../shared/state';

export const api = new Hono();

const parseJson = <T>(value: string | undefined, fallback: T): T => {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
};

const getIdentity = async (): Promise<{ postId: string; username: string }> => {
  const postId = context.postId;
  if (!postId) throw new Error('This challenge must run inside a Reddit post.');
  const username = (await reddit.getCurrentUsername()) ?? 'anonymous';
  return { postId, username };
};

const keyFor = (username: string, suffix: string): string =>
  `civic-grid:v2:user:${encodeURIComponent(username)}:${suffix}`;

const getCommunity = async (day: string): Promise<CommunityStats> => {
  const [completed, perfect] = await Promise.all([
    redis.get(`civic-grid:v2:day:${day}:completed`),
    redis.get(`civic-grid:v2:day:${day}:perfect`),
  ]);
  return {
    completed: completed ? Number.parseInt(completed, 10) : 0,
    perfect: perfect ? Number.parseInt(perfect, 10) : 0,
  };
};

api.get('/init', async (c) => {
  try {
    const { postId, username } = await getIdentity();
    const day = new Date().toISOString().slice(0, 10);
    const puzzle = createPuzzle(day);
    const [storedResult, storedStats, community] = await Promise.all([
      redis.get(keyFor(username, `result:${day}`)),
      redis.get(keyFor(username, 'stats')),
      getCommunity(day),
    ]);
    return c.json<InitResponse>({
      type: 'init',
      username,
      postId,
      puzzle,
      result: parseJson<DailyResult | null>(storedResult, null),
      stats: parseJson<PlayerStats>(storedStats, emptyStats()),
      community,
    });
  } catch (error) {
    return c.json<ErrorResponse>({ type: 'error', message: String(error) }, 400);
  }
});

api.post('/submit', async (c) => {
  try {
    const { username } = await getIdentity();
    const body = await c.req.json<{ ids?: unknown }>();
    if (!Array.isArray(body.ids) || body.ids.some((id) => typeof id !== 'number')) {
      return c.json<ErrorResponse>({ type: 'error', message: 'Project selection is invalid.' }, 400);
    }
    const ids = body.ids;
    const day = new Date().toISOString().slice(0, 10);
    const resultKey = keyFor(username, `result:${day}`);
    const existing = await redis.get(resultKey);
    if (existing) {
      const [statsValue, community] = await Promise.all([
        redis.get(keyFor(username, 'stats')),
        getCommunity(day),
      ]);
      return c.json<SubmitResponse>({
        type: 'result',
        result: parseJson<DailyResult>(existing, {} as DailyResult),
        stats: parseJson<PlayerStats>(statsValue, emptyStats()),
        community,
        alreadyCompleted: true,
      });
    }
    const puzzle = createPuzzle(day);
    const evaluation = evaluatePlan(puzzle, ids);
    if (!evaluation.valid) {
      return c.json<ErrorResponse>({
        type: 'error',
        message: evaluation.reason ?? 'The city needs a different plan.',
      }, 422);
    }
    const optimum = solvePuzzle(puzzle).people;
    const result: DailyResult = {
      day,
      ids: [...ids].sort((a, b) => a - b),
      evaluation,
      optimum,
      score: scorePlan(evaluation.people, optimum),
      perfect: evaluation.people === optimum,
    };
    const statsKey = keyFor(username, 'stats');
    const oldStats = parseJson<PlayerStats>(await redis.get(statsKey), emptyStats());
    const stats = recordDailyResult(oldStats, result);
    await Promise.all([
      redis.set(resultKey, JSON.stringify(result)),
      redis.set(statsKey, JSON.stringify(stats)),
      redis.incrBy(`civic-grid:v2:day:${day}:completed`, 1),
      result.perfect ? redis.incrBy(`civic-grid:v2:day:${day}:perfect`, 1) : Promise.resolve(0),
    ]);
    return c.json<SubmitResponse>({
      type: 'result',
      result,
      stats,
      community: await getCommunity(day),
      alreadyCompleted: false,
    });
  } catch (error) {
    console.error(`Civic Grid submit failed: ${String(error)}`);
    return c.json<ErrorResponse>({ type: 'error', message: 'The plan could not be recorded. Try again.' }, 400);
  }
});
