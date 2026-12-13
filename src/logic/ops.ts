// ===== 業務邏輯：所有狀態轉換皆為純函式 (state, ...) => newState =====
// 驗證失敗時拋出 BizError，由 UI 顯示錯誤訊息；資料不會被部分修改。

import type {
  AppNotification, AppState, CargoType, DispatchLog, Driver, ExceptionEvent, ExceptionType, MaintenanceRecord,
  Priority, RegionId, Severity, Shipment, ShipmentStatus, Vehicle,
} from '../types';
import { ACTIVE_STATUSES } from '../types';
import { REGION_MAP, VEHICLE_SPECS } from '../data/regions';
import { estimateEtaMinutes, roadKm } from './geo';
import { nextId, uid } from '../utils/id';

export class BizError extends Error {}

// ---------- 衍生資料（單一資料來源：載重、任務數一律由貨物資料即時計算） ----------
export const isActive = (s: Shipment) => ACTIVE_STATUSES.includes(s.status);
export const vehicleShipments = (st: AppState, vid: string) => st.shipments.filter((s) => s.vehicleId === vid && isActive(s));
export const vehicleLoad = (st: AppState, vid: string) => Math.round(vehicleShipments(st, vid).reduce((a, s) => a + s.weightKg, 0) * 10) / 10;
export const vehicleRemaining = (st: AppState, v: Vehicle) => v.maxLoadKg - vehicleLoad(st, v.id);
export const driverTasks = (st: AppState, did: string) => st.shipments.filter((s) => s.driverId === did && isActive(s));
export const vehicleBase = (v: Vehicle) => REGION_MAP[v.regions[0]].depot;
export const getVehicle = (st: AppState, id?: string) => st.vehicles.find((v) => v.id === id);
export const getDriver = (st: AppState, id?: string) => st.drivers.find((d) => d.id === id);
export const getShipment = (st: AppState, id?: string) => st.shipments.find((s) => s.id === id);

const inMotion = (s: Shipment) => s.status === '配送中' || (s.status === '配送延遲' && !!s.departedAt);

/** 目前 ETA（ISO）：依剩餘距離、車速、前方停靠點數計算 */
export function currentEta(st: AppState, s: Shipment, now: string): string | undefined {
  if (s.status === '已送達') return s.deliveredAt;
  // 只有已派單／配送中／延遲的貨物才有 ETA；配送失敗與異常暫停者不顯示（QA-04）
  if (s.status !== '已派單' && s.status !== '配送中' && s.status !== '配送延遲') return undefined;
  const v = getVehicle(st, s.vehicleId);
  if (!v || !s.driverId) return undefined;
  const queue = driverTasks(st, s.driverId).sort((a, b) => b.progress - a.progress || a.dueAt.localeCompare(b.dueAt));
  const ahead = Math.max(0, queue.findIndex((x) => x.id === s.id));
  const waitDepart = inMotion(s) ? 0 : 20; // 未出車者加計 20 分鐘整備時間（模擬假設）
  const mins = waitDepart + estimateEtaMinutes(s.distanceKm, s.progress, v.type, ahead);
  return new Date(new Date(now).getTime() + mins * 60000).toISOString();
}

/** 同步車輛與司機狀態（維修中/停用、休假/下班為人工狀態，不被覆蓋） */
export function syncStatuses(st: AppState): AppState {
  const moving = new Set(st.shipments.filter(inMotion).map((s) => s.vehicleId));
  const movingDrivers = new Set(st.shipments.filter(inMotion).map((s) => s.driverId));
  const vehicles = st.vehicles.map((v) => {
    if (v.status === '維修中' || v.status === '停用') return v;
    const status: Vehicle['status'] = moving.has(v.id) ? '配送中' : '可用';
    return status === v.status ? v : { ...v, status };
  });
  const drivers = st.drivers.map((d) => {
    if (d.status === '休假' || d.status === '下班') return d;
    const status: Driver['status'] = movingDrivers.has(d.id) ? '配送中' : '待命';
    return status === d.status ? d : { ...d, status };
  });
  return { ...st, vehicles, drivers };
}

export function notify(st: AppState, n: Omit<AppNotification, 'id' | 'read'>): AppState {
  return { ...st, notifications: [{ ...n, id: uid(), read: false }, ...st.notifications].slice(0, 200) };
}

const patchShipment = (st: AppState, id: string, fn: (s: Shipment) => Shipment): AppState => ({
  ...st,
  shipments: st.shipments.map((s) => (s.id === id ? fn(s) : s)),
});
const tl = (s: Shipment, time: string, status: string, note: string): Shipment => ({ ...s, timeline: [...s.timeline, { time, status, note }] });

