import { describe, expect, it } from 'vitest';
import { createSeedState } from '../data/seed';
import type { AppState, Shipment } from '../types';
import { ACTIVE_STATUSES } from '../types';
import {
  addShipment, assignShipment, bindDriver, BizError, cancelAssignment, confirmReassignment, markDelivered, reportException,
  resolveException, setVehicleStatus, startDelivery, vehicleBreakdown, vehicleLoad, deleteShipments, updateShipment,
} from '../logic/ops';
import { evaluateCandidates, planBatch, applyBatch, planReassignment, sortForDispatch } from '../logic/dispatch';
import { compareMethods } from '../logic/compare';
import { comparisonSample } from '../data/seed';
import { dashboardKpis } from '../logic/kpi';
import { validateBackup } from '../services/storage';

const NOW = '2026-12-14T03:00:00.000Z'; // 臺北時間 11:00
const later = (min: number) => new Date(new Date(NOW).getTime() + min * 60000).toISOString();
const seed = () => createSeedState(NOW);

function noOverload(st: AppState) {
  for (const v of st.vehicles) expect(vehicleLoad(st, v.id)).toBeLessThanOrEqual(v.maxLoadKg + 1e-9);
}
function newShipment(st: AppState, over: Partial<Parameters<typeof addShipment>[1]> = {}): [AppState, string] {
  return addShipment(st, {
    orderNo: 'TEST-0001', sender: '測試商行', recipient: '王小明', address: '臺北市大安區復興南路一段 100 號', phone: '0912-345-678',
    region: 'TPE', weightKg: 5, cargoType: '一般貨物', priority: '一般', dueAt: later(240), note: '', ...over,
  }, NOW);
}

describe('模擬資料', () => {
  const st = seed();
  it('符合最低數量需求', () => {
    expect(st.shipments.length).toBeGreaterThanOrEqual(120);
    expect(st.vehicles).toHaveLength(15);
    expect(st.drivers).toHaveLength(20);
    expect(st.exceptions.length).toBeGreaterThanOrEqual(15);
    expect(new Set(st.vehicles.map((v) => v.type)).size).toBe(4);
  });
  it('貨物編號不重複、無超載、通過備份驗證', () => {
    expect(new Set(st.shipments.map((s) => s.id)).size).toBe(st.shipments.length);
    noOverload(st);
    expect(validateBackup(JSON.parse(JSON.stringify(st)))).toBeNull();
  });
  it('包含多種情境狀態與 30 日歷史', () => {
    const statuses = new Set(st.shipments.map((s) => s.status));
    for (const s of ['待派單', '已派單', '配送中', '已送達', '異常處理中'] as const) expect(statuses.has(s)).toBe(true);
    const days = new Set(st.shipments.map((s) => s.createdAt.slice(0, 10)));
    expect(days.size).toBeGreaterThanOrEqual(28);
  });
  it('相同時間與種子產生相同資料（可重現）', () => {
    const a = createSeedState(NOW); const b = createSeedState(NOW);
    expect(a.shipments.map((s) => s.id + s.status + (s.vehicleId ?? ''))).toEqual(b.shipments.map((s) => s.id + s.status + (s.vehicleId ?? '')));
  });
});

describe('貨物管理', () => {
  it('新增貨物產生不重複編號並進入待派單', () => {
    let st = seed();
    const [s1, id1] = newShipment(st); st = s1;
    const [s2, id2] = newShipment(st); st = s2;
    expect(id1).not.toBe(id2);
    expect(st.shipments.find((s) => s.id === id1)!.status).toBe('待派單');
  });
  it('表單驗證：電話格式、重量、期限', () => {
    const st = seed();
    expect(() => newShipment(st, { phone: '123' })).toThrow(BizError);
    expect(() => newShipment(st, { weightKg: 0 })).toThrow(/重量/);
    expect(() => newShipment(st, { dueAt: later(-10) })).toThrow(/晚於現在/);
  });
  it('已派單貨物修改重量不得造成超載', () => {
    let st = seed();
    [st] = newShipment(st, { weightKg: 10 });
    const s = st.shipments[0];
    const best = evaluateCandidates(st, s, NOW).candidates[0];
    st = assignShipment(st, s.id, best.vehicle.id, NOW);
    expect(() => updateShipment(st, s.id, { ...s, weightKg: 99999 }, NOW)).toThrow();
  });
  it('配送中貨物不可刪除', () => {
    const st = seed();
    const moving = st.shipments.find((s) => s.status === '配送中')!;
    expect(() => deleteShipments(st, [moving.id])).toThrow(/不可刪除/);
  });
});

