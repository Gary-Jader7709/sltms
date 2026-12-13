// ===== 全域資料存放區：所有模組共用同一份 AppState =====
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AppState, Role } from '../types';
import { createSeedState } from '../data/seed';
import { localStorageAdapter } from './storage';
import { advanceProgress, BizError, checkDelays, notify } from '../logic/ops';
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

const safeGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const safeSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* 儲存空間不可用時忽略 */ } };
export const DEMO_SESSION_KEYS = ['demo1', 'demo2', 'demo3'];
const clearDemoSession = () => { try { DEMO_SESSION_KEYS.forEach((k) => sessionStorage.removeItem(k)); } catch { /* ignore */ } };

/** 初始載入：讀取 LocalStorage；資料損毀或無法存取時改用展示資料並以通知告知（QA-11） */
function initialState(): AppState {
  const nowIso = new Date().toISOString();
  const loaded = localStorageAdapter.load();
  if (loaded.status === 'ok') return checkDelays(loaded.state, nowIso);
  let st = createSeedState(nowIso);
  if (loaded.status === 'corrupt') st = notify(st, { time: nowIso, level: 'danger', title: '偵測到本機資料損毀', message: `原因：${loaded.reason ?? '未知'}。已改用初始展示資料；若有 JSON 備份可至「資料與系統」匯入。`, link: '#/data' });
  if (loaded.status === 'unavailable') st = notify(st, { time: nowIso, level: 'warning', title: '瀏覽器儲存空間無法使用', message: '可能為無痕模式或已停用網站資料，本次操作在關閉頁面後不會保留。', link: '#/data' });
  return st;
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(initialState);
  const [role, setRoleState] = useState<Role>(() => {
    const r = safeGet(ROLE_KEY);
    return r === '管理人員' || r === '調度人員' || r === '配送司機' ? r : '管理人員';
  });
  const [driverIdentity, setDriverIdentity] = useState('D001');
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [autoSim, setAutoSim] = useState(false);
  // stateRef 永遠指向最新資料；所有寫入一律經過 commit，避免計時器與使用者操作互相覆蓋（QA-12）
  const stateRef = useRef(state);
  const roleRef = useRef(role);
  roleRef.current = role;
  const commit = useCallback((next: AppState) => { stateRef.current = next; setState(next); }, []);

  const toast = useCallback((kind: Toast['kind'], text: string) => {
    const id = uid();
    setToasts((t) => [...t.slice(-3), { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' || kind === 'warning' ? 6000 : 3500);
  }, []);

  // 寫入 LocalStorage；容量不足或無法使用時提示一次（QA-11）
  const saveWarned = useRef<string | null>(null);
  useEffect(() => {
    const r = localStorageAdapter.save(state);
    if (r === 'ok') { saveWarned.current = null; return; }
    if (saveWarned.current === r) return;
    saveWarned.current = r;
    toast('warning', r === 'quota' ? '瀏覽器儲存空間已滿，最新變更未能保存。請至「資料與系統」匯出備份後重置資料。' : '瀏覽器儲存空間無法使用，資料在關閉頁面後不會保留。');
  }, [state, toast]);

  const dismissToast = useCallback((id: string) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const now = useCallback(() => new Date().toISOString(), []);

  const withAudit = (s: AppState, action: string, target: string): AppState => ({
    ...s, auditLogs: [{ id: uid(), time: new Date().toISOString(), role: roleRef.current, action, target }, ...s.auditLogs].slice(0, 500),
  });

  const run = useCallback<StoreValue['run']>((action, target, fn, success) => {
    try {
      const out = fn(stateRef.current);
      const [next, result] = Array.isArray(out) ? out : [out, undefined];
      commit(withAudit(next, action, target));
      if (success) toast('success', typeof success === 'function' ? success(result as never) : success);
      return { ok: true, result: result as never };
    } catch (e) {
      if (e instanceof BizError) toast('error', e.message);
      else { console.error(e); toast('error', `系統錯誤：${(e as Error).message}`); }
      return { ok: false };
    }
  }, [toast, commit]);

  const replaceState = useCallback((s: AppState, action: string) => {
    clearDemoSession();
    commit(withAudit(s, action, '全系統資料'));
  }, [commit]);

  const resetDemo = useCallback(() => {
    clearDemoSession();
    commit(withAudit(createSeedState(new Date().toISOString()), '重置展示資料', '全系統資料'));
    toast('success', '已還原為初始展示資料');
  }, [toast, commit]);

  const setRole = useCallback((r: Role) => {
    safeSet(ROLE_KEY, r);
    setRoleState(r);
    roleRef.current = r;
    commit(withAudit(stateRef.current, '切換使用角色', r));
  }, [commit]);

  const revealPII = useCallback((target: string) => {
    commit(withAudit(stateRef.current, '檢視完整個人資料', target));
  }, [commit]);

  // 每 60 秒檢查逾期
  useEffect(() => {
    const t = setInterval(() => {
      const next = checkDelays(stateRef.current, new Date().toISOString());
      if (next !== stateRef.current) commit(next);
    }, 60000);
    return () => clearInterval(t);
  }, [commit]);

  // 自動模擬配送：每 3 秒推進所有配送中貨物
  useEffect(() => {
    if (!autoSim) return;
    const t = setInterval(() => {
      const s = stateRef.current;
      const nowIso = new Date().toISOString();
      let next = s;
      for (const sh of s.shipments) {
        if (sh.status === '配送中' || (sh.status === '配送延遲' && sh.departedAt)) {
          try { next = advanceProgress(next, sh.id, 4 + Math.random() * 6, nowIso); } catch { /* skip */ }
        }
      }
      if (next !== s) commit(next);
    }, 3000);
    return () => clearInterval(t);
  }, [autoSim, commit]);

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
