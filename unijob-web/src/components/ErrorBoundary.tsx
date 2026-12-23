import { Component, type ErrorInfo, type ReactNode } from 'react';

/** Last resort for render errors and page chunks that cannot be loaded: a message instead of a blank page. */
export default class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Render error:', error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="flex min-h-screen flex-col items-center justify-center px-4 text-center">
        <h1 className="text-xl font-bold">Trang gặp lỗi</h1>
        <p className="mt-2 text-sm text-[var(--color-muted-foreground)]">
          Kiểm tra kết nối mạng rồi tải lại trang.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-4 rounded-xl bg-[var(--color-primary)] px-5 py-2.5 text-sm font-medium text-white hover:opacity-90"
        >
          Tải lại trang
        </button>
      </div>
    );
  }
}
