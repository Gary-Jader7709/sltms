// QA 驗收回歸測試：每一項對應 QA_REPORT.md 中的問題編號
import { describe, expect, it } from 'vitest';
import { createSeedState, comparisonSample, promoDrafts } from '../data/seed';
import type { AppState, Shipment } from '../types';
import { ACTIVE_STATUSES } from '../types';
import {
  addShipment, assignShipment, BizError, currentEta, deleteShipments, markDelivered, reportException, resolveException,
  setDriverStatus, setVehicleStatus, startDelivery, updateShipment, vehicleBreakdown, vehicleLoad, confirmReassignment, getShipment,
} from '../logic/ops';
import { applyBatch, evaluateCandidates, planBatch, planReassignment } from '../logic/dispatch';
import { compareMethods, manualDispatch, fleetSnapshot } from '../logic/compare';
import { dashboardKpis, periodAnalytics } from '../logic/kpi';
import { validateBackup } from '../services/storage';
import { toCSV } from '../utils/csv';
import { dayKey } from '../utils/format';

const NOW = '2026-12-14T03:00:00.000Z';
const later = (min: number) => new Date(new Date(NOW).getTime() + min * 60000).toISOString();
const seed = () => createSeedState(NOW);
const input = (over: Partial<Parameters<typeof addShipment>[1]> = {}) => ({
  orderNo: 'QA-0001', sender: '測試商行', recipient: '王小明', address: '臺北市大安區復興南路一段 100 號', phone: '0912-345-678',
  region: 'TPE' as const, weightKg: 5, cargoType: '一般貨物' as const, priority: '一般' as const, dueAt: later(240), note: '', ...over,
});

/** 全域不變條件：任何操作後都必須成立 */
function invariants(st: AppState) {
  const ids = new Set<string>();
  for (const s of st.shipments) {
    expect(ids.has(s.id)).toBe(false); ids.add(s.id);
    if (ACTIVE_STATUSES.includes(s.status)) {
      expect(s.vehicleId, `${s.id} 進行中卻無車輛`).toBeTruthy();
      expect(st.vehicles.some((v) => v.id === s.vehicleId), `${s.id} 指向不存在的車輛`).toBe(true);
    }
    if (s.status === '待派單') expect(s.vehicleId).toBeUndefined();
    expect(s.progress).toBeGreaterThanOrEqual(0);
    expect(s.progress).toBeLessThanOrEqual(100);
  }
  for (const v of st.vehicles) {
    const load = vehicleLoad(st, v.id);
    expect(load).toBeGreaterThanOrEqual(0);
    expect(load, `${v.plate} 超載`).toBeLessThanOrEqual(v.maxLoadKg + 1e-9);
  }
  const bound = new Map<string, string>();
  for (const v of st.vehicles) if (v.driverId) { expect(bound.has(v.driverId), `司機 ${v.driverId} 綁兩輛車`).toBe(false); bound.set(v.driverId, v.id); }
  for (const d of st.drivers) if (d.vehicleId) expect(st.vehicles.find((v) => v.id === d.vehicleId)?.driverId).toBe(d.id);
  // 進行中貨物的司機必須是車輛目前綁定的司機
  for (const s of st.shipments) if (ACTIVE_STATUSES.includes(s.status) && s.status !== '異常處理中') expect(st.vehicles.find((v) => v.id === s.vehicleId)?.driverId).toBe(s.driverId);
  // 進行中異常處理貨物必須有未結案的異常事件
  for (const s of st.shipments.filter((x) => x.status === '異常處理中'))
    expect(st.exceptions.some((e) => e.status !== '已解決' && e.shipmentIds.includes(s.id)), `${s.id} 異常處理中但沒有未結案異常`).toBe(true);
}

describe('QA-01 編輯貨物不得以舊快照覆蓋狀態（P1）', () => {
  it('開啟編輯後貨物已派單，儲存時不可把狀態改回待派單', () => {
    let st = seed();
    let id: string; [st, id] = addShipment(st, input(), NOW);
    const snapshot = { ...getShipment(st, id)! } as Shipment & { dueLocal?: string };
    const best = evaluateCandidates(st, snapshot, NOW).candidates[0];
    st = assignShipment(st, id, best.vehicle.id, NOW);
    // 表單送出的是開啟時的快照（含 status / vehicleId / timeline 等欄位）
    st = updateShipment(st, id, { ...snapshot, dueLocal: 'x', note: '修改備註' } as never, NOW);
    const s = getShipment(st, id)!;
    expect(s.status).toBe('已派單');
    expect(s.vehicleId).toBe(best.vehicle.id);
    expect(s.note).toBe('修改備註');
    expect('dueLocal' in s).toBe(false);
    invariants(st);
  });
});

