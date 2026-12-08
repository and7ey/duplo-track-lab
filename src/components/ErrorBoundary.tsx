import { Component, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/** Ловит ошибки отрисовки, чтобы вместо пустого экрана был текст. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: unknown): void {
    console.error('Render error', error, info);
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <div style={{ padding: 24, fontFamily: 'sans-serif' }}>
          <h1>Ошибка отрисовки трека</h1>
          <pre
            style={{
              whiteSpace: 'pre-wrap',
              background: '#fff3f0',
              padding: 12,
              borderRadius: 8,
            }}
          >
            {this.state.error.stack ?? this.state.error.message}
          </pre>
          <button type="button" onClick={() => location.reload()}>
            Перезагрузить
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
