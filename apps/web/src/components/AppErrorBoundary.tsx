import { Component, type ErrorInfo, type ReactNode } from "react";

interface AppErrorBoundaryProps {
  readonly children: ReactNode;
}

interface AppErrorBoundaryState {
  readonly hasError: boolean;
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  public override state: AppErrorBoundaryState = { hasError: false };

  public static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true };
  }

  public override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("[AppErrorBoundary] Uncaught UI error:", error, info.componentStack);
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  private handleBackToLobby = (): void => {
    if (window.location.hash !== "#/") {
      window.location.hash = "#/";
    }
    this.setState({ hasError: false });
  };

  public override render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 p-6 text-slate-100">
        <div
          role="alert"
          className="w-full max-w-md rounded-2xl border border-rose-500/50 bg-slate-900 p-6 text-center shadow-2xl"
        >
          <div className="text-xs font-semibold tracking-[0.2em] text-rose-400 uppercase">
            Đã xảy ra sự cố
          </div>
          <h1 className="mt-2 text-lg font-bold text-amber-50">
            Giao diện gặp lỗi bất ngờ
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-slate-300">
            Dữ liệu trận đấu của bạn vẫn được máy chủ lưu an toàn. Bạn có thể tải lại trang hoặc
            quay về Sảnh chờ để tiếp tục.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={this.handleReload}
              className="rounded-xl bg-amber-500 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400"
            >
              Tải lại trang
            </button>
            <button
              type="button"
              onClick={this.handleBackToLobby}
              className="rounded-xl border border-slate-700 px-5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
            >
              Quay về Sảnh chờ
            </button>
          </div>
        </div>
      </div>
    );
  }
}