// ---------- 貨物 ----------
export interface ShipmentInput {
  orderNo: string; sender: string; recipient: string; address: string; phone: string; region: RegionId;
  weightKg: number; cargoType: CargoType; priority: Priority; dueAt: string; note: string; dest?: { lat: number; lng: number };
}

export function validateShipmentInput(i: ShipmentInput, nowIso: string, isEdit = false): Record<string, string> {
  const e: Record<string, string> = {};
  if (!i.orderNo.trim()) e.orderNo = '請輸入訂單編號';
  else if (!/^[A-Za-z0-9-]{4,20}$/.test(i.orderNo.trim())) e.orderNo = '訂單編號限 4–20 碼英數字或「-」';
  if (!i.sender.trim()) e.sender = '請輸入寄件人';
  if (!i.recipient.trim()) e.recipient = '請輸入收件人';
  else if (i.recipient.trim().length > 20) e.recipient = '收件人不得超過 20 字';
  if (!i.address.trim() || i.address.trim().length < 8) e.address = '請輸入完整收件地址（至少 8 字）';
  if (!/^(09\d{2}-?\d{3}-?\d{3}|0\d{1,2}-?\d{6,8})$/.test(i.phone.trim())) e.phone = '電話格式錯誤，例：0912-345-678 或 02-27001234';
  if (!REGION_MAP[i.region]) e.region = '請選擇配送區域';
  if (!(i.weightKg > 0)) e.weightKg = '重量需大於 0';
  else if (i.weightKg > 2500) e.weightKg = '單件重量不得超過 2,500 公斤（大型貨車上限）';
  if (!i.dueAt || Number.isNaN(new Date(i.dueAt).getTime())) e.dueAt = '請設定預計送達時間';
  else if (!isEdit && new Date(i.dueAt) <= new Date(nowIso)) e.dueAt = '預計送達時間需晚於現在';
  if (i.note.length > 200) e.note = '備註不得超過 200 字';
  return e;
}

export function addShipment(st: AppState, input: ShipmentInput, now: string): [AppState, string] {
  const errs = validateShipmentInput(input, now);
  if (Object.keys(errs).length) throw new BizError(Object.values(errs)[0]);
  const [id, st1] = nextId(st, 'SHP', now);
  const region = REGION_MAP[input.region];
  const dest = input.dest ?? jitter(region.districts[Math.floor(Math.random() * region.districts.length)]);
  const s: Shipment = {
    id, orderNo: input.orderNo.trim(), sender: input.sender.trim(), recipient: input.recipient.trim(), address: input.address.trim(),
    phone: input.phone.trim(), region: input.region, dest, weightKg: round1(input.weightKg), cargoType: input.cargoType,
    priority: input.priority, createdAt: now, dueAt: input.dueAt, status: '待派單', progress: 0,
    distanceKm: round1(roadKm(region.depot, dest)), note: input.note.trim(),
    timeline: [{ time: now, status: '待派單', note: `貨物建立，進入 ${region.depotName}` }],
  };
  return [{ ...st1, shipments: [s, ...st1.shipments] }, id];
}

export function updateShipment(st: AppState, id: string, input: ShipmentInput, now: string): AppState {
  const s = getShipment(st, id);
  if (!s) throw new BizError('找不到貨物');
  if (s.status === '已送達') throw new BizError('已送達貨物不可修改');
  const errs = validateShipmentInput(input, now, true);
  if (Object.keys(errs).length) throw new BizError(Object.values(errs)[0]);
  if (s.vehicleId && isActive(s)) {
    if (input.region !== s.region) throw new BizError('已派單貨物不可變更配送區域，請先取消派單');
    const v = getVehicle(st, s.vehicleId)!;
    const loadOthers = vehicleLoad(st, v.id) - s.weightKg;
    if (loadOthers + input.weightKg > v.maxLoadKg) throw new BizError(`修改後將超過 ${v.plate} 最大載重 ${v.maxLoadKg} 公斤`);
    if (input.weightKg > VEHICLE_SPECS[v.type].maxItemKg) throw new BizError(`單件重量超過${v.type}上限`);
  }
  const regionChanged = input.region !== s.region;
  const dest = regionChanged ? jitter(REGION_MAP[input.region].districts[0]) : s.dest;
  // 只更新表單可編輯的欄位，避免以開啟表單時的舊快照覆蓋狀態、車輛、進度與時間軸（QA-01）
  return patchShipment(st, id, (x) => tl({
    ...x,
    orderNo: input.orderNo.trim(), sender: input.sender.trim(), recipient: input.recipient.trim(), address: input.address.trim(),
    phone: input.phone.trim(), region: input.region, weightKg: round1(input.weightKg), cargoType: input.cargoType,
    priority: input.priority, dueAt: input.dueAt, note: input.note.trim(), dest,
    distanceKm: regionChanged ? round1(roadKm(REGION_MAP[input.region].depot, dest)) : x.distanceKm,
  }, now, x.status, '貨物資料已修改'));
}