describe('智慧調度演算法', () => {
  it('第一階段：排除維修中、停用、司機休假的車輛', () => {
    let st = seed();
    [st] = newShipment(st);
    const s = st.shipments[0];
    const ev = evaluateCandidates(st, s, NOW);
    const ids = ev.candidates.map((c) => c.vehicle.id);
    for (const v of st.vehicles.filter((x) => x.status === '維修中' || x.status === '停用')) expect(ids).not.toContain(v.id);
    expect(ev.excluded.find((e) => e.vehicle.id === 'V011')?.reasons.join()).toMatch(/維修中/);
  });
  it('第二階段：依優先級與期限排序', () => {
    const base = { dueAt: later(300), createdAt: NOW } as Shipment;
    const list = [
      { ...base, id: 'a', priority: '一般' }, { ...base, id: 'b', priority: '緊急', dueAt: later(400) },
      { ...base, id: 'c', priority: '緊急', dueAt: later(100) }, { ...base, id: 'd', priority: '優先' },
    ] as Shipment[];
    expect(sortForDispatch(list).map((s) => s.id)).toEqual(['c', 'b', 'd', 'a']);
  });
  it('第三、四階段：分數由高至低並附推薦理由，同區域優先', () => {
    let st = seed();
    [st] = newShipment(st, { region: 'KHH', address: '高雄市前鎮區中山二路 100 號' });
    const ev = evaluateCandidates(st, st.shipments[0], NOW);
    expect(ev.candidates.length).toBeGreaterThan(0);
    for (let i = 1; i < ev.candidates.length; i++) expect(ev.candidates[i - 1].score).toBeGreaterThanOrEqual(ev.candidates[i].score);
    expect(ev.candidates[0].vehicle.regions).toContain('KHH');
    expect(ev.candidates[0].reasons.length).toBeGreaterThanOrEqual(4);
    // 不得推薦非服務亦非鄰近區域的車輛（例如只服務臺北的機車）
    expect(ev.candidates.map((c) => c.vehicle.id)).not.toContain('V001');
  });
  it('機車不承接超過單件上限或大型物件', () => {
    let st = seed();
    [st] = newShipment(st, { weightKg: 30 });
    const ev = evaluateCandidates(st, st.shipments[0], NOW);
    expect(ev.candidates.every((c) => c.vehicle.type !== '機車')).toBe(true);
  });
  it('同一貨物不得重複派單', () => {
    let st = seed();
    [st] = newShipment(st);
    const s = st.shipments[0];
    const [a, b] = evaluateCandidates(st, s, NOW).candidates;
    st = assignShipment(st, s.id, a.vehicle.id, NOW);
    expect(() => assignShipment(st, s.id, b.vehicle.id, NOW)).toThrow(/重複派單/);
  });
  it('維修中車輛不得接受新任務', () => {
    let st = seed();
    [st] = newShipment(st, { region: 'TXG', address: '臺中市西屯區臺灣大道三段 99 號' });
    expect(() => assignShipment(st, st.shipments[0].id, 'V011', NOW)).toThrow(/維修中/);
  });
  it('車輛不得超過最大載重', () => {
    let st = seed();
    [st] = newShipment(st, { weightKg: 590, cargoType: '大型物件' });
    const s = st.shipments[0];
    // 把 V004（小型貨車 600kg）先塞到接近滿載
    let filler: string; [st, filler] = newShipment(st, { weightKg: 20 });
    st = assignShipment(st, filler, 'V004', NOW);
    expect(() => assignShipment(st, s.id, 'V004', NOW)).toThrow(/載重不足/);
    noOverload(st);
  });
  it('批次自動派單：無超載、無重複、全部仍經驗證', () => {
    let st = seed();
    for (let i = 0; i < 40; i++) [st] = newShipment(st, { weightKg: 40 + i * 5, region: (['TPE', 'NTP', 'TYN', 'TXG', 'KHH'] as const)[i % 5], address: '某市某區某路 1 號測試地址' });
    const pending = st.shipments.filter((s) => s.status === '待派單').map((s) => s.id);
    const plan = planBatch(st, pending, NOW);
    expect(plan.items.length + plan.unassigned.length).toBe(pending.length);
    const res = applyBatch(st, plan, NOW);
    expect(res.failed).toEqual([]);
    noOverload(res.state);
    for (const u of plan.unassigned) {
      expect(res.state.shipments.find((s) => s.id === u.shipment.id)!.status).toBe('待派單');
      expect(u.reasons.length).toBeGreaterThan(0);
    }
  });
  it('取消派單後回到待派單並釋放載重', () => {
    let st = seed();
    [st] = newShipment(st, { weightKg: 12 });
    const s = st.shipments[0];
    const v = evaluateCandidates(st, s, NOW).candidates[0].vehicle.id;
    const before = vehicleLoad(st, v);
    st = assignShipment(st, s.id, v, NOW);
    expect(vehicleLoad(st, v)).toBeCloseTo(before + 12);
    st = cancelAssignment(st, s.id, NOW);
    expect(vehicleLoad(st, v)).toBeCloseTo(before);
  });
});

