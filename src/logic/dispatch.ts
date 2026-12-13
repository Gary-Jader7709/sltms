// ===== 規則式智慧調度演算法 =====
// 第一階段：排除不可用車輛（維修/停用/無司機/司機休假/載重不足/車種不符/區域不符）
// 第二階段：依優先級（緊急 > 優先 > 一般）及配送期限排序
// 第三階段：計算候選車輛分數（區域 35、距離 20、司機工作量 20、裝載效率 15、期限 10，滿分 100）
// 第四階段：推薦最高分車輛並產生推薦理由
// 第五階段：由管理人員確認後呼叫 assignShipment / transferShipment 正式寫入

import type { AppState, Driver, Priority, Shipment, Vehicle } from '../types';
import { REGION_MAP, STOP_MINUTES, VEHICLE_SPECS } from '../data/regions';
import { roadKm, travelMinutes } from './geo';
import { assignShipment, driverTasks, getDriver, round1, transferShipment, vehicleBase, vehicleBlockers, vehicleLoad } from './ops';

export const WEIGHTS = { region: 35, distance: 20, workload: 20, capacity: 15, deadline: 10 } as const;
export const DISTANCE_CAP_KM = 80;     // 超過此距離之距離分數為 0
export const WORKLOAD_CAP = 8;         // 司機任務數達此值之工作量分數為 0
export const IN_TRANSIT_DELAY_MIN = 30; // 車輛已出車時，返回物流中心裝貨的額外時間
export const PREP_MIN = 20;            // 出車整備時間

export interface ScoreBreakdown { region: number; distance: number; workload: number; capacity: number; deadline: number }
export interface Candidate {
  vehicle: Vehicle;
  driver: Driver;
  score: number;
  breakdown: ScoreBreakdown;
  reasons: string[];
  distanceKm: number;
  etaIso: string;
  slackMin: number;
  loadAfterKg: number;
  remainingAfterKg: number;
  driverTasks: number;
}
export interface Excluded { vehicle: Vehicle; reasons: string[] }
export interface Evaluation { candidates: Candidate[]; excluded: Excluded[] }

const PRIORITY_RANK: Record<Priority, number> = { 緊急: 0, 優先: 1, 一般: 2 };

/** 第二階段：處理順序 */
export function sortForDispatch(list: Shipment[]): Shipment[] {
  return [...list].sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.dueAt.localeCompare(b.dueAt) || a.createdAt.localeCompare(b.createdAt));
}

/** 第一、三、四階段：評估單一貨物的所有車輛 */
export function evaluateCandidates(st: AppState, s: Shipment, now: string, excludeVehicleIds: string[] = []): Evaluation {
  const candidates: Candidate[] = [];
  const excluded: Excluded[] = [];
  const nowMs = new Date(now).getTime();
  const region = REGION_MAP[s.region];
  for (const v of st.vehicles) {
    if (excludeVehicleIds.includes(v.id)) { excluded.push({ vehicle: v, reasons: ['故障／原指派車輛'] }); continue; }
    const blockers = vehicleBlockers(st, v, { ...s, vehicleId: s.vehicleId && excludeVehicleIds.includes(s.vehicleId) ? undefined : s.vehicleId });
    if (blockers.length) { excluded.push({ vehicle: v, reasons: blockers }); continue; }
    const d = getDriver(st, v.driverId)!;
    const load = vehicleLoad(st, v.id);
    const tasks = driverTasks(st, d.id).length;
    const distanceKm = round1(roadKm(vehicleBase(v), s.dest));
    const exact = v.regions.includes(s.region);
    const reasons: string[] = [];

    const regionScore = exact ? WEIGHTS.region : WEIGHTS.region * (15 / 35);
    reasons.push(exact ? `服務區域涵蓋${region.name}` : `鄰近區域支援（${v.regions.map((r) => REGION_MAP[r].name).join('、')}）`);

    const distanceScore = WEIGHTS.distance * Math.max(0, 1 - distanceKm / DISTANCE_CAP_KM);
    reasons.push(`駐點至目的地約 ${distanceKm} 公里`);

    const workloadScore = WEIGHTS.workload * Math.max(0, 1 - tasks / WORKLOAD_CAP);
    reasons.push(`司機${d.name}目前 ${tasks} 件任務`);

    const loadAfter = load + s.weightKg;
    const util = loadAfter / v.maxLoadKg;
    const capacityScore = WEIGHTS.capacity * util;
    reasons.push(`裝載後 ${round1(loadAfter)}/${v.maxLoadKg} 公斤（${Math.round(util * 100)}%）`);

    const extra = (v.status === '配送中' ? IN_TRANSIT_DELAY_MIN : 0) + PREP_MIN;
    const etaMin = extra + travelMinutes(distanceKm, v.type) + tasks * STOP_MINUTES + STOP_MINUTES;
    const etaMs = nowMs + etaMin * 60000;
    const slackMin = (new Date(s.dueAt).getTime() - etaMs) / 60000;
    const deadlineScore = WEIGHTS.deadline * Math.max(0, Math.min(1, slackMin / 60));
    reasons.push(slackMin >= 0 ? `預估可於期限前 ${Math.round(slackMin)} 分鐘送達` : `預估可能逾期 ${Math.round(-slackMin)} 分鐘`);
    if (v.status === '配送中') reasons.push('車輛配送中，需返回物流中心裝貨');

    const breakdown = { region: round1(regionScore), distance: round1(distanceScore), workload: round1(workloadScore), capacity: round1(capacityScore), deadline: round1(deadlineScore) };
    candidates.push({
      vehicle: v, driver: d, breakdown, reasons, distanceKm, slackMin, driverTasks: tasks,
      score: round1(regionScore + distanceScore + workloadScore + capacityScore + deadlineScore),
      etaIso: new Date(etaMs).toISOString(), loadAfterKg: round1(loadAfter), remainingAfterKg: round1(v.maxLoadKg - loadAfter),
    });
  }
  candidates.sort((a, b) => b.score - a.score || a.distanceKm - b.distanceKm || a.vehicle.id.localeCompare(b.vehicle.id));
  return { candidates, excluded };
}

