import { useEffect } from 'react';
import { useSession, startLocalGame, endSession } from '../app/game';
import { go } from '../app/router';
import { MODES } from '@cg/shared';
import { GameScreen } from './Game';

/** Pass & play: both seats on this device; the engine runs in the browser. */
export function LocalScreen() {
  const kind = useSession((s) => s.kind);
  const view = useSession((s) => s.view);
  const local = useSession((s) => s.local);

  useEffect(() => {
    if (kind !== 'local') go({ name: 'home' }, true);
  }, [kind]);
  if (kind !== 'local' || !view || !local) return null;

  const mode = MODES.find((m) => m.id === local.config.mode)?.name ?? 'Normal';
  return (
    <GameScreen
      title={`Pass & play · ${mode}`}
      onLeave={() => {
        endSession();
        go({ name: 'home' });
      }}
      onRematch={() => startLocalGame({ ...local.config }, useSession.getState().names)}
    />
  );
}
