import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button, Card } from './ui';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
  stack: string;
  reported: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  override state: State = {
    hasError: false,
    message: '',
    stack: '',
    reported: false,
  };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return {
      hasError: true,
      message: error.message || 'An unexpected error occurred',
      stack: error.stack || '',
    };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('UI ErrorBoundary caught:', error, info);
  }

  handleReport = () => {
    const report = `URL: ${window.location.href}\nError: ${this.state.message}\n\n${this.state.stack}`;
    void navigator.clipboard?.writeText(report).catch(() => undefined);
    this.setState({ reported: true });
  };

  override render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-background">
        <Card className="max-w-lg w-full space-y-4">
          <h1 className="font-headline text-headline-md text-surface-on-surface">
            Something went wrong
          </h1>
          <p className="text-body-sm text-surface-variant">{this.state.message}</p>
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => window.location.reload()}>Reload page</Button>
            <Button variant="secondary" onClick={this.handleReport}>
              {this.state.reported ? 'Diagnostic copied' : 'Report issue'}
            </Button>
          </div>
        </Card>
      </div>
    );
  }
}