describe('QA-02 異常結案不得留下卡住的貨物（P1）', () => {
  it('一般異常「僅結案」時若貨物仍異常處理中，應拒絕', () => {
    let st = seed();
    const s = st.shipments.find((x) => x.status === '已派單')!;
    let ex: string; [st, ex] = reportException(st, { type: '收件人不在', severity: '低', description: '未接電話', shipmentIds: [s.id] }, NOW);
    expect(() => resolveException(st, ex, '僅結案', '結案', NOW)).toThrow(BizError);
    st = resolveException(st, ex, '恢復配送', '已聯繫', NOW);
    invariants(st);
  });
  it('車輛故障：車輛修復前不可恢復配送；未轉移完不可僅結案；可退回待派單', () => {
    let st = seed();
    const v = st.vehicles.find((x) => st.shipments.some((s) => s.vehicleId === x.id && s.status === '配送中'))!;
    let ex: string; [st, ex] = vehicleBreakdown(st, v.id, '故障', '高', NOW);
    expect(() => resolveException(st, ex, '恢復配送', 'x', NOW)).toThrow(/不得強制/);
    expect(() => resolveException(st, ex, '僅結案', 'x', NOW)).toThrow(/尚有/);
    const st2 = resolveException(st, ex, '退回待派單', '改由明日重新調度', NOW);
    invariants(st2);
    expect(st2.exceptions.find((e) => e.id === ex)!.status).toBe('已解決');
  });
  it('車輛修復後可恢復原車配送', () => {
    let st = seed();
    const v = st.vehicles.find((x) => st.shipments.some((s) => s.vehicleId === x.id && s.status === '配送中'))!;
    let ex: string; [st, ex] = vehicleBreakdown(st, v.id, '故障', '高', NOW);
    st = setVehicleStatus(st, v.id, '可用');
    st = resolveException(st, ex, '恢復配送', '現場修復完成', NOW);
    invariants(st);
    expect(st.shipments.filter((s) => s.vehicleId === v.id).some((s) => s.status === '異常處理中')).toBe(false);
  });
  it('確認改派只接受仍在異常處理中的貨物', () => {
    let st = seed();
    const v = st.vehicles.find((x) => st.shipments.some((s) => s.vehicleId === x.id && s.status === '配送中'))!;
    let ex: string; [st, ex] = vehicleBreakdown(st, v.id, '故障', '高', NOW);
    const plan = planReassignment(st, ex, NOW).filter((p) => p.candidate);
    const choices = plan.map((p) => ({ shipmentId: p.shipment.id, toVehicleId: p.candidate!.vehicle.id, etaAfter: p.candidate!.etaIso }));
    st = confirmReassignment(st, ex, choices.slice(0, 1), NOW);
    // 重複點擊同一批確認
    expect(() => confirmReassignment(st, ex, choices.slice(0, 1), NOW)).toThrow(BizError);
    invariants(st);
  });
});

describe('QA-03 刪除貨物不得產生孤立關聯（P2）', () => {
  it('異常處理中或屬於未結案異常的貨物不可刪除', () => {
    let st = seed();
    const s = st.shipments.find((x) => x.status === '已派單')!;
    [st] = reportException(st, { type: '貨物損壞', severity: '中', description: '外箱破損', shipmentIds: [s.id] }, NOW);
    expect(() => deleteShipments(st, [s.id])).toThrow(/異常/);
  });
});

describe('QA-04 ETA 只對進行中貨物顯示（P2）', () => {
  it('配送失敗、異常暫停的貨物沒有預估送達時間', () => {
    let st = seed();
    const v = st.vehicles.find((x) => st.shipments.some((s) => s.vehicleId === x.id && s.status === '配送中'))!;
    [st] = vehicleBreakdown(st, v.id, '故障', '高', NOW);
    const paused = st.shipments.find((s) => s.vehicleId === v.id && s.status === '異常處理中')!;
    expect(currentEta(st, paused, NOW)).toBeUndefined();
    const failed = st.shipments.find((s) => s.status === '配送失敗')!;
    expect(currentEta(st, failed, NOW)).toBeUndefined();
  });
});