describe('車隊與司機', () => {
  it('同一司機不得同時綁定不同車輛', () => {
    const st = seed();
    const idle = st.vehicles.find((v) => !st.shipments.some((s) => s.vehicleId === v.id && ACTIVE_STATUSES.includes(s.status)))!;
    expect(() => bindDriver(st, idle.id, 'D001')).toThrow(/已綁定/);
  });
  it('有任務的車輛不可直接設為停用', () => {
    const st = seed();
    const busy = st.shipments.find((s) => s.status === '配送中')!.vehicleId!;
    expect(() => setVehicleStatus(st, busy, '停用')).toThrow();
  });
});

describe('配送完成', () => {
  it('送達後更新狀態、實際送達時間、釋放載重與司機績效', () => {
    let st = seed();
    [st] = newShipment(st, { weightKg: 8 });
    const s = st.shipments[0];
    const v = evaluateCandidates(st, s, NOW).candidates[0].vehicle;
    st = assignShipment(st, s.id, v.id, NOW);
    const loadAssigned = vehicleLoad(st, v.id);
    const d0 = st.drivers.find((d) => d.id === v.driverId)!.completedCount;
    const k0 = dashboardKpis(st, NOW).done;
    st = startDelivery(st, s.id, later(5));
    expect(st.vehicles.find((x) => x.id === v.id)!.status).toBe('配送中');
    st = markDelivered(st, s.id, later(30));
    const after = st.shipments.find((x) => x.id === s.id)!;
    expect(after.status).toBe('已送達');
    expect(after.deliveredAt).toBe(later(30));
    expect(vehicleLoad(st, v.id)).toBeCloseTo(loadAssigned - 8);
    expect(st.drivers.find((d) => d.id === v.driverId)!.completedCount).toBe(d0 + 1);
    expect(dashboardKpis(st, later(30)).done).toBeGreaterThanOrEqual(k0 + 1);
  });
});

