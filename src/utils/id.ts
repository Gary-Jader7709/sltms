import type { AppState } from '../types';
import { dayKey } from './format';

/** 產生不重複編號：前綴-YYMMDD-流水號（流水號存放於 state.seq，持久化後仍不重複） */
export function nextId(state: AppState, prefix: string, now: string, pad = 4): [string, AppState] {
  const seq = state.seq + 1;
  const ymd = dayKey(now).slice(2).replace(/-/g, '');
  let id = `${prefix}-${ymd}-${String(seq).padStart(pad, '0')}`;
  // 防禦性檢查：避免與匯入資料衝突
  const exists = (x: string) => state.shipments.some((s) => s.id === x) || state.exceptions.some((e) => e.id === x);
  let n = seq;
  while (exists(id)) { n += 1; id = `${prefix}-${ymd}-${String(n).padStart(pad, '0')}`; }
  return [id, { ...state, seq: n }];
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