describe('QA-05 匯入資料驗證（P1）', () => {
  const good = () => JSON.parse(JSON.stringify(seed()));
  it.each([
    ['車輛缺少服務區域', (d: AppState) => { (d.vehicles[0] as unknown as Record<string, unknown>).regions = undefined; }],
    ['車輛服務區域不合法', (d: AppState) => { d.vehicles[0].regions = ['XXX' as never]; }],
    ['司機欄位缺漏', (d: AppState) => { (d.drivers[0] as unknown as Record<string, unknown>).name = 5; }],
    ['貨物日期不合法', (d: AppState) => { d.shipments[0].createdAt = 'not-a-date'; }],
    ['貨物優先級不合法', (d: AppState) => { d.shipments[0].priority = '超急' as never; }],
    ['貨物目的地座標缺漏', (d: AppState) => { (d.shipments[0] as unknown as Record<string, unknown>).dest = null; }],
    ['進度超出範圍', (d: AppState) => { d.shipments[0].progress = 150; }],
    ['貨物指派不存在的司機', (d: AppState) => { const s = d.shipments.find((x) => x.status === '已派單')!; s.driverId = 'D999'; }],
    ['異常事件欄位缺漏', (d: AppState) => { (d.exceptions[0] as unknown as Record<string, unknown>).shipmentIds = 'x'; }],
    ['車輛與司機綁定不對稱', (d: AppState) => { d.drivers[0].vehicleId = 'V002'; }],
    ['重量為字串', (d: AppState) => { (d.shipments[0] as unknown as Record<string, unknown>).weightKg = '5'; }],
  ])('拒絕：%s', (_n, mutate) => {
    const d = good(); mutate(d);
    expect(validateBackup(d)).not.toBeNull();
  });
  it('完整備份仍可通過', () => expect(validateBackup(good())).toBeNull());
});

describe('QA-06 CSV 公式注入防護（P2）', () => {
  it('以 = + - @ 開頭的文字會加上單引號', () => {
    const csv = toCSV(['a', 'b', 'c'], [['=HYPERLINK("x")', '+886', -5]]);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain(`'+886`);
    expect(csv.split('\r\n')[1].endsWith(',-5')).toBe(true); // 數值不受影響
  });
});

describe('QA-07 人工 vs 智慧比較公平性（P1）', () => {
  it('人工調度在本區無車時也會改找鄰近區域（與智慧調度條件一致）', () => {
    const st = seed();
    // 讓所有服務新竹的車輛（含鄰近）以外：新竹單獨服務車只有跨區車，人工應能找到鄰近車
    const s = comparisonSample(NOW).find((x) => x.region === 'HSZ')!;
    const snap = fleetSnapshot(st, [s]);
    const noHsz = { ...snap, vehicles: snap.vehicles.map((v) => ({ ...v, regions: v.regions.filter((r) => r !== 'HSZ') })).map((v) => (v.regions.length ? v : { ...v, regions: ['TPE' as const] })) };
    const r = manualDispatch(noHsz, [s]);
    expect(r[s.id]).toBeTruthy();
  });
  it('準時率以相同出車時間計算（派單耗時另列）', () => {
    const st = seed();
    const res = compareMethods(st, comparisonSample(NOW), NOW);
    expect(res.manual.onTimeRate).toBeGreaterThan(0);
    expect(res.manual.onTimeRateWithDispatchDelay).toBeLessThanOrEqual(res.manual.onTimeRate);
  });
});

describe('QA-08 分析裝載率不得超過 100%（P2）', () => {
  it('各車輛平均日裝載率介於 0–100%', () => {
    const st = seed();
    const a = periodAnalytics(st, dayKey(new Date(NOW).getTime() - 29 * 86400000), dayKey(NOW), 'ALL');
    for (const v of a.vehStats) { expect(v.avgLoadRate).toBeGreaterThanOrEqual(0); expect(v.avgLoadRate).toBeLessThanOrEqual(100); }
  });
});

describe('QA-09 模擬資料合理性（P2）', () => {
  it('歷史準時率與平均配送時間落在合理區間', () => {
    const k = dashboardKpis(seed(), NOW);
    expect(k.onTimeRate).toBeGreaterThan(80);
    expect(k.onTimeRate).toBeLessThan(97);
    expect(k.avgDeliveryMin).toBeGreaterThan(20);
    expect(k.avgDeliveryMin).toBeLessThan(120);
  });
  it('多次產生促銷訂單時訂單編號不重複', () => {
    const a = promoDrafts(20, 1, 1000).map((d) => d.orderNo);
    const b = promoDrafts(20, 1, 1020).map((d) => d.orderNo);
    expect(new Set([...a, ...b]).size).toBe(40);
  });
});