export function deleteShipments(st: AppState, ids: string[]): AppState {
  const blocked = st.shipments.filter((s) => ids.includes(s.id) && (s.status === '配送中' || s.status === '配送延遲'));
  if (blocked.length) throw new BizError(`${blocked.map((b) => b.id).join('、')} 正在配送中，不可刪除`);
  // 異常處理中或屬於未結案異常的貨物不可刪除，避免異常事件出現孤立關聯（QA-03）
  const linked = st.shipments.filter((s) => ids.includes(s.id) && (s.status === '異常處理中' || st.exceptions.some((e) => e.status !== '已解決' && e.shipmentIds.includes(s.id))));
  if (linked.length) throw new BizError(`${linked.map((b) => b.id).join('、')} 尚有未結案的異常事件，請先結案再刪除`);
  const next = { ...st, shipments: st.shipments.filter((s) => !ids.includes(s.id)) };
  return syncStatuses(next);
}

// ---------- 派單 ----------
/** 檢查某車輛能否承接某貨物，回傳不可承接原因（空陣列代表可承接） */
export function vehicleBlockers(st: AppState, v: Vehicle, s: Shipment): string[] {
  const r: string[] = [];
  if (v.status === '維修中') r.push('車輛維修中');
  if (v.status === '停用') r.push('車輛已停用');
  const d = getDriver(st, v.driverId);
  if (!d) r.push('未指派司機');
  else if (d.status === '休假' || d.status === '下班') r.push(`司機${d.name}${d.status}`);
  else if (d.vehicleId !== v.id) r.push('司機與車輛綁定不一致');
  const spec = VEHICLE_SPECS[v.type];
  if (s.weightKg > spec.maxItemKg) r.push(`單件 ${s.weightKg} 公斤超過${v.type}單件上限 ${spec.maxItemKg} 公斤`);
  if (v.type === '機車' && (s.cargoType === '大型物件' || s.cargoType === '冷藏品')) r.push(`機車不適合載運${s.cargoType}`);
  const load = vehicleLoad(st, v.id);
  if (load + s.weightKg > v.maxLoadKg) r.push(`載重不足（剩餘 ${round1(v.maxLoadKg - load)} 公斤）`);
  const reg = REGION_MAP[s.region];
  if (!v.regions.includes(s.region) && !v.regions.some((x) => reg.neighbors.includes(x))) r.push('服務區域不符且非鄰近區域');
  return r;
}

export function assignShipment(
  st: AppState, shipmentId: string, vehicleId: string, now: string,
  mode: DispatchLog['mode'] = '手動', reason = '人工指定', score?: number,
): AppState {
  const s = getShipment(st, shipmentId);
  const v = getVehicle(st, vehicleId);
  if (!s) throw new BizError('找不到貨物');
  if (!v) throw new BizError('找不到車輛');
  if (s.status !== '待派單') throw new BizError(`貨物 ${s.id} 目前狀態為「${s.status}」，不可重複派單`);
  const b = vehicleBlockers(st, v, s);
  if (b.length) throw new BizError(`無法指派 ${v.plate}：${b.join('；')}`);
  const distanceKm = round1(roadKm(vehicleBase(v), s.dest));
  const d = getDriver(st, v.driverId)!;
  let next = patchShipment(st, s.id, (x) => tl({ ...x, status: '已派單', vehicleId: v.id, driverId: d.id, dispatchedAt: now, distanceKm, progress: 0 },
    now, '已派單', `${mode}派單：${v.plate}（${v.type}）／司機 ${d.name}`));
  next = { ...next, dispatchLogs: [{ id: uid(), time: now, shipmentId: s.id, vehicleId: v.id, driverId: d.id, mode, score, reason }, ...next.dispatchLogs].slice(0, 1000) };
  return syncStatuses(next);
}

