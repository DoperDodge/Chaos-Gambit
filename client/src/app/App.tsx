import { useEffect } from 'react';
import { useRouter } from './router';
import { applyDocumentSettings } from './settings';
import { ErrorBoundary } from './ErrorBoundary';
import { unlockAudio } from '../fx/sfx';
import { Home } from '../screens/Home';
import { LocalScreen } from '../screens/Local';
import { SettingsScreen } from '../screens/Settings';
import { CreditsScreen } from '../screens/Credits';
import { Placeholder } from '../screens/Placeholder';

export function App() {
  const route = useRouter((s) => s.route);

  useEffect(() => {
    applyDocumentSettings();
    const unlock = () => {
      unlockAudio();
      window.removeEventListener('pointerdown', unlock);
    };
    window.addEventListener('pointerdown', unlock);
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);

  let screen;
  switch (route.name) {
    case 'home':
      screen = <Home online={false} />;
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
    default:
      screen = <Home online={false} />;
  }
  return <ErrorBoundary>{screen}</ErrorBoundary>;
}
