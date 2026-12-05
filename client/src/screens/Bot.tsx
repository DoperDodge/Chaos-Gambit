import { useEffect } from 'react';
import { MODES, botLevel } from '@cg/shared';
import { useSession, endSession, resumeLocal, suspendLocal } from '../app/game';
import { go } from '../app/router';
import { useLocalClock } from '../app/localClock';
import { startBotGame, useBot } from '../bot/driver';
import { Clock } from '../game/Clock';
import { GameScreen } from './Game';
import styles from './Bot.module.css';

/** "The bot is thinking" in its player bar (dots only animate without reduced motion). */
function Thinking() {
  return (
    <span className={styles.thinking} role="status" aria-label="The bot is thinking">
      <span className={styles.dots} aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      thinking
    </span>
  );
}

/** Play against the bot (M9): the engine runs here, the bot in a worker. */
export function BotScreen() {
  const kind = useSession((s) => s.kind);
  const view = useSession((s) => s.view);
  const local = useSession((s) => s.local);
  const bot = useSession((s) => s.bot);
  const clock = useLocalClock((s) => s.clock);
  const thinking = useBot((s) => s.thinking);

  useEffect(() => {
    if (kind !== 'bot') go({ name: 'home' }, true);
  }, [kind]);
  // Away from the board (back arrow, Home, Settings) the clock stops and the bot waits.
  useEffect(() => {
    resumeLocal();
    return () => suspendLocal();
  }, []);
  if (kind !== 'bot' || !view || !local || !bot) return null;

  const mode = MODES.find((m) => m.id === local.config.mode)?.name ?? 'Normal';
  const level = botLevel(bot.level);
  return (
    <GameScreen
      title={`vs ${level.name} bot · ${mode}`}
      onLeave={() => {
        // an unfinished game stays on this device: Home offers to resume it
        if (view.result) endSession();
        go({ name: 'home' });
      }}
      leaveBody="The game waits for you: resume it from the home screen (until you start another one)."
      onRematch={() => startBotGame({ ...local.config }, bot.level, bot.color)}
      panelRight={(side) => (
        <>
          {side === bot.side && thinking && !view.result && <Thinking />}
          {clock && clock.side === side && (
            <Clock msLeft={clock.msLeft} receivedAt={clock.receivedAt} kind={clock.kind} />
          )}
        </>
      )}
    />
  );
}
