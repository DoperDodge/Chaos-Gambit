import { useSettings, type AnimSpeed, type BoardTheme, type Settings as S } from '../app/settings';
import type { PieceSet } from '../board/PieceSvg';
import { BackButton } from './BackButton';
import styles from './Page.module.css';

function Seg<T extends string>(props: {
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className={styles.seg} role="radiogroup" aria-label={props.label}>
      {props.options.map(([v, l]) => (
        <button key={v} role="radio" aria-checked={props.value === v} onClick={() => props.onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  );
}

function Toggle(props: { k: keyof S; label: string; hint?: string }) {
  const value = useSettings((s) => s[props.k]) as boolean;
  const set = useSettings((s) => s.set);
  return (
    <div className={styles.field}>
      <span>
        {props.label}
        {props.hint && <small>{props.hint}</small>}
      </span>
      <button
        className={styles.switch}
        role="switch"
        aria-checked={value}
        aria-label={props.label}
        onClick={() => set(props.k, !value as never)}
      />
    </div>
  );
}

const THEMES: [BoardTheme, string, string, string][] = [
  ['arcane', 'Arcane', '#d8d2f0', '#7a6db5'],
  ['classic', 'Classic', '#ebecd0', '#779556'],
  ['walnut', 'Walnut', '#f0d9b5', '#b58863'],
  ['slate', 'Slate', '#d4dbe3', '#5f7287'],
  ['ember', 'Ember', '#f3d3b8', '#b4533a'],
];

export function SettingsScreen({ onBack }: { onBack?: () => void }) {
  const s = useSettings();
  return (
    <div className={styles.root}>
      <div className={styles.head}>
        <BackButton to={onBack} />
        <h1>Settings</h1>
      </div>
      <section className={`panel ${styles.section}`}>
        <h2>Animation</h2>
        <div className={styles.field}>
          <span>
            Animation speed<small>Reduced replaces motion with fades; Off shows results instantly.</small>
          </span>
          <Seg<AnimSpeed>
            label="Animation speed"
            value={s.animSpeed}
            options={[
              ['normal', 'Normal'],
              ['fast', 'Fast'],
              ['reduced', 'Reduced'],
              ['off', 'Off'],
            ]}
            onChange={(v) => s.set('animSpeed', v)}
          />
        </div>
      </section>
      <section className={`panel ${styles.section}`}>
        <h2>Board</h2>
        <div className={styles.field}>
          <span>Board theme</span>
          <div className={styles.swatches} role="radiogroup" aria-label="Board theme">
            {THEMES.map(([id, label, a, b]) => (
              <button
                key={id}
                className={styles.swatch}
                role="radio"
                aria-checked={s.boardTheme === id}
                aria-label={label}
                title={label}
                onClick={() => s.set('boardTheme', id)}
              >
                <i style={{ background: a }} />
                <i style={{ background: b }} />
                <i style={{ background: b }} />
                <i style={{ background: a }} />
              </button>
            ))}
          </div>
        </div>
        <div className={styles.field}>
          <span>Piece set</span>
          <Seg<PieceSet>
            label="Piece set"
            value={s.pieceSet}
            options={[
              ['chaos', 'Chaos'],
              ['minimal', 'Minimal'],
            ]}
            onChange={(v) => s.set('pieceSet', v)}
          />
        </div>
        <Toggle k="coordinates" label="Coordinates" />
        <Toggle k="showLegal" label="Show legal moves" />
        <Toggle k="autoFlipLocal" label="Flip board each turn" hint="Pass & play only." />
      </section>
      <section className={`panel ${styles.section}`}>
        <h2>Accessibility &amp; feel</h2>
        <Toggle k="colorblind" label="Colourblind mode" hint="Rarity and highlights use safer hues." />
        <Toggle k="largeTap" label="Large tap targets" />
        <Toggle k="haptics" label="Haptics" hint="Where the device supports vibration." />
        <Toggle k="sound" label="Sound effects" />
      </section>
    </div>
  );
}
