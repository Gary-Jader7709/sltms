// ===== 資料儲存服務 =====
// 注意：LocalStorage 僅適用於本次系統雛形（單一瀏覽器、單一使用者、未加密、容量約 5MB），
// 不具備正式企業資料庫的資安、備援、交易一致性與多使用者同步能力。
// 未來可將本檔案替換為 RESTful API（例如 PostgreSQL 後端）而不影響 UI 與業務邏輯。

import type { AppState } from '../types';
import { ACTIVE_STATUSES, CARGO_TYPES, DRIVER_STATUSES, EXCEPTION_TYPES, PRIORITIES, SEVERITIES, SHIPMENT_STATUSES, VEHICLE_STATUSES, VEHICLE_TYPES } from '../types';
import { SCHEMA_VERSION } from '../data/seed';
import { REGION_MAP } from '../data/regions';

export const STORAGE_KEY = 'sltms:state:v1';
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

export type LoadResult = { state: AppState; status: 'ok' } | { state: null; status: 'empty' | 'corrupt' | 'unavailable'; reason?: string };
export type SaveResult = 'ok' | 'quota' | 'unavailable';

export interface StorageAdapter { load(): LoadResult; save(st: AppState): SaveResult; clear(): void }

export const localStorageAdapter: StorageAdapter = {
  load() {
    let raw: string | null;
    try { raw = localStorage.getItem(STORAGE_KEY); } catch { return { state: null, status: 'unavailable' }; }
    if (!raw) return { state: null, status: 'empty' };
    try {
      const parsed = JSON.parse(raw);
      const err = validateBackup(parsed);
      return err ? { state: null, status: 'corrupt', reason: err } : { state: parsed as AppState, status: 'ok' };
    } catch { return { state: null, status: 'corrupt', reason: 'JSON 格式損毀' }; }
  },
  save(st) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(st)); return 'ok'; } catch (e) {
      const name = (e as { name?: string })?.name ?? '';
      return /quota/i.test(name) || (e as { code?: number })?.code === 22 ? 'quota' : 'unavailable';
    }
  },
  clear() { try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ } },
};

// ---------- 備份格式驗證 ----------
const isStr = (x: unknown): x is string => typeof x === 'string';
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isDate = (x: unknown) => isStr(x) && !Number.isNaN(new Date(x).getTime());
const optDate = (x: unknown) => x === undefined || x === null || isDate(x);
const optStr = (x: unknown) => x === undefined || x === null || isStr(x);
const isLatLng = (x: unknown) => !!x && typeof x === 'object' && isNum((x as { lat: unknown }).lat) && isNum((x as { lng: unknown }).lng);
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);

