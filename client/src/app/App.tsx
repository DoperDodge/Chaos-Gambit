import { useEffect } from 'react';
import { useRouter } from './router';
import { applyDocumentSettings, useSettings } from './settings';
import { ErrorBoundary } from './ErrorBoundary';
import { unlockAudio } from '../fx/sfx';
import { Home } from '../screens/Home';
import { LocalScreen } from '../screens/Local';
import { SettingsScreen } from '../screens/Settings';
import { CreditsScreen } from '../screens/Credits';
import { Placeholder } from '../screens/Placeholder';
import { LobbyScreen } from '../screens/Lobby';
import { OnlineGameScreen } from '../screens/OnlineGame';
import {
  connect,
  createLobby,
  joinLobby,
  refreshPublicLobbies,
  renameOnline,
  useOnline,
} from '../net/online';
import { PublicLobbies } from '../screens/PublicLobbies';

export function App() {
  const route = useRouter((s) => s.route);
  const status = useOnline((s) => s.status);
  const notice = useOnline((s) => s.notice);
  const name = useSettings((s) => s.name);

  useEffect(() => {
    applyDocumentSettings();
    connect();
    const unlock = () => {
      unlockAudio();
      window.removeEventListener('pointerdown', unlock);
    };
    window.addEventListener('pointerdown', unlock);
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);

  // Keep the server's copy of our display name current (debounced).
  useEffect(() => {
    const t = window.setTimeout(() => renameOnline(), 600);
    return () => window.clearTimeout(t);
  }, [name]);

  useEffect(() => {
    if (route.name === 'home' && status === 'online') refreshPublicLobbies();
  }, [route.name, status]);

  let screen;
  switch (route.name) {
    case 'home':
      screen = (
        <Home
          online={status === 'online'}
          onCreateLobby={() => createLobby()}
          onJoinLobby={(code) => joinLobby(code)}
          notice={notice}
          publicList={<PublicLobbies />}
        />
      );
      break;
    case 'lobby':
      screen = <LobbyScreen code={route.code} />;
      break;
    case 'game':
      screen = <OnlineGameScreen code={route.code} />;
      break;
    case 'local':
      screen = <LocalScreen />;
      break;
    case 'settings':
      screen = <SettingsScreen onBack={() => window.history.back()} />;
      break;
    case 'credits':
      screen = <CreditsScreen />;
      break;
    case 'codex':
      screen = <Placeholder title="Codex" body="All 250 cards will be browsable here." />;
      break;
    case 'sandbox':
      screen = <Placeholder title="Sandbox" body="Developer sandbox arrives with the card framework." />;
      break;
    case 'howto':
      screen = <Placeholder title="How to play" body="Coming soon." />;
      break;
  }
  return <ErrorBoundary>{screen}</ErrorBoundary>;
}