describe('異常改派', () => {
  it('車輛故障：標記維修中、暫停任務、產生通知、推薦備援並確認改派', () => {
    let st = seed();
    const busy = st.vehicles.find((v) => st.shipments.some((s) => s.vehicleId === v.id && s.status === '配送中'))!;
    const affectedIds = st.shipments.filter((s) => s.vehicleId === busy.id && ACTIVE_STATUSES.includes(s.status)).map((s) => s.id);
    const nNotif = st.notifications.length;
    let exId: string;
    [st, exId] = vehicleBreakdown(st, busy.id, '引擎故障', '高', NOW);
    expect(st.vehicles.find((v) => v.id === busy.id)!.status).toBe('維修中');
    for (const id of affectedIds) expect(st.shipments.find((s) => s.id === id)!.status).toBe('異常處理中');
    expect(st.notifications.length).toBe(nNotif + 1);
    // 改派確認前不得轉移
    for (const id of affectedIds) expect(st.shipments.find((s) => s.id === id)!.vehicleId).toBe(busy.id);
    const plan = planReassignment(st, exId, NOW);
    expect(plan).toHaveLength(affectedIds.length);
    const ok = plan.filter((p) => p.candidate);
    for (const p of ok) expect(p.candidate!.vehicle.id).not.toBe(busy.id);
    st = confirmReassignment(st, exId, ok.map((p) => ({ shipmentId: p.shipment.id, toVehicleId: p.candidate!.vehicle.id, etaAfter: p.candidate!.etaIso })), NOW);
    noOverload(st);
    const ev = st.exceptions.find((e) => e.id === exId)!;
    expect(ev.reassignments).toHaveLength(ok.length);
    if (ok.length === affectedIds.length) { expect(ev.status).toBe('已解決'); expect(vehicleLoad(st, busy.id)).toBe(0); }
    else expect(ev.status).toBe('處理中');
  });
  it('找不到備援車輛時保留待處理，不強制分配', () => {
    let st = seed();
    // 只服務高雄的機車 V003 載一件貨；其餘所有車輛停用/維修
    let sid: string;
    [st, sid] = newShipment(st, { region: 'KHH', address: '高雄市苓雅區四維三路 2 號', weightKg: 3 });
    st = assignShipment(st, sid, 'V003', NOW);
    st = startDelivery(st, sid, NOW);
    st = { ...st, vehicles: st.vehicles.map((v) => (v.id === 'V003' ? v : { ...v, status: '停用' as const })) };
    let exId: string;
    [st, exId] = vehicleBreakdown(st, 'V003', '輪胎爆胎', '中', NOW);
    const plan = planReassignment(st, exId, NOW);
    const mine = plan.find((p) => p.shipment.id === sid)!;
    expect(mine.candidate).toBeUndefined();
    expect(mine.reasons.length).toBeGreaterThan(0);
    expect(st.exceptions.find((e) => e.id === exId)!.status).toBe('待處理');
    expect(() => resolveException(st, exId, '恢復配送', '強制恢復', NOW)).toThrow(/不得強制分配/);
    expect(st.shipments.find((s) => s.id === sid)!.status).toBe('異常處理中');
  });
  it('一般異常可退回待派單重新調度', () => {
    let st = seed();
    const s = st.shipments.find((x) => x.status === '已派單')!;
    let exId: string;
    [st, exId] = reportException(st, { type: '配送地址錯誤', severity: '中', description: '查無此門牌', shipmentIds: [s.id] }, NOW);
    expect(st.shipments.find((x) => x.id === s.id)!.status).toBe('異常處理中');
    st = resolveException(st, exId, '退回待派單', '已取得正確地址', NOW);
    expect(st.shipments.find((x) => x.id === s.id)!.status).toBe('待派單');
    expect(st.exceptions.find((e) => e.id === exId)!.closedAt).toBe(NOW);
  });
});

describe('人工 vs 智慧調度比較', () => {
  it('使用同一組資料，結果可重現且不超載', () => {
    const st = seed();
    const sample = comparisonSample(NOW);
    const a = compareMethods(st, sample, NOW);
    const b = compareMethods(st, sample, NOW);
    expect(a.manual.total).toBe(60);
    expect(a.smart.total).toBe(60);
    expect(a.manual.assignments).toEqual(b.manual.assignments);
    expect(a.smart.assignments).toEqual(b.smart.assignments);
    expect(a.smart.dispatchMinutes).toBeLessThan(a.manual.dispatchMinutes);
    expect(a.smart.avgLoadRate).toBeLessThanOrEqual(100);
    expect(a.manual.avgLoadRate).toBeLessThanOrEqual(100);
  });
});

describe('KPI 與資料一致性', () => {
  it('儀表板數字與實際資料一致', () => {
    const st = seed();
    const k = dashboardKpis(st, NOW);
    expect(k.pending).toBe(st.shipments.filter((s) => s.status === '待派單' || s.status === '已派單').length);
    expect(k.inTransit).toBe(st.shipments.filter((s) => s.status === '配送中').length);
    expect(k.onTimeRate).toBeGreaterThan(0);
    expect(k.onTimeRate).toBeLessThanOrEqual(100);
  });
  it('備份驗證拒絕不合法資料', () => {
    const st = seed();
    expect(validateBackup({})).not.toBeNull();
    const dup = JSON.parse(JSON.stringify(st)); dup.shipments.push(dup.shipments[0]);
    expect(validateBackup(dup)).toMatch(/重複/);
    const over = JSON.parse(JSON.stringify(st));
    const s = over.shipments.find((x: Shipment) => x.status === '已派單'); s.weightKg = 99999;
    expect(validateBackup(over)).toMatch(/載重/);
  });
});
