import { useEffect } from 'react';
import { routePath, useRouter } from './router';
import { applyDocumentSettings, useSettings } from './settings';
import { ErrorBoundary } from './ErrorBoundary';
import { unlockAudio } from '../fx/sfx';
import { Home } from '../screens/Home';
import { LocalScreen } from '../screens/Local';
import { BotScreen } from '../screens/Bot';
import { SettingsScreen } from '../screens/Settings';
import { CreditsScreen } from '../screens/Credits';
import { HowToScreen } from '../screens/HowTo';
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
import { SandboxScreen } from '../screens/Sandbox';
import { CodexScreen } from '../screens/Codex';
import { CodexPreviewScreen } from '../screens/CodexPreview';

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
    case 'bot':
      screen = <BotScreen />;
      break;
    case 'settings':
      screen = <SettingsScreen onBack={() => window.history.back()} />;
      break;
    case 'credits':
      screen = <CreditsScreen />;
      break;
    case 'codex':
      screen = <CodexScreen />;
      break;
    case 'preview':
      screen = <CodexPreviewScreen key={route.id} id={route.id} />;
      break;
    case 'sandbox':
      screen = <SandboxScreen />;
      break;
    case 'howto':
      screen = <HowToScreen />;
      break;
  }
  // keyed by route: going back or home from a broken screen gets a fresh boundary
  return <ErrorBoundary key={routePath(route)}>{screen}</ErrorBoundary>;
}