export function cancelAssignment(st: AppState, shipmentId: string, now: string, note = '取消派單，退回待派單'): AppState {
  const s = getShipment(st, shipmentId);
  if (!s) throw new BizError('找不到貨物');
  if (s.status !== '已派單' && s.status !== '異常處理中' && !(s.status === '配送延遲' && !s.departedAt))
    throw new BizError(`「${s.status}」狀態的貨物不可取消派單（已出車者請透過異常回報處理）`);
  const next = patchShipment(st, s.id, (x) => tl({ ...x, status: '待派單', vehicleId: undefined, driverId: undefined, dispatchedAt: undefined, departedAt: undefined, progress: 0 }, now, '待派單', note));
  return syncStatuses(next);
}

/** 異常改派：將貨物由原車輛轉移至新車輛（目的車輛須通過所有限制） */
export function transferShipment(st: AppState, shipmentId: string, toVehicleId: string, now: string): AppState {
  const s = getShipment(st, shipmentId);
  const v = getVehicle(st, toVehicleId);
  if (!s || !v) throw new BizError('找不到貨物或車輛');
  if (s.status === '已送達' || s.status === '配送失敗') throw new BizError('已結束配送的貨物不可轉移');
  if (s.vehicleId === v.id) throw new BizError('目標車輛與原車輛相同');
  const b = vehicleBlockers(st, v, { ...s, vehicleId: undefined });
  if (b.length) throw new BizError(`無法轉移至 ${v.plate}：${b.join('；')}`);
  const from = getVehicle(st, s.vehicleId);
  const d = getDriver(st, v.driverId)!;
  let next = patchShipment(st, s.id, (x) => tl({
    ...x, status: '已派單', vehicleId: v.id, driverId: d.id, dispatchedAt: now, departedAt: undefined, progress: 0,
    distanceKm: round1(roadKm(vehicleBase(v), x.dest)),
  }, now, '已派單', `異常改派：${from?.plate ?? '—'} → ${v.plate}／司機 ${d.name}（貨物轉移確認）`));
  next = { ...next, dispatchLogs: [{ id: uid(), time: now, shipmentId: s.id, vehicleId: v.id, driverId: d.id, mode: '異常改派' as const, reason: `原車 ${from?.plate ?? '—'} 異常` }, ...next.dispatchLogs] };
  return syncStatuses(next);
}

// ---------- 配送進度 ----------
export function startDelivery(st: AppState, id: string, now: string): AppState {
  const s = getShipment(st, id);
  if (!s) throw new BizError('找不到貨物');
  if (s.status !== '已派單' && !(s.status === '配送延遲' && !s.departedAt)) throw new BizError(`「${s.status}」狀態不可開始配送`);
  const v = getVehicle(st, s.vehicleId);
  if (!v || v.status === '維修中' || v.status === '停用') throw new BizError('指派車輛無法出車');
  const late = new Date(now) > new Date(s.dueAt);
  return syncStatuses(patchShipment(st, id, (x) => tl({ ...x, status: late ? '配送延遲' : '配送中', departedAt: now, progress: Math.max(x.progress, 5) }, now, '配送中', `${v.plate} 自物流中心出車`)));
}

export function markDelivered(st: AppState, id: string, now: string): AppState {
  const s = getShipment(st, id);
  if (!s) throw new BizError('找不到貨物');
  if (!inMotion(s)) throw new BizError('只有配送中的貨物可以完成送達');
  const onTime = new Date(now) <= new Date(s.dueAt);
  let next = patchShipment(st, id, (x) => tl({ ...x, status: '已送達', deliveredAt: now, progress: 100 }, now, '已送達', onTime ? '準時送達，收件人已簽收' : '已送達（逾期）'));
  next = {
    ...next,
    drivers: next.drivers.map((d) => (d.id === s.driverId ? { ...d, completedCount: d.completedCount + 1, onTimeCount: d.onTimeCount + (onTime ? 1 : 0) } : d)),
    vehicles: next.vehicles.map((v) => (v.id === s.vehicleId ? { ...v, deliveriesCount: v.deliveriesCount + 1 } : v)),
  };
  return syncStatuses(next);
}

export function markFailed(st: AppState, id: string, now: string, reason: string): AppState {
  const s = getShipment(st, id);
  if (!s) throw new BizError('找不到貨物');
  if (!isActive(s)) throw new BizError('此貨物不在配送流程中');
  return syncStatuses(patchShipment(st, id, (x) => tl({ ...x, status: '配送失敗' }, now, '配送失敗', reason)));
}