describe('QA-10 極端情境', () => {
  it('沒有任何貨物：KPI 與分析不產生 NaN', () => {
    const st = { ...seed(), shipments: [], exceptions: [] };
    const k = dashboardKpis(st, NOW);
    for (const v of Object.values(k)) expect(Number.isNaN(v as number)).toBe(false);
    const a = periodAnalytics(st, '2026-11-01', '2026-12-14', 'ALL');
    expect(Number.isNaN(a.onTimeRate) || Number.isNaN(a.avgHandleMin)).toBe(false);
  });
  it('沒有可用車輛：批次派單全部保留待派單並說明原因', () => {
    let st = seed();
    st = { ...st, vehicles: st.vehicles.map((v) => ({ ...v, status: '停用' as const })) };
    const pending = st.shipments.filter((s) => s.status === '待派單').map((s) => s.id);
    const plan = planBatch(st, pending, NOW);
    expect(plan.items).toHaveLength(0);
    expect(plan.unassigned).toHaveLength(pending.length);
    expect(plan.unassigned[0].reasons.join()).toMatch(/停用/);
  });
  it('所有司機都不可用', () => {
    let st = seed();
    for (const d of st.drivers) { try { st = setDriverStatus(st, d.id, '休假'); } catch { /* 有任務者不可設定 */ } }
    st = { ...st, drivers: st.drivers.map((d) => ({ ...d, status: '休假' as const })) };
    let id: string; [st, id] = addShipment(st, input(), NOW);
    expect(evaluateCandidates(st, getShipment(st, id)!, NOW).candidates).toHaveLength(0);
  });
  it('所有車輛已滿載：不會超載', () => {
    let st = seed();
    for (let i = 0; i < 200; i++) [st] = addShipment(st, input({ weightKg: 280, cargoType: '大型物件', region: (['TPE', 'NTP', 'TYN', 'TXG', 'KHH', 'TNN', 'HSZ'] as const)[i % 7] }), NOW);
    const plan = planBatch(st, st.shipments.filter((s) => s.status === '待派單').map((s) => s.id), NOW);
    const r = applyBatch(st, plan, NOW);
    expect(r.failed).toEqual([]);
    expect(plan.unassigned.length).toBeGreaterThan(0);
    invariants(r.state);
  });
  it('單筆重量超過所有車輛：輸入驗證拒絕', () => {
    expect(() => addShipment(seed(), input({ weightKg: 3000 }), NOW)).toThrow(/2,500/);
  });
  it('大量貨物同時派單（1,000 筆）在合理時間內完成且無超載', () => {
    let st = seed();
    const drafts = promoDrafts(1000, 42, 0);
    for (const d of drafts) [st] = addShipment(st, { ...d, dueAt: later(d.dueHours * 60) }, NOW);
    const ids = st.shipments.filter((s) => s.status === '待派單').map((s) => s.id);
    const t0 = performance.now();
    const plan = planBatch(st, ids, NOW);
    const ms = performance.now() - t0;
    const r = applyBatch(st, plan, NOW);
    expect(r.failed).toEqual([]);
    invariants(r.state);
    expect(ms).toBeLessThan(5000);
    console.log(`1000 筆批次派單：可派 ${plan.items.length}、保留 ${plan.unassigned.length}、運算 ${ms.toFixed(0)} ms`);
  });
  it('多輛車同時故障：各自改派不互相超載', () => {
    let st = seed();
    const busy = st.vehicles.filter((v) => st.shipments.some((s) => s.vehicleId === v.id && s.status === '配送中')).slice(0, 3);
    const exIds: string[] = [];
    for (const v of busy) { let ex: string; [st, ex] = vehicleBreakdown(st, v.id, '故障', '高', NOW); exIds.push(ex); }
    for (const ex of exIds) {
      const plan = planReassignment(st, ex, NOW).filter((p) => p.candidate);
      for (const p of plan) expect(busy.map((b) => b.id)).not.toContain(p.candidate!.vehicle.id);
      if (plan.length) st = confirmReassignment(st, ex, plan.map((p) => ({ shipmentId: p.shipment.id, toVehicleId: p.candidate!.vehicle.id, etaAfter: p.candidate!.etaIso })), NOW);
      invariants(st);
    }
  });
  it('完整流程後全域不變條件成立（新增→派單→出車→送達→刪除）', () => {
    let st = seed();
    let id: string; [st, id] = addShipment(st, input(), NOW);
    st = assignShipment(st, id, evaluateCandidates(st, getShipment(st, id)!, NOW).candidates[0].vehicle.id, NOW);
    st = startDelivery(st, id, NOW);
    st = markDelivered(st, id, later(30));
    st = deleteShipments(st, [id]);
    invariants(st);
  });
  it('初始展示資料本身符合全部不變條件', () => invariants(seed()));
});

describe('QA-09b 模擬資料時間順序', () => {
  it('每筆貨物：建立 ≤ 派單 ≤ 出車 ≤ 送達，且期限晚於建立', () => {
    for (const s of seed().shipments) {
      const t = (x?: string) => (x ? new Date(x).getTime() : NaN);
      expect(t(s.dueAt)).toBeGreaterThan(t(s.createdAt));
      if (s.dispatchedAt) expect(t(s.dispatchedAt)).toBeGreaterThanOrEqual(t(s.createdAt));
      if (s.departedAt) expect(t(s.departedAt)).toBeGreaterThanOrEqual(t(s.dispatchedAt));
      if (s.deliveredAt) expect(t(s.deliveredAt)).toBeGreaterThan(t(s.departedAt));
    }
  });
});
