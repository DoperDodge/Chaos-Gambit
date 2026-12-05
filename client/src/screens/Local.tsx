import { useEffect } from 'react';
import { useSession, startLocalGame, endSession, resumeLocal, suspendLocal } from '../app/game';
import { go } from '../app/router';
import { MODES } from '@cg/shared';
import { GameScreen } from './Game';
import { Clock } from '../game/Clock';
import { useLocalClock } from '../app/localClock';

/** Pass & play: both seats on this device; the engine runs in the browser. */
export function LocalScreen() {
  const kind = useSession((s) => s.kind);
  const view = useSession((s) => s.view);
  const local = useSession((s) => s.local);
  const clock = useLocalClock((s) => s.clock);

  useEffect(() => {
    if (kind !== 'local') go({ name: 'home' }, true);
  }, [kind]);
  // Away from the board (back arrow, Home, Settings) the game waits for you.
  useEffect(() => {
    resumeLocal();
    return () => suspendLocal();
  }, []);
  if (kind !== 'local' || !view || !local) return null;

  const mode = MODES.find((m) => m.id === local.config.mode)?.name ?? 'Normal';
  return (
    <GameScreen
      title={`Pass & play · ${mode}`}
      onLeave={() => {
        // an unfinished game stays on this device: Home offers to resume it
        if (view.result) endSession();
        go({ name: 'home' });
      }}
      leaveBody="The game waits for you: resume it from the home screen (until you start another one)."
      onRematch={() => startLocalGame({ ...local.config }, useSession.getState().names)}
      panelRight={(side) =>
        clock && clock.side === side ? (
          <Clock msLeft={clock.msLeft} receivedAt={clock.receivedAt} kind={clock.kind} />
        ) : null
      }
    />
  );
}