export function advanceProgress(st: AppState, id: string, delta: number, now: string): AppState {
  const s = getShipment(st, id);
  if (!s) throw new BizError('找不到貨物');
  if (!inMotion(s)) throw new BizError('貨物尚未出車');
  const p = Math.min(100, s.progress + delta);
  if (p >= 100) return markDelivered(st, id, now);
  return patchShipment(st, id, (x) => ({ ...x, progress: round1(p) }));
}

/** 檢查逾期：已派單/配送中且超過預計送達時間 → 配送延遲並通知 */
export function checkDelays(st: AppState, now: string): AppState {
  const late = st.shipments.filter((s) => (s.status === '已派單' || s.status === '配送中') && new Date(s.dueAt) < new Date(now));
  if (!late.length) return st;
  let next = st;
  for (const s of late) {
    next = patchShipment(next, s.id, (x) => tl({ ...x, status: '配送延遲' }, now, '配送延遲', '已超過預計送達時間'));
  }
  next = notify(next, { time: now, level: 'warning', title: '配送延遲警告', message: `${late.length} 件貨物超過預計送達時間：${late.slice(0, 3).map((x) => x.id).join('、')}${late.length > 3 ? ' 等' : ''}`, link: '#/tracking' });
  return syncStatuses(next);
}

// ---------- 異常 ----------
export interface ExceptionInput { type: ExceptionType; severity: Severity; description: string; shipmentIds: string[]; vehicleId?: string }

export function reportException(st: AppState, input: ExceptionInput, now: string): [AppState, string] {
  if (input.type === '車輛故障') {
    if (!input.vehicleId) throw new BizError('車輛故障需選擇車輛');
    return vehicleBreakdown(st, input.vehicleId, input.description, input.severity, now);
  }
  if (!input.shipmentIds.length) throw new BizError('請選擇關聯貨物');
  if (!input.description.trim()) throw new BizError('請填寫異常說明');
  const ships = input.shipmentIds.map((id) => getShipment(st, id));
  if (ships.some((s) => !s)) throw new BizError('關聯貨物不存在');
  const s0 = ships[0]!;
  const [id, st1] = nextId(st, 'EXC', now, 3);
  const ev: ExceptionEvent = {
    id, occurredAt: now, shipmentIds: input.shipmentIds, vehicleId: s0.vehicleId ?? input.vehicleId, driverId: s0.driverId,
    type: input.type, severity: input.severity, description: input.description.trim(), status: '待處理', progressNote: '已建立異常事件，等待處理', reassignments: [],
  };
  let next: AppState = { ...st1, exceptions: [ev, ...st1.exceptions] };
  for (const s of ships) {
    if (!s || !isActive(s)) continue;
    const status: ShipmentStatus = input.type === '配送延遲' || input.type === '交通阻塞' ? '配送延遲' : '異常處理中';
    next = patchShipment(next, s.id, (x) => tl({ ...x, status }, now, status, `異常回報（${input.type}）：${input.description.trim()}`));
  }
  next = notify(next, { time: now, level: input.severity === '嚴重' || input.severity === '高' ? 'danger' : 'warning', title: `異常回報：${input.type}`, message: `${id}｜${s0.id}｜${input.description.trim().slice(0, 40)}`, link: '#/exceptions' });
  return [syncStatuses(next), id];
}

/** 車輛故障：標記維修中 → 暫停未完成任務 → 產生異常與通知（改派須另行確認） */
export function vehicleBreakdown(st: AppState, vehicleId: string, description: string, severity: Severity, now: string): [AppState, string] {
  const v = getVehicle(st, vehicleId);
  if (!v) throw new BizError('找不到車輛');
  if (v.status === '維修中') throw new BizError(`${v.plate} 已在維修中`);
  if (v.status === '停用') throw new BizError(`${v.plate} 已停用`);
  const affected = vehicleShipments(st, vehicleId);
  const originalEtas: Record<string, string> = {};
  for (const s of affected) { const e = currentEta(st, s, now); if (e) originalEtas[s.id] = e; }
  const [id, st1] = nextId(st, 'EXC', now, 3);
  const desc = description.trim() || `${v.plate} 行駛中發生故障`;
  const ev: ExceptionEvent = {
    id, occurredAt: now, shipmentIds: affected.map((s) => s.id), vehicleId, driverId: v.driverId, type: '車輛故障', severity,
    description: desc, status: '待處理', progressNote: affected.length ? `已暫停 ${affected.length} 件未完成任務，等待確認改派` : '故障車輛無未完成任務', reassignments: [], originalEtas,
  };
  let next: AppState = {
    ...st1,
    exceptions: [ev, ...st1.exceptions],
    vehicles: st1.vehicles.map((x) => (x.id === vehicleId ? {
      ...x, status: '維修中' as const,
      maintenance: [{ id: uid(), date: now, type: '故障維修' as const, description: `${desc}（${id}）`, costNTD: 0, done: false }, ...x.maintenance],
    } : x)),
  };
  for (const s of affected) {
    next = patchShipment(next, s.id, (x) => tl({ ...x, status: '異常處理中' }, now, '異常處理中', `車輛 ${v.plate} 故障，任務暫停等待改派`));
  }
  next = notify(next, { time: now, level: 'danger', title: `車輛故障：${v.plate}`, message: `${id}｜已標記維修中，${affected.length} 件任務待改派`, link: '#/exceptions' });
  if (!affected.length) {
    next = { ...next, exceptions: next.exceptions.map((e) => (e.id === id ? { ...e, status: '處理中' as const } : e)) };
  }
  return [syncStatuses(next), id];
}

