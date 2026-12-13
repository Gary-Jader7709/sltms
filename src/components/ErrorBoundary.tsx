import { Component, type ErrorInfo, type ReactNode } from 'react';
import { STORAGE_KEY } from '../services/storage';

/** 畫面發生未預期錯誤時顯示可復原的提示，避免整個系統變成空白頁（QA-14） */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('SLTMS 畫面錯誤', error, info.componentStack); }
  render() {
    if (!this.state.error) return this.props.children;
    const resetData = () => {
      if (!window.confirm || window.confirm('確定要清除本機資料並重新產生展示資料嗎？')) {
        try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
        window.location.hash = '#/dashboard';
        window.location.reload();
      }
    };
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-slate-800 dark:bg-slate-950 dark:text-slate-200">
        <div className="max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h1 className="text-lg font-semibold">畫面發生錯誤</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">系統遇到未預期的錯誤，資料仍保存在瀏覽器中。可先回到儀表板；若持續發生，可能是本機資料損毀，可清除後重新產生展示資料。</p>
          <p className="mt-2 break-words rounded bg-slate-100 p-2 font-mono text-xs dark:bg-slate-800">{this.state.error.message}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button className="rounded-lg bg-brand-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-brand-800" onClick={() => { window.location.hash = '#/dashboard'; window.location.reload(); }}>回到儀表板</button>
            <button className="rounded-lg border border-red-300 px-3.5 py-2 text-sm font-medium text-red-700 hover:bg-red-50" onClick={resetData}>清除本機資料並重新開始</button>
          </div>
        </div>
      </div>
    );
  }
}
