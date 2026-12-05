import { Component, type ErrorInfo, type ReactNode } from 'react';
import { go } from './router';

interface Props {
  children: ReactNode;
  /**
   * Rendered instead of the full-page error. `null` hides a broken decorative layer (VFX, banners)
   * so a presentation bug never takes the board down with it.
   */
  fallback?: ReactNode;
  /** Shown in the console to say which part failed. */
  name?: string;
}

interface State {
  error: Error | null;
}

/** Catches render errors so a bug in one screen (or one layer) never leaves a blank page. */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`UI error${this.props.name ? ` in ${this.props.name}` : ''}`, error, info.componentStack);
  }

  override render() {
    if (!this.state.error) return this.props.children;
    if (this.props.fallback !== undefined) return this.props.fallback;
    return (
      <div style={{ padding: 24, maxWidth: 520, margin: '10vh auto', textAlign: 'center' }} role="alert">
        <h1 style={{ fontSize: 22, marginBottom: 8 }}>Something went sideways.</h1>
        <p style={{ color: 'var(--text-2)' }}>
          The game hit an unexpected error. An online game keeps running on the server: reload to rejoin it.
        </p>
        <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, color: 'var(--text-3)' }}>
          {this.state.error.message}
        </pre>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
          <button className="btn btn-primary" onClick={() => window.location.reload()}>
            Reload
          </button>
          <button
            className="btn"
            onClick={() => {
              this.setState({ error: null });
              go({ name: 'home' });
            }}
          >
            Home
          </button>
        </div>
      </div>
    );
  }
}