export interface ReassignChoice { shipmentId: string; toVehicleId: string; etaAfter: string }

/** 確認改派：逐筆轉移；全部轉移完成才結案，否則保留處理中 */
export function confirmReassignment(st: AppState, exceptionId: string, choices: ReassignChoice[], now: string): AppState {
  const ev = st.exceptions.find((e) => e.id === exceptionId);
  if (!ev) throw new BizError('找不到異常事件');
  if (ev.status === '已解決') throw new BizError('異常已結案');
  if (!choices.length) throw new BizError('沒有可確認的改派項目');
  let next = st;
  const records: ExceptionEvent['reassignments'] = [];
  for (const c of choices) {
    const s = getShipment(next, c.shipmentId);
    if (!s || !ev.shipmentIds.includes(c.shipmentId)) throw new BizError(`貨物 ${c.shipmentId} 不屬於此異常事件`);
    if (s.status !== '異常處理中') throw new BizError(`貨物 ${c.shipmentId} 已不在異常處理中（目前為「${s.status}」），請重新整理改派方案`);
    const from = s.vehicleId;
    next = transferShipment(next, c.shipmentId, c.toVehicleId, now);
    records.push({ time: now, shipmentId: c.shipmentId, fromVehicleId: from, toVehicleId: c.toVehicleId, toDriverId: getVehicle(next, c.toVehicleId)?.driverId, etaBefore: ev.originalEtas?.[c.shipmentId], etaAfter: c.etaAfter });
  }
  const pending = ev.shipmentIds.filter((id) => { const s = getShipment(next, id); return s && s.status === '異常處理中'; });
  const done = pending.length === 0;
  next = {
    ...next,
    exceptions: next.exceptions.map((e) => (e.id === exceptionId ? {
      ...e, reassignments: [...e.reassignments, ...records], status: done ? '已解決' as const : '處理中' as const,
      progressNote: done ? `已完成 ${e.reassignments.length + records.length} 件貨物轉移` : `已轉移 ${records.length} 件，尚有 ${pending.length} 件無可用備援車輛`,
      result: done ? `改派完成：${records.map((r) => `${r.shipmentId}→${getVehicle(next, r.toVehicleId)?.plate}`).join('、')}` : e.result,
      closedAt: done ? now : undefined,
    } : e)),
  };
  next = notify(next, { time: now, level: done ? 'success' : 'warning', title: done ? '異常改派完成' : '部分改派完成', message: `${exceptionId}：已轉移 ${records.length} 件${done ? '，異常已結案' : `，${pending.length} 件待處理`}`, link: '#/exceptions' });
  return syncStatuses(next);
}

export type ResolveAction = '恢復配送' | '退回待派單' | '標記配送失敗' | '僅結案';

