import { Component, type ErrorInfo, type ReactNode } from 'react';
import * as Sentry from '@sentry/react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  detail?: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[ErrorBoundary]', error, info.componentStack);
    this.setState({ detail: `${error.name}: ${error.message}\n${(error.stack ?? '').split('\n').slice(1, 5).join('\n')}` });
    Sentry.captureException(error, {
      contexts: { react: { componentStack: info.componentStack } },
    });
  }

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen flex items-center justify-center bg-[#070709] text-white p-6">
        <div className="tvos-glass-elevated w-full max-w-md rounded-3xl border border-white/15 p-6 text-center space-y-4 shadow-2xl">
          <h1 className="font-display text-xl font-bold tracking-tight text-white">
            Something went wrong
          </h1>
          <p className="text-sm text-[#9CA3AF]">
            An unexpected error occurred and has been reported. Reload the page to continue listening.
          </p>
          {import.meta.env.DEV && this.state.detail && (
            <pre className="max-h-48 overflow-auto rounded-xl bg-black/50 p-3 text-left text-[10px] leading-snug text-white/80 whitespace-pre-wrap break-words">
              {this.state.detail}
            </pre>
          )}
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex h-11 items-center justify-center rounded-full bg-white px-6 text-sm font-semibold text-[#070709] hover:bg-white/90 transition-colors"
          >
            Reload Lyssnup
          </button>
        </div>
      </div>
    );
  }
}