export const summarizeReason = (c: Candidate) =>
  `總分 ${c.score}：區域 ${c.breakdown.region}／距離 ${c.breakdown.distance}／工作量 ${c.breakdown.workload}／裝載 ${c.breakdown.capacity}／期限 ${c.breakdown.deadline}`;

export interface PlanItem { shipment: Shipment; candidate: Candidate; alternatives: number }
export interface Unassigned { shipment: Shipment; reasons: string[] }
export interface BatchPlan { items: PlanItem[]; unassigned: Unassigned[]; computeMs: number }

/** 將排除原因彙總成可讀說明 */
export function explainNoCandidate(ev: Evaluation): string[] {
  const counts = new Map<string, number>();
  for (const e of ev.excluded) for (const r of e.reasons) {
    const key = r.replace(/（.*?）/g, '').replace(/司機.*?(休假|下班)/, '司機休假／下班').replace(/單件 .*? 公斤超過.*$/, '單件重量超過車種上限');
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}（${n} 輛）`);
}

/** 批次自動派單預覽：逐筆以「工作中狀態」模擬指派，確保後續評估已反映前面的載重 */
export function planBatch(st: AppState, shipmentIds: string[], now: string): BatchPlan {
  const t0 = performance.now();
  let working = st;
  const items: PlanItem[] = [];
  const unassigned: Unassigned[] = [];
  const ordered = sortForDispatch(st.shipments.filter((s) => shipmentIds.includes(s.id) && s.status === '待派單'));
  for (const s of ordered) {
    const ev = evaluateCandidates(working, s, now);
    const best = ev.candidates[0];
    if (!best) { unassigned.push({ shipment: s, reasons: explainNoCandidate(ev) }); continue; }
    items.push({ shipment: s, candidate: best, alternatives: ev.candidates.length - 1 });
    working = assignShipment(working, s.id, best.vehicle.id, now, '批次自動', summarizeReason(best), best.score);
  }
  return { items, unassigned, computeMs: performance.now() - t0 };
}

/** 套用批次計畫（每一筆仍經 assignShipment 再次驗證） */
export function applyBatch(st: AppState, plan: BatchPlan, now: string): { state: AppState; ok: number; failed: { id: string; msg: string }[] } {
  let next = st;
  let ok = 0;
  const failed: { id: string; msg: string }[] = [];
  for (const it of plan.items) {
    try {
      next = assignShipment(next, it.shipment.id, it.candidate.vehicle.id, now, '批次自動', summarizeReason(it.candidate), it.candidate.score);
      ok++;
    } catch (e) { failed.push({ id: it.shipment.id, msg: (e as Error).message }); }
  }
  return { state: next, ok, failed };
}

// ---------- 異常改派計畫 ----------
export interface ReassignPlanItem { shipment: Shipment; candidate?: Candidate; etaBefore?: string; reasons: string[] }

export function planReassignment(st: AppState, exceptionId: string, now: string): ReassignPlanItem[] {
  const ev = st.exceptions.find((e) => e.id === exceptionId);
  if (!ev) return [];
  const broken = ev.vehicleId ? [ev.vehicleId] : [];
  const ships = sortForDispatch(st.shipments.filter((s) => ev.shipmentIds.includes(s.id) && s.status === '異常處理中'));
  let working = st;
  const out: ReassignPlanItem[] = [];
  for (const s of ships) {
    const cur = working.shipments.find((x) => x.id === s.id)!;
    const e = evaluateCandidates(working, cur, now, broken);
    const best = e.candidates[0];
    if (best) {
      out.push({ shipment: cur, candidate: best, etaBefore: ev.originalEtas?.[s.id], reasons: best.reasons });
      working = transferShipment(working, s.id, best.vehicle.id, now);
    } else {
      out.push({ shipment: cur, etaBefore: ev.originalEtas?.[s.id], reasons: explainNoCandidate(e) });
    }
  }
  return out;
}

export const VEHICLE_SPEC_TABLE = VEHICLE_SPECS;