export function resolveException(st: AppState, id: string, action: ResolveAction, result: string, now: string): AppState {
  const ev = st.exceptions.find((e) => e.id === id);
  if (!ev) throw new BizError('找不到異常事件');
  if (ev.status === '已解決') throw new BizError('異常已結案');
  if (!result.trim()) throw new BizError('請填寫處理結果');
  // 仍「異常處理中」且只靠本事件追蹤的貨物：不得直接結案，否則貨物會永久卡住（QA-02）
  const stuck = ev.shipmentIds.filter((sid) => getShipment(st, sid)?.status === '異常處理中'
    && !st.exceptions.some((e) => e.id !== ev.id && e.status !== '已解決' && e.shipmentIds.includes(sid)));
  if (action === '僅結案' && stuck.length)
    throw new BizError(`尚有 ${stuck.length} 件貨物仍在異常處理中，請選擇恢復配送、確認改派、退回待派單或標記配送失敗後再結案`);
  if (ev.type === '車輛故障' && action === '恢復配送') {
    const v = getVehicle(st, ev.vehicleId);
    if (!v || v.status === '維修中' || v.status === '停用')
      throw new BizError('故障車輛尚未修復，不得強制恢復配送；請確認改派至備援車輛，或退回待派單');
  }
  let next = st;
  for (const sid of ev.shipmentIds) {
    const s = getShipment(next, sid);
    if (!s || !isActive(s)) continue;
    if (action === '恢復配送') {
      const v = getVehicle(next, s.vehicleId);
      if (!v || v.status === '維修中' || v.status === '停用') throw new BizError(`${sid} 的車輛無法恢復配送，請改用「退回待派單」`);
      const late = new Date(now) > new Date(s.dueAt);
      const st2: ShipmentStatus = late ? '配送延遲' : s.departedAt ? '配送中' : '已派單';
      next = patchShipment(next, sid, (x) => tl({ ...x, status: st2 }, now, st2, `異常排除，恢復配送：${result.trim()}`));
    } else if (action === '退回待派單') {
      next = patchShipment(next, sid, (x) => tl({ ...x, status: '待派單', vehicleId: undefined, driverId: undefined, departedAt: undefined, dispatchedAt: undefined, progress: 0 }, now, '待派單', `異常處理：退回待派單重新調度（${result.trim()}）`));
    } else if (action === '標記配送失敗') {
      next = patchShipment(next, sid, (x) => tl({ ...x, status: '配送失敗' }, now, '配送失敗', result.trim()));
    }
  }
  next = { ...next, exceptions: next.exceptions.map((e) => (e.id === id ? { ...e, status: '已解決' as const, result: `${action}：${result.trim()}`, closedAt: now, progressNote: '已結案' } : e)) };
  return syncStatuses(next);
}

export function setExceptionProgress(st: AppState, id: string, note: string): AppState {
  return { ...st, exceptions: st.exceptions.map((e) => (e.id === id && e.status !== '已解決' ? { ...e, status: '處理中', progressNote: note } : e)) };
}

// ---------- 車隊 ----------
export interface VehicleInput { plate: string; type: Vehicle['type']; maxLoadKg: number; regions: RegionId[] }

export function validateVehicle(st: AppState, i: VehicleInput, editingId?: string): string | null {
  if (!/^[A-Z0-9]{2,4}-[A-Z0-9]{2,4}$/.test(i.plate.trim().toUpperCase())) return '車牌格式錯誤，例：KEA-1234';
  if (st.vehicles.some((v) => v.plate === i.plate.trim().toUpperCase() && v.id !== editingId)) return '車牌號碼已存在';
  if (!(i.maxLoadKg > 0)) return '最大載重需大於 0';
  if (i.maxLoadKg > VEHICLE_SPECS[i.type].maxLoadKg * 1.5) return `${i.type}最大載重不合理（建議不超過 ${VEHICLE_SPECS[i.type].maxLoadKg * 1.5} 公斤）`;
  if (!i.regions.length) return '請至少選擇一個服務區域';
  if (editingId && vehicleLoad(st, editingId) > i.maxLoadKg) return `目前載重 ${vehicleLoad(st, editingId)} 公斤，不可低於目前載重`;
  return null;
}

export function addVehicle(st: AppState, i: VehicleInput): [AppState, string] {
  const err = validateVehicle(st, i);
  if (err) throw new BizError(err);
  const n = st.vehicles.reduce((m, v) => Math.max(m, parseInt(v.id.replace(/\D/g, ''), 10) || 0), 0) + 1;
  const id = `V${String(n).padStart(3, '0')}`;
  return [{ ...st, vehicles: [...st.vehicles, { id, plate: i.plate.trim().toUpperCase(), type: i.type, maxLoadKg: i.maxLoadKg, regions: i.regions, status: '可用', deliveriesCount: 0, maintenance: [] }] }, id];
}

export function updateVehicle(st: AppState, id: string, i: VehicleInput): AppState {
  const err = validateVehicle(st, i, id);
  if (err) throw new BizError(err);
  return { ...st, vehicles: st.vehicles.map((v) => (v.id === id ? { ...v, plate: i.plate.trim().toUpperCase(), type: i.type, maxLoadKg: i.maxLoadKg, regions: i.regions } : v)) };
}

