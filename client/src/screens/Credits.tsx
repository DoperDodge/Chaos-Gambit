import { BackButton } from './BackButton';
import styles from './Page.module.css';

export function CreditsScreen() {
  return (
    <div className={styles.root}>
      <div className={styles.head}>
        <BackButton />
        <h1>Credits</h1>
      </div>
      <section className={`panel ${styles.section} ${styles.prose}`}>
        <h2>Chaos Gambit</h2>
        <p>Design and direction by Ulo (DoperDodge). Built with Claude Code.</p>
        <h2>Art &amp; sound</h2>
        <ul>
          <li>Chess pieces: the “Chaos” and “Minimal” sets were drawn for this project as inline SVG.</li>
          <li>
            Card art: original 16×16 pixel art drawn for this project (in code, no image files), framed by
            rarity and class colour.
          </li>
          <li>Sound effects are synthesized in the browser with the Web Audio API — no audio files.</li>
          <li>Fonts: your device’s system fonts.</li>
        </ul>
        <h2>Open-source software</h2>
        <ul>
          <li>React, React DOM (MIT)</li>
          <li>Zustand (MIT)</li>
          <li>Framer Motion (MIT)</li>
          <li>Vite (MIT), TypeScript (Apache-2.0)</li>
          <li>Express (MIT), ws (MIT), zod (MIT)</li>
          <li>chess.js (BSD-2-Clause) — used only in tests as a rules oracle, never shipped</li>
        </ul>
      </section>
    </div>
  );
}
