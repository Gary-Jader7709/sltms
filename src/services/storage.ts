// ===== 資料儲存服務 =====
// 注意：LocalStorage 僅適用於本次系統雛形（單一瀏覽器、單一使用者、未加密、容量約 5MB），
// 不具備正式企業資料庫的資安、備援、交易一致性與多使用者同步能力。
// 未來可將本檔案替換為 RESTful API（例如 PostgreSQL 後端）而不影響 UI 與業務邏輯。

import type { AppState } from '../types';
import { SHIPMENT_STATUSES, VEHICLE_STATUSES } from '../types';
import { SCHEMA_VERSION } from '../data/seed';
import { REGION_MAP } from '../data/regions';

export const STORAGE_KEY = 'sltms:state:v1';

export interface StorageAdapter { load(): AppState | null; save(st: AppState): void; clear(): void }

export const localStorageAdapter: StorageAdapter = {
  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      const err = validateBackup(parsed);
      return err ? null : (parsed as AppState);
    } catch { return null; }
  },
  save(st) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(st)); } catch (e) { console.warn('LocalStorage 寫入失敗', e); }
  },
  clear() { try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ } },
};

/** 匯入 JSON 備份前的格式驗證；回傳錯誤訊息或 null */
export function validateBackup(x: unknown): string | null {
  if (!x || typeof x !== 'object') return '檔案內容不是 JSON 物件';
  const o = x as Record<string, unknown>;
  if (o.schemaVersion !== SCHEMA_VERSION) return `資料版本不符（需要 v${SCHEMA_VERSION}）`;
  for (const k of ['shipments', 'vehicles', 'drivers', 'exceptions', 'notifications', 'dispatchLogs', 'auditLogs']) {
    if (!Array.isArray(o[k])) return `缺少欄位「${k}」或格式錯誤`;
  }
  if (typeof o.seq !== 'number') return '缺少流水號欄位 seq';
  const st = o as unknown as AppState;
  const ids = new Set<string>();
  for (const s of st.shipments) {
    if (!s || typeof s.id !== 'string' || ids.has(s.id)) return `貨物編號重複或缺漏：${s?.id}`;
    ids.add(s.id);
    if (!SHIPMENT_STATUSES.includes(s.status)) return `貨物 ${s.id} 狀態不合法`;
    if (!REGION_MAP[s.region]) return `貨物 ${s.id} 配送區域不合法`;
    if (typeof s.weightKg !== 'number' || s.weightKg <= 0) return `貨物 ${s.id} 重量不合法`;
    if (!Array.isArray(s.timeline)) return `貨物 ${s.id} 缺少時間軸`;
  }
  const vids = new Set(st.vehicles.map((v) => v.id));
  for (const v of st.vehicles) {
    if (!VEHICLE_STATUSES.includes(v.status)) return `車輛 ${v.id} 狀態不合法`;
    if (typeof v.maxLoadKg !== 'number') return `車輛 ${v.id} 載重不合法`;
  }
  for (const s of st.shipments) if (s.vehicleId && !vids.has(s.vehicleId)) return `貨物 ${s.id} 指派的車輛不存在`;
  // 載重檢查
  for (const v of st.vehicles) {
    const load = st.shipments.filter((s) => s.vehicleId === v.id && ['已派單', '配送中', '配送延遲', '異常處理中'].includes(s.status)).reduce((a, s) => a + s.weightKg, 0);
    if (load > v.maxLoadKg + 1e-6) return `車輛 ${v.id} 載重超過上限，資料不一致`;
  }
  // 司機綁定唯一性
  const bound = new Map<string, string>();
  for (const v of st.vehicles) {
    if (!v.driverId) continue;
    if (bound.has(v.driverId)) return `司機 ${v.driverId} 同時綁定多輛車`;
    bound.set(v.driverId, v.id);
  }
  return null;
}