export function setVehicleStatus(st: AppState, id: string, status: '可用' | '維修中' | '停用'): AppState {
  const v = getVehicle(st, id);
  if (!v) throw new BizError('找不到車輛');
  const active = vehicleShipments(st, id);
  if (status !== '可用' && active.length) throw new BizError(`${v.plate} 尚有 ${active.length} 件未完成任務，請先透過「模擬故障／異常回報」改派`);
  if (status === '可用' && v.maintenance.some((m) => !m.done) && v.status === '維修中') {
    st = { ...st, vehicles: st.vehicles.map((x) => (x.id === id ? { ...x, maintenance: x.maintenance.map((m) => ({ ...m, done: true })) } : x)) };
  }
  return syncStatuses({ ...st, vehicles: st.vehicles.map((x) => (x.id === id ? { ...x, status } : x)) });
}

/** 綁定車輛與司機：同一司機不得同時綁定兩輛車 */
export function bindDriver(st: AppState, vehicleId: string, driverId: string | undefined): AppState {
  const v = getVehicle(st, vehicleId);
  if (!v) throw new BizError('找不到車輛');
  if (vehicleShipments(st, vehicleId).length) throw new BizError(`${v.plate} 尚有未完成任務，不可更換司機`);
  if (driverId) {
    const d = getDriver(st, driverId);
    if (!d) throw new BizError('找不到司機');
    if (d.vehicleId && d.vehicleId !== vehicleId) throw new BizError(`司機 ${d.name} 已綁定車輛 ${getVehicle(st, d.vehicleId)?.plate}，請先解除原綁定`);
  }
  return syncStatuses({
    ...st,
    vehicles: st.vehicles.map((x) => (x.id === vehicleId ? { ...x, driverId } : x)),
    drivers: st.drivers.map((d) => (d.id === driverId ? { ...d, vehicleId } : d.vehicleId === vehicleId ? { ...d, vehicleId: undefined } : d)),
  });
}

export function addMaintenance(st: AppState, vehicleId: string, rec: Omit<MaintenanceRecord, 'id'>): AppState {
  if (!rec.description.trim()) throw new BizError('請填寫維修內容');
  if (rec.costNTD < 0) throw new BizError('費用不得為負數');
  return { ...st, vehicles: st.vehicles.map((v) => (v.id === vehicleId ? { ...v, maintenance: [{ ...rec, id: uid() }, ...v.maintenance] } : v)) };
}

export interface DriverInput { name: string; phone: string }
export function addDriver(st: AppState, i: DriverInput): [AppState, string] {
  if (!i.name.trim()) throw new BizError('請輸入姓名');
  if (!/^09\d{2}-?\d{3}-?\d{3}$/.test(i.phone.trim())) throw new BizError('手機格式錯誤，例：0912-345-678');
  const n = st.drivers.reduce((m, d) => Math.max(m, parseInt(d.id.replace(/\D/g, ''), 10) || 0), 0) + 1;
  const id = `D${String(n).padStart(3, '0')}`;
  const d: Driver = { id, name: i.name.trim(), phone: i.phone.trim(), status: '待命', completedCount: 0, onTimeCount: 0 };
  return [{ ...st, drivers: [...st.drivers, d] }, id];
}
export function updateDriver(st: AppState, id: string, i: DriverInput): AppState {
  if (!i.name.trim()) throw new BizError('請輸入姓名');
  if (!/^09\d{2}-?\d{3}-?\d{3}$/.test(i.phone.trim())) throw new BizError('手機格式錯誤，例：0912-345-678');
  return { ...st, drivers: st.drivers.map((d) => (d.id === id ? { ...d, name: i.name.trim(), phone: i.phone.trim() } : d)) };
}
export function setDriverStatus(st: AppState, id: string, status: '待命' | '休假' | '下班'): AppState {
  const d = getDriver(st, id);
  if (!d) throw new BizError('找不到司機');
  if (status !== '待命' && driverTasks(st, id).length) throw new BizError(`${d.name} 尚有 ${driverTasks(st, id).length} 件未完成任務，不可設為${status}`);
  return syncStatuses({ ...st, drivers: st.drivers.map((x) => (x.id === id ? { ...x, status } : x)) });
}

// ---------- helpers ----------
export const round1 = (n: number) => Math.round(n * 10) / 10;
export function jitter(p: { lat: number; lng: number }, rnd: () => number = Math.random) {
  return { lat: +(p.lat + (rnd() - 0.5) * 0.02).toFixed(5), lng: +(p.lng + (rnd() - 0.5) * 0.02).toFixed(5) };
}
