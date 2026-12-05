import { navigateTo, showToast } from '@devvit/web/client';
import { StrictMode, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { InitResponse, SubmitResponse } from '../shared/api';
import { evaluatePlan } from '../shared/engine';
import type { DailyResult } from '../shared/state';
import { loadGame, submitPlan } from './api';
import './styles.css';

const ResultPanel = ({ game, result }: { game: InitResponse; result: DailyResult }) => {
  const blocks = game.puzzle.projects
    .map((project) => (result.ids.includes(project.id) ? '🟨' : '⬛'))
    .join('');
  const shareText = `Civic Grid ${result.day}\n${blocks}\n${result.evaluation.people}/${result.optimum} people · ${result.score} pts · 🔥 ${game.stats.streak}`;
  const copy = () => {
    void navigator.clipboard.writeText(shareText).then(
      () => showToast('Result copied — add it to the discussion!'),
      () => showToast('Copy was unavailable on this device.')
    );
  };
  const postId = game.postId.replace(/^t3_/, '');
  return (
    <section className="result-card" aria-live="polite">
      <p className="eyebrow">CITY PLAN RECORDED</p>
      <div className="result-score">{result.score}</div>
      <h2>{result.perfect ? 'A perfect civic plan.' : 'The city made it through.'}</h2>
      <p>
        Your projects serve <strong>{result.evaluation.people}</strong> people. Today’s best possible plan serves{' '}
        <strong>{result.optimum}</strong>.
      </p>
      <div className="share-grid" aria-label="Your eight-project result pattern">{blocks}</div>
      <div className="result-actions">
        <button className="primary" type="button" onClick={copy}>Copy result</button>
        <button className="quiet" type="button" onClick={() => navigateTo(`https://reddit.com/comments/${postId}`)}>Discuss</button>
      </div>
    </section>
  );
};

export const Game = () => {
  const [game, setGame] = useState<InitResponse | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    void loadGame().then(setGame, (error: Error) => setMessage(error.message));
  }, []);

  const preview = useMemo(
    () => game ? evaluatePlan(game.puzzle, selected) : null,
    [game, selected]
  );

  if (!game) {
    return <main className="loading"><div className="city-loader" /><p>{message || 'Opening today’s city…'}</p></main>;
  }

  const result = game.result;
  const choose = (id: number) => {
    if (result || submitting) return;
    setMessage('');
    setSelected((current) => {
      if (current.includes(id)) return current.filter((value) => value !== id);
      if (current.length === 3) {
        setMessage('Three projects are already selected. Remove one first.');
        return current;
      }
      return [...current, id];
    });
  };
  const submit = () => {
    setSubmitting(true);
    setMessage('');
    void submitPlan(selected).then(
      (response: SubmitResponse) => {
        setGame((current) => current ? {
          ...current,
          result: response.result,
          stats: response.stats,
          community: response.community,
        } : current);
        setSubmitting(false);
      },
      (error: Error) => {
        setMessage(error.message);
        setSubmitting(false);
      }
    );
  };

  return (
    <main className="game-shell">
      <header className="game-header">
        <div>
          <p className="eyebrow">EVERCRAFT · DAILY CITY PUZZLE</p>
          <h1>CIVIC <span>GRID</span></h1>
          <p className="day">{game.puzzle.day} UTC · GRID {game.puzzle.signature.toUpperCase()}</p>
        </div>
        <div className="streak" aria-label={`${game.stats.streak} day streak`}><b>🔥 {game.stats.streak}</b><small>DAY STREAK</small></div>
      </header>

      {result ? <ResultPanel game={game} result={result} /> : (
        <>
          <section className="brief">
            <p>{game.puzzle.issue}</p>
            <strong>Choose exactly three projects. Your first viable plan is final.</strong>
          </section>

          <section className="targets" aria-label="City targets">
            <div><small>BUDGET</small><b>{preview?.cost ?? 0} / {game.puzzle.budget}</b></div>
            <div><small>POWER</small><b>{preview?.power ?? 0} / {game.puzzle.minPower}+</b></div>
            <div><small>WATER</small><b>{preview?.water ?? 0} / {game.puzzle.minWater}+</b></div>
            <div><small>PEOPLE</small><b>{preview?.people ?? 0}</b></div>
          </section>

          <section className="project-grid" aria-label="Available city projects">
            {game.puzzle.projects.map((project) => {
              const active = selected.includes(project.id);
              return (
                <button
                  className={`project ${active ? 'selected' : ''}`}
                  type="button"
                  key={project.id}
                  aria-pressed={active}
                  onClick={() => choose(project.id)}
                >
                  <span className="project-icon" aria-hidden="true">{project.icon}</span>
                  <span className="project-name">{project.name}</span>
                  <span className="project-stats">${project.cost} · P{project.power} · W{project.water} · {project.people} people</span>
                </button>
              );
            })}
          </section>

          <p className="message" role="status">{message || `${selected.length} of 3 projects selected`}</p>
          <button className="submit-plan" type="button" disabled={selected.length !== 3 || submitting} onClick={submit}>
            {submitting ? 'RECORDING PLAN…' : 'COMMIT CITY PLAN'}
          </button>
        </>
      )}

      <footer>
        <span>{game.community.completed} planners today</span>
        <span>{game.community.perfect} perfect plans</span>
        <span>New grid at 00:00 UTC</span>
      </footer>
    </main>
  );
};

createRoot(document.getElementById('root')!).render(<StrictMode><Game /></StrictMode>);
