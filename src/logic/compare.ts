// ===== 傳統人工調度 vs 智慧調度：模擬比較 =====
// 兩種方法使用「同一組貨物」與「同一組車隊快照（清空既有載重）」計算，差異僅來自派單規則。

import type { AppState, LatLng, Shipment, Vehicle } from '../types';
import { REGION_MAP, STOP_MINUTES, VEHICLE_SPECS } from '../data/regions';
import { roadKm, travelMinutes } from './geo';
import { planBatch } from './dispatch';
import { round1, vehicleBase, vehicleBlockers } from './ops';

export const ASSUMPTIONS = {
  manualMinPerShipment: 2,   // 人工派單：查詢車輛、電話聯繫、登錄系統，每件約 2 分鐘
  smartReviewSecPerShipment: 5, // 智慧派單：演算法運算 + 人員逐筆檢視確認，每件約 5 秒
  departAfterDispatch: true, // 全部派單完成後才出車
};

export interface MethodResult {
  name: string;
  dispatchMinutes: number;
  assigned: number;
  total: number;
  vehiclesUsed: number;
  avgLoadRate: number;  // %
  distanceKm: number;
  cost: number;
  onTimeRate: number;   // %
  assignments: Record<string, string>; // shipmentId -> vehicleId
}

/** 建立比較用的車隊快照：保留車輛／司機狀態，但清除進行中的任務 */
export function fleetSnapshot(st: AppState, ships: Shipment[]): AppState {
  const ids = new Set(ships.map((s) => s.id));
  return {
    ...st,
    shipments: [
      ...ships.map((s): Shipment => ({ ...s, status: '待派單', vehicleId: undefined, driverId: undefined, progress: 0 })),
      ...st.shipments.filter((s) => !ids.has(s.id)).map((s): Shipment => ({ ...s, status: '已送達' })), // 既有任務視為已清空
    ],
    vehicles: st.vehicles.map((v) => (v.status === '配送中' ? { ...v, status: '可用' as const } : v)),
  };
}

/** 傳統人工調度：依建立時間先到先派，從車輛清單輪流尋找「服務區域相同且載重足夠」的第一輛車；不考慮優先級、期限、鄰近區域支援與裝載效率 */
export function manualDispatch(snap: AppState, ships: Shipment[]): Record<string, string> {
  const result: Record<string, string> = {};
  const load = new Map<string, number>();
  const order = [...ships].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  let pointer = 0;
  const vs = snap.vehicles;
  for (const s of order) {
    for (let k = 0; k < vs.length; k++) {
      const v = vs[(pointer + k) % vs.length];
      if (!v.regions.includes(s.region)) continue;
      const blockers = vehicleBlockers(snap, v, s).filter((r) => !r.startsWith('載重不足'));
      if (blockers.length) continue;
      const l = load.get(v.id) ?? 0;
      if (l + s.weightKg > v.maxLoadKg) continue;
      load.set(v.id, l + s.weightKg);
      result[s.id] = v.id;
      pointer = (pointer + k + 1) % vs.length;
      break;
    }
  }
  return result;
}

/** 以最近鄰居法估算每輛車的配送路線（物流中心 → 各目的地 → 返回物流中心），並計算準時率 */
export function evaluateAssignments(name: string, snap: AppState, ships: Shipment[], assignments: Record<string, string>, dispatchMinutes: number, now: string): MethodResult {
  const byVehicle = new Map<string, Shipment[]>();
  for (const s of ships) {
    const vid = assignments[s.id];
    if (!vid) continue;
    byVehicle.set(vid, [...(byVehicle.get(vid) ?? []), s]);
  }
  let distance = 0, cost = 0, onTime = 0, loadSum = 0;
  const depart = new Date(now).getTime() + dispatchMinutes * 60000;
  for (const [vid, list] of byVehicle) {
    const v = snap.vehicles.find((x) => x.id === vid) as Vehicle;
    const spec = VEHICLE_SPECS[v.type];
    const base = vehicleBase(v);
    let pos: LatLng = base;
    let t = depart;
    let km = 0;
    const rest = [...list];
    while (rest.length) {
      rest.sort((a, b) => roadKm(pos, a.dest) - roadKm(pos, b.dest));
      const nx = rest.shift()!;
      const leg = roadKm(pos, nx.dest);
      km += leg;
      t += (travelMinutes(leg, v.type) + STOP_MINUTES) * 60000;
      if (t <= new Date(nx.dueAt).getTime()) onTime++;
      pos = nx.dest;
    }
    km += roadKm(pos, base);
    distance += km;
    cost += spec.fixedCost + km * spec.costPerKm;
    loadSum += list.reduce((a, s) => a + s.weightKg, 0) / v.maxLoadKg;
  }
  const assigned = Object.keys(assignments).length;
  return {
    name, dispatchMinutes: round1(dispatchMinutes), assigned, total: ships.length, vehiclesUsed: byVehicle.size,
    avgLoadRate: byVehicle.size ? round1((loadSum / byVehicle.size) * 100) : 0,
    distanceKm: round1(distance), cost: Math.round(cost), onTimeRate: ships.length ? round1((onTime / ships.length) * 100) : 0, assignments,
  };
}

export function compareMethods(st: AppState, ships: Shipment[], now: string) {
  const snap = fleetSnapshot(st, ships);
  const manualAssign = manualDispatch(snap, ships);
  const manual = evaluateAssignments('傳統人工調度', snap, ships, manualAssign, ships.length * ASSUMPTIONS.manualMinPerShipment, now);
  const plan = planBatch(snap, ships.map((s) => s.id), now);
  const smartAssign: Record<string, string> = Object.fromEntries(plan.items.map((i) => [i.shipment.id, i.candidate.vehicle.id]));
  const smartMin = plan.computeMs / 60000 + (ships.length * ASSUMPTIONS.smartReviewSecPerShipment) / 60;
  const smart = evaluateAssignments('智慧調度', snap, ships, smartAssign, smartMin, now);
  return { manual, smart, computeMs: plan.computeMs, regions: [...new Set(ships.map((s) => REGION_MAP[s.region].name))] };
}
