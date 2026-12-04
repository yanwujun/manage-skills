import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/** 顶层错误边界：任一视图崩溃时显示可恢复页面，而不是整窗白屏。 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('界面渲染失败', error, info.componentStack);
  }

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div
        style={{
          padding: 32,
          minHeight: '100vh',
          background: 'var(--msk-bg-canvas, #ffffff)',
          color: 'var(--msk-text-primary, #1f2328)',
          fontFamily: 'system-ui, "Microsoft YaHei", sans-serif',
        }}
      >
        <h1 style={{ fontSize: 20, marginBottom: 12 }}>界面渲染失败</h1>
        <p style={{ color: 'var(--msk-text-secondary, #59636e)', marginBottom: 12 }}>
          某个视图出错，应用其余数据未受影响。可以重新加载后再试。
        </p>
        <pre
          style={{
            padding: 12,
            background: 'var(--msk-bg-surface, #f5f5f5)',
            border: '1px solid var(--msk-border-default, #d0d7de)',
            borderRadius: 6,
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
            maxHeight: 240,
            overflow: 'auto',
          }}
        >
          {error.message}
        </pre>
        <button
          type="button"
          onClick={() => window.location.reload()}
          style={{
            marginTop: 16,
            padding: '8px 16px',
            cursor: 'pointer',
            color: 'inherit',
            background: 'var(--msk-bg-surface, #f5f5f5)',
            border: '1px solid var(--msk-border-default, #d0d7de)',
            borderRadius: 6,
          }}
        >
          重新加载
        </button>
      </div>
    );
  }
}