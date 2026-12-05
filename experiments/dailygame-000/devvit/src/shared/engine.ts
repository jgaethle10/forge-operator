export type Project = {
  id: number;
  name: string;
  icon: string;
  cost: number;
  power: number;
  water: number;
  people: number;
};

export type Puzzle = {
  day: string;
  issue: string;
  signature: string;
  projects: Project[];
  budget: number;
  minPower: number;
  minWater: number;
};

export type Evaluation = {
  valid: boolean;
  reason?: string;
  cost: number;
  power: number;
  water: number;
  people: number;
};

export type Solution = {
  ids: number[];
  people: number;
  feasiblePlans: number;
};

const PROJECTS = [
  ['Solar Commons', '☀'],
  ['Waterworks', '≈'],
  ['Neighborhood Clinic', '+'],
  ['Food Gardens', '❧'],
  ['Transit Loop', '↻'],
  ['Flood Barrier', '▰'],
  ['Repair Workshop', '⚒'],
  ['Public Library', '▤'],
] as const;

const ISSUES = [
  'A hard summer is testing the city. Build a plan that keeps essential systems moving.',
  'New families are arriving. Expand carefully without leaving water or power behind.',
  'Storm season is close. Balance resilience, services, and a tight public budget.',
  'The old grid needs a fresh start. Choose three projects the whole city can rely on.',
  'The city has one building season. Make three choices that serve the most people.',
] as const;

const seedFrom = (value: string): number => {
  let seed = 2166136261;
  for (const character of value) {
    seed = Math.imul(seed ^ character.charCodeAt(0), 16777619) >>> 0;
  }
  return seed;
};

export const isUtcDay = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
};

export const createPuzzle = (day: string): Puzzle => {
  if (!isUtcDay(day)) throw new Error('day must be a real YYYY-MM-DD UTC date');
  let state = seedFrom(`civic-grid:${day}:v2`);
  const random = (limit: number): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 4294967296) * limit);
  };
  const projects = PROJECTS.map(([name, icon], id) => ({
    id,
    name,
    icon,
    cost: 2 + random(6),
    power: 1 + random(5),
    water: 1 + random(5),
    people: 5 + random(13),
  }));
  const reference: number[] = [];
  while (reference.length < 3) {
    const id = random(projects.length);
    if (!reference.includes(id)) reference.push(id);
  }
  const sum = (key: 'cost' | 'power' | 'water'): number =>
    reference.reduce((total, id) => total + (projects[id]?.[key] ?? 0), 0);
  return {
    day,
    issue: ISSUES[random(ISSUES.length)] ?? ISSUES[0],
    signature: seedFrom(`${day}:${state}`).toString(16).padStart(8, '0'),
    projects,
    budget: sum('cost') + random(2),
    minPower: Math.max(3, sum('power') - random(2)),
    minWater: Math.max(3, sum('water') - random(2)),
  };
};

export const evaluatePlan = (puzzle: Puzzle, ids: number[]): Evaluation => {
  const empty = { cost: 0, power: 0, water: 0, people: 0 };
  if (
    ids.length !== 3 ||
    new Set(ids).size !== 3 ||
    ids.some((id) => !Number.isInteger(id) || id < 0 || id >= puzzle.projects.length)
  ) {
    return { ...empty, valid: false, reason: 'Choose exactly three different projects.' };
  }
  const totals = ids.reduce(
    (result, id) => {
      const project = puzzle.projects[id];
      if (!project) return result;
      return {
        cost: result.cost + project.cost,
        power: result.power + project.power,
        water: result.water + project.water,
        people: result.people + project.people,
      };
    },
    empty
  );
  const valid =
    totals.cost <= puzzle.budget &&
    totals.power >= puzzle.minPower &&
    totals.water >= puzzle.minWater;
  if (valid) return { ...totals, valid: true };
  return { ...totals, valid: false, reason: 'The plan misses at least one city target.' };
};

export const solvePuzzle = (puzzle: Puzzle): Solution => {
  let people = -1;
  let feasiblePlans = 0;
  let ids: number[] = [];
  for (let first = 0; first < puzzle.projects.length - 2; first += 1) {
    for (let second = first + 1; second < puzzle.projects.length - 1; second += 1) {
      for (let third = second + 1; third < puzzle.projects.length; third += 1) {
        const candidate = [first, second, third];
        const result = evaluatePlan(puzzle, candidate);
        if (!result.valid) continue;
        feasiblePlans += 1;
        if (result.people > people) {
          people = result.people;
          ids = candidate;
        }
      }
    }
  }
  return { ids, people, feasiblePlans };
};

export const scorePlan = (people: number, optimum: number): number => {
  if (optimum <= 0 || people <= 0) return 0;
  const ratio = Math.min(1, people / optimum);
  return Math.round(500 + ratio * 500 + (ratio === 1 ? 150 : 0));
};
