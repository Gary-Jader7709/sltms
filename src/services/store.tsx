// ===== 全域資料存放區：所有模組共用同一份 AppState =====
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AppState, Role } from '../types';
import { createSeedState } from '../data/seed';
import { localStorageAdapter } from './storage';
import { advanceProgress, BizError, checkDelays } from '../logic/ops';
import { uid } from '../utils/id';

export interface Toast { id: string; kind: 'success' | 'error' | 'info' | 'warning'; text: string }

interface StoreValue {
  state: AppState;
  role: Role;
  setRole: (r: Role) => void;
  driverIdentity: string;
  setDriverIdentity: (id: string) => void;
  now: () => string;
  /** 執行業務操作：成功則寫入、記錄操作紀錄、持久化；失敗顯示錯誤並維持原資料 */
  run: <T = void>(action: string, target: string, fn: (s: AppState) => AppState | [AppState, T], success?: string | ((r: T) => string)) => { ok: boolean; result?: T };
  replaceState: (s: AppState, action: string) => void;
  resetDemo: () => void;
  toasts: Toast[];
  toast: (kind: Toast['kind'], text: string) => void;
  dismissToast: (id: string) => void;
  autoSim: boolean;
  setAutoSim: (b: boolean) => void;
  revealPII: (target: string) => void;
}

const Ctx = createContext<StoreValue | null>(null);
const ROLE_KEY = 'sltms:role';

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(() => {
    const loaded = localStorageAdapter.load();
    const st = loaded ?? createSeedState();
    return checkDelays(st, new Date().toISOString());
  });
  const [role, setRoleState] = useState<Role>(() => (localStorage.getItem(ROLE_KEY) as Role) || '管理人員');
  const [driverIdentity, setDriverIdentity] = useState('D001');
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [autoSim, setAutoSim] = useState(false);
  const stateRef = useRef(state);
  stateRef.current = state;
  const roleRef = useRef(role);
  roleRef.current = role;

  useEffect(() => { localStorageAdapter.save(state); }, [state]);

  const toast = useCallback((kind: Toast['kind'], text: string) => {
    const id = uid();
    setToasts((t) => [...t.slice(-3), { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 6000 : 3500);
  }, []);
  const dismissToast = useCallback((id: string) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const now = useCallback(() => new Date().toISOString(), []);

  const withAudit = (s: AppState, action: string, target: string): AppState => ({
    ...s, auditLogs: [{ id: uid(), time: new Date().toISOString(), role: roleRef.current, action, target }, ...s.auditLogs].slice(0, 500),
  });

  const run = useCallback<StoreValue['run']>((action, target, fn, success) => {
    try {
      const out = fn(stateRef.current);
      const [next, result] = Array.isArray(out) ? out : [out, undefined];
      const withLog = withAudit(next, action, target);
      stateRef.current = withLog;
      setState(withLog);
      if (success) toast('success', typeof success === 'function' ? success(result as never) : success);
      return { ok: true, result: result as never };
    } catch (e) {
      if (e instanceof BizError) toast('error', e.message);
      else { console.error(e); toast('error', `系統錯誤：${(e as Error).message}`); }
      return { ok: false };
    }
  }, [toast]);

  const replaceState = useCallback((s: AppState, action: string) => {
    const next = withAudit(s, action, '全系統資料');
    stateRef.current = next;
    setState(next);
  }, []);

  const resetDemo = useCallback(() => {
    const fresh = createSeedState(new Date().toISOString());
    stateRef.current = fresh;
    setState(withAudit(fresh, '重置展示資料', '全系統資料'));
    toast('success', '已還原為初始展示資料');
  }, [toast]);

  const setRole = useCallback((r: Role) => {
    localStorage.setItem(ROLE_KEY, r);
    setRoleState(r);
    roleRef.current = r;
    setState((s) => withAudit(s, '切換使用角色', r));
  }, []);

  const revealPII = useCallback((target: string) => {
    setState((s) => withAudit(s, '檢視完整個人資料', target));
  }, []);

  // 每 60 秒檢查逾期
  useEffect(() => {
    const t = setInterval(() => setState((s) => checkDelays(s, new Date().toISOString())), 60000);
    return () => clearInterval(t);
  }, []);

  // 自動模擬配送：每 3 秒推進所有配送中貨物
  useEffect(() => {
    if (!autoSim) return;
    const t = setInterval(() => {
      setState((s) => {
        const nowIso = new Date().toISOString();
        let next = s;
        for (const sh of s.shipments) {
          if (sh.status === '配送中' || (sh.status === '配送延遲' && sh.departedAt)) {
            try { next = advanceProgress(next, sh.id, 4 + Math.random() * 6, nowIso); } catch { /* skip */ }
          }
        }
        return next;
      });
    }, 3000);
    return () => clearInterval(t);
  }, [autoSim]);

  const value = useMemo<StoreValue>(() => ({
    state, role, setRole, driverIdentity, setDriverIdentity, now, run, replaceState, resetDemo, toasts, toast, dismissToast, autoSim, setAutoSim, revealPII,
  }), [state, role, setRole, driverIdentity, now, run, replaceState, resetDemo, toasts, toast, dismissToast, autoSim, revealPII]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useStore must be used within StoreProvider');
  return v;
}

// ---------- 簡易 hash 路由（相容 GitHub Pages） ----------
export type PageKey = 'dashboard' | 'shipments' | 'dispatch' | 'fleet' | 'tracking' | 'exceptions' | 'analytics' | 'demo' | 'data' | 'driver';
export function parseHash(): { page: PageKey; params: URLSearchParams } {
  const h = window.location.hash.replace(/^#\/?/, '');
  const [p, q] = h.split('?');
  return { page: ((p || 'dashboard') as PageKey), params: new URLSearchParams(q ?? '') };
}
export function navigate(page: PageKey, params?: Record<string, string>) {
  const q = params ? `?${new URLSearchParams(params).toString()}` : '';
  window.location.hash = `#/${page}${q}`;
}
export function useRoute() {
  const [route, setRoute] = useState(parseHash);
  useEffect(() => {
    const h = () => setRoute(parseHash());
    window.addEventListener('hashchange', h);
    return () => window.removeEventListener('hashchange', h);
  }, []);
  return route;
}
