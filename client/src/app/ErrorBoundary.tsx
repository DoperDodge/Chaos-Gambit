import { Component, type ErrorInfo, type ReactNode } from 'react';

interface State {
  error: Error | null;
}

/** Catches render errors so a bug in one screen never leaves a blank page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('UI error', error, info.componentStack);
  }

  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ padding: 24, maxWidth: 520, margin: '10vh auto', textAlign: 'center' }} role="alert">
        <h1 style={{ fontSize: 22, marginBottom: 8 }}>Something went sideways.</h1>
        <p style={{ color: 'var(--text-2)' }}>
          The game hit an unexpected error. Your online game keeps running on the server — reload to rejoin.
        </p>
        <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, color: 'var(--text-3)' }}>
          {this.state.error.message}
        </pre>
        <button className="btn btn-primary" onClick={() => window.location.reload()}>
          Reload
        </button>
      </div>
    );
  }
}
