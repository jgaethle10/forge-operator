import { requestExpandedMode } from '@devvit/web/client';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

export const Splash = () => (
  <main className="splash">
    <div className="sun" aria-hidden="true" />
    <div className="skyline" aria-hidden="true"><i /><i /><i /><i /><i /><i /></div>
    <div className="splash-copy">
      <p className="eyebrow">TODAY’S 3-MINUTE CITY PUZZLE</p>
      <h1>CIVIC <span>GRID</span></h1>
      <p>Three projects. One tight budget. How many people can your city serve?</p>
      <button type="button" onClick={(event) => requestExpandedMode(event.nativeEvent, 'game')}>BUILD TODAY’S CITY <span>→</span></button>
    </div>
  </main>
);

createRoot(document.getElementById('root')!).render(<StrictMode><Splash /></StrictMode>);
