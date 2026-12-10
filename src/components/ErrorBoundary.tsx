import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

/** Last-resort guard so a render error shows a recovery screen instead of a blank page. */
export default class ErrorBoundary extends Component<Props, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Stripped from production builds by esbuild (`drop: ['console']`).
    console.error('UI crashed', error, info.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, fontFamily: 'system-ui, sans-serif', padding: 24, textAlign: 'center' }}>
        <h1 style={{ fontSize: 22, margin: 0 }}>Something went wrong</h1>
        <p style={{ margin: 0, opacity: 0.7 }}>An unexpected error occurred. Reloading usually fixes it.</p>
        <button
          onClick={() => window.location.reload()}
          style={{ padding: '10px 20px', borderRadius: 999, border: 0, background: '#2563eb', color: '#fff', fontWeight: 700, cursor: 'pointer' }}
        >
          Reload
        </button>
      </div>
    );
  }
}