/** 匯入 JSON 備份前的格式驗證；回傳第一個錯誤訊息或 null（QA-05：逐欄位檢查型別與關聯） */
export function validateBackup(x: unknown): string | null {
  if (!isObj(x)) return '檔案內容不是 JSON 物件';
  const o = x;
  if (o.schemaVersion !== SCHEMA_VERSION) return `資料版本不符（需要 v${SCHEMA_VERSION}）`;
  for (const k of ['shipments', 'vehicles', 'drivers', 'exceptions', 'notifications', 'dispatchLogs', 'auditLogs']) {
    if (!Array.isArray(o[k])) return `缺少欄位「${k}」或格式錯誤`;
  }
  if (!isNum(o.seq) || o.seq < 0) return '流水號欄位 seq 不合法';
  if (!isDate(o.seededAt)) return '資料建立時間 seededAt 不合法';
  const st = o as unknown as AppState;

  // 車輛
  const vids = new Set<string>();
  for (const v of st.vehicles as unknown[]) {
    if (!isObj(v) || !isStr(v.id) || vids.has(v.id)) return `車輛編號重複或缺漏：${isObj(v) ? String(v.id) : ''}`;
    vids.add(v.id);
    if (!isStr(v.plate) || !v.plate) return `車輛 ${v.id} 車牌不合法`;
    if (!VEHICLE_TYPES.includes(v.type as never)) return `車輛 ${v.id} 類型不合法`;
    if (!VEHICLE_STATUSES.includes(v.status as never)) return `車輛 ${v.id} 狀態不合法`;
    if (!isNum(v.maxLoadKg) || v.maxLoadKg <= 0) return `車輛 ${v.id} 最大載重不合法`;
    if (!Array.isArray(v.regions) || !v.regions.length || v.regions.some((r) => !REGION_MAP[r as keyof typeof REGION_MAP])) return `車輛 ${v.id} 服務區域不合法`;
    if (!isNum(v.deliveriesCount) || v.deliveriesCount < 0) return `車輛 ${v.id} 配送次數不合法`;
    if (!Array.isArray(v.maintenance)) return `車輛 ${v.id} 維修紀錄格式錯誤`;
    if (!optStr(v.driverId)) return `車輛 ${v.id} 司機欄位不合法`;
  }
  // 司機
  const dids = new Set<string>();
  for (const d of st.drivers as unknown[]) {
    if (!isObj(d) || !isStr(d.id) || dids.has(d.id)) return `司機編號重複或缺漏：${isObj(d) ? String(d.id) : ''}`;
    dids.add(d.id);
    if (!isStr(d.name) || !d.name.trim()) return `司機 ${d.id} 姓名不合法`;
    if (!isStr(d.phone)) return `司機 ${d.id} 電話不合法`;
    if (!DRIVER_STATUSES.includes(d.status as never)) return `司機 ${d.id} 狀態不合法`;
    if (!isNum(d.completedCount) || !isNum(d.onTimeCount) || d.onTimeCount > d.completedCount || d.onTimeCount < 0) return `司機 ${d.id} 績效數字不合法`;
  }
  // 車輛 ↔ 司機 綁定：雙向一致、唯一
  const bound = new Map<string, string>();
  for (const v of st.vehicles) {
    if (!v.driverId) continue;
    if (!dids.has(v.driverId)) return `車輛 ${v.id} 指派的司機不存在`;
    if (bound.has(v.driverId)) return `司機 ${v.driverId} 同時綁定多輛車`;
    bound.set(v.driverId, v.id);
  }
  for (const d of st.drivers) {
    if (d.vehicleId && bound.get(d.id) !== d.vehicleId) return `司機 ${d.id} 與車輛 ${d.vehicleId} 的綁定不一致`;
    if (!d.vehicleId && bound.has(d.id)) return `司機 ${d.id} 與車輛 ${bound.get(d.id)} 的綁定不一致`;
  }
  // 貨物
  const ids = new Set<string>();
  for (const s of st.shipments as unknown[]) {
    if (!isObj(s) || !isStr(s.id) || ids.has(s.id)) return `貨物編號重複或缺漏：${isObj(s) ? String(s.id) : ''}`;
    ids.add(s.id);
    if (!SHIPMENT_STATUSES.includes(s.status as never)) return `貨物 ${s.id} 狀態不合法`;
    if (!PRIORITIES.includes(s.priority as never)) return `貨物 ${s.id} 優先級不合法`;
    if (!CARGO_TYPES.includes(s.cargoType as never)) return `貨物 ${s.id} 貨物類型不合法`;
    if (!REGION_MAP[s.region as keyof typeof REGION_MAP]) return `貨物 ${s.id} 配送區域不合法`;
    if (!isNum(s.weightKg) || s.weightKg <= 0) return `貨物 ${s.id} 重量不合法`;
    if (!isNum(s.progress) || s.progress < 0 || s.progress > 100) return `貨物 ${s.id} 配送進度不合法`;
    if (!isNum(s.distanceKm) || s.distanceKm < 0) return `貨物 ${s.id} 距離不合法`;
    if (!isLatLng(s.dest)) return `貨物 ${s.id} 目的地座標不合法`;
    if (!isDate(s.createdAt) || !isDate(s.dueAt)) return `貨物 ${s.id} 建立或期限時間不合法`;
    if (!optDate(s.deliveredAt) || !optDate(s.dispatchedAt) || !optDate(s.departedAt)) return `貨物 ${s.id} 時間欄位不合法`;
    for (const k of ['orderNo', 'sender', 'recipient', 'address', 'phone', 'note']) if (!isStr(s[k])) return `貨物 ${s.id} 欄位「${k}」不合法`;
    if (!Array.isArray(s.timeline)) return `貨物 ${s.id} 缺少時間軸`;
    if (s.vehicleId !== undefined && s.vehicleId !== null && !vids.has(s.vehicleId as string)) return `貨物 ${s.id} 指派的車輛不存在`;
    if (s.driverId !== undefined && s.driverId !== null && !dids.has(s.driverId as string)) return `貨物 ${s.id} 指派的司機不存在`;
    const active = ACTIVE_STATUSES.includes(s.status as never);
    if (active && !s.vehicleId) return `貨物 ${s.id} 狀態為${String(s.status)}但沒有指派車輛`;
    if (s.status === '待派單' && s.vehicleId) return `貨物 ${s.id} 待派單卻已指派車輛`;
    if (s.status === '已送達' && !s.deliveredAt) return `貨物 ${s.id} 已送達卻沒有送達時間`;
  }
  // 載重
  for (const v of st.vehicles) {
    const load = st.shipments.filter((s) => s.vehicleId === v.id && ACTIVE_STATUSES.includes(s.status)).reduce((a, s) => a + s.weightKg, 0);
    if (load > v.maxLoadKg + 1e-6) return `車輛 ${v.id} 載重超過上限，資料不一致`;
  }
  // 異常事件
  const eids = new Set<string>();
  for (const e of st.exceptions as unknown[]) {
    if (!isObj(e) || !isStr(e.id) || eids.has(e.id)) return `異常事件編號重複或缺漏：${isObj(e) ? String(e.id) : ''}`;
    eids.add(e.id);
    if (!EXCEPTION_TYPES.includes(e.type as never)) return `異常 ${e.id} 類型不合法`;
    if (!SEVERITIES.includes(e.severity as never)) return `異常 ${e.id} 嚴重程度不合法`;
    if (!['待處理', '處理中', '已解決'].includes(e.status as string)) return `異常 ${e.id} 狀態不合法`;
    if (!Array.isArray(e.shipmentIds) || e.shipmentIds.some((x) => !isStr(x))) return `異常 ${e.id} 關聯貨物格式錯誤`;
    if (!Array.isArray(e.reassignments)) return `異常 ${e.id} 改派紀錄格式錯誤`;
    if (!isDate(e.occurredAt) || !optDate(e.closedAt)) return `異常 ${e.id} 時間欄位不合法`;
    if (!isStr(e.description) || !isStr(e.progressNote)) return `異常 ${e.id} 說明欄位不合法`;
  }
  for (const n of st.notifications as unknown[]) if (!isObj(n) || !isStr(n.title) || !isStr(n.message)) return '通知資料格式錯誤';
  for (const l of st.auditLogs as unknown[]) if (!isObj(l) || !isStr(l.action)) return '操作紀錄格式錯誤';
  return null;
}
