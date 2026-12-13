// ===== 模擬資料產生器（固定亂數種子，資料具關聯一致性） =====
// 所有姓名、電話、車牌、地址皆為虛構，不對應任何真實個人或車輛。

import type { AppState, CargoType, Driver, ExceptionEvent, ExceptionType, Priority, RegionId, Shipment, Vehicle, VehicleType } from '../types';
import { REGIONS, REGION_MAP, VEHICLE_SPECS } from './regions';
import { roadKm, travelMinutes } from '../logic/geo';
import { advanceProgress, assignShipment, checkDelays, jitter, notify, reportException, round1, startDelivery, syncStatuses } from '../logic/ops';
import { planBatch } from '../logic/dispatch';
import { dayKey } from '../utils/format';

export const SCHEMA_VERSION = 1;

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Rng = () => number;
const pick = <T,>(r: Rng, a: readonly T[]) => a[Math.floor(r() * a.length)];
const between = (r: Rng, a: number, b: number) => a + r() * (b - a);
const MIN = 60000;

const SURNAMES = ['陳', '林', '黃', '張', '李', '王', '吳', '劉', '蔡', '楊', '許', '鄭', '謝', '郭', '洪', '曾', '邱', '廖', '賴', '周'];
const GIVEN = ['冠宇', '雅婷', '承恩', '怡君', '家豪', '詩涵', '俊傑', '佳穎', '柏翰', '宜蓁', '彥廷', '欣妤', '宗翰', '思妤', '品睿', '郁婷', '志明', '淑芬', '建宏', '美玲', '育誠', '惠如', '文傑', '珮瑜'];
const COMPANIES = ['晨光選物商行', '好日子電商', '北辰生活百貨', '青田書房', '山海食品行', '禾豐農產', '日日鮮冷鏈', '小島文具', '安穩家具工坊', '藍點3C商城', '微光美妝', '甜心烘焙坊'];
const ROADS = ['中山路', '中正路', '民生路', '復興路', '光明街', '和平東路', '成功路', '文化路', '自由路', '建國路', '仁愛路', '信義路', '民權路', '公園路'];

export const fakeName = (r: Rng) => pick(r, SURNAMES) + pick(r, GIVEN);
export const fakePhone = (r: Rng) => `09${Math.floor(between(r, 10, 99))}-${String(Math.floor(between(r, 100, 999)))}-${String(Math.floor(between(r, 100, 999)))}`;

const CARGO_WEIGHTS: Record<CargoType, [number, number]> = { 文件: [0.2, 2], 一般貨物: [1, 40], 易碎品: [1, 25], 冷藏品: [3, 60], 大型物件: [60, 400] };
const PRIORITY_HOURS: Record<Priority, number> = { 緊急: 4, 優先: 8, 一般: 24 };
const REGION_WEIGHT: [RegionId, number][] = [['TPE', 22], ['NTP', 22], ['TYN', 14], ['HSZ', 7], ['TXG', 14], ['TNN', 9], ['KHH', 12]];

function pickRegion(r: Rng): RegionId {
  const total = REGION_WEIGHT.reduce((a, [, w]) => a + w, 0);
  let x = r() * total;
  for (const [id, w] of REGION_WEIGHT) { if ((x -= w) < 0) return id; }
  return 'TPE';
}
function pickCargo(r: Rng): CargoType {
  const x = r();
  return x < 0.5 ? '一般貨物' : x < 0.65 ? '文件' : x < 0.8 ? '易碎品' : x < 0.93 ? '冷藏品' : '大型物件';
}
function pickPriority(r: Rng): Priority { const x = r(); return x < 0.65 ? '一般' : x < 0.88 ? '優先' : '緊急'; }

export interface OrderDraft { orderNo: string; sender: string; recipient: string; address: string; phone: string; region: RegionId; dest: { lat: number; lng: number }; weightKg: number; cargoType: CargoType; priority: Priority; dueHours: number; note: string }

/** 產生一筆虛構訂單草稿 */
export function draftOrder(r: Rng, n: number, regionOverride?: RegionId, promo = false): OrderDraft {
  const region = regionOverride ?? pickRegion(r);
  const reg = REGION_MAP[region];
  const dist = pick(r, reg.districts);
  const cargoType = promo ? (r() < 0.75 ? '一般貨物' : '易碎品') : pickCargo(r);
  const [wa, wb] = CARGO_WEIGHTS[cargoType];
  const priority = promo ? (r() < 0.7 ? '一般' : '優先') : pickPriority(r);
  return {
    orderNo: `${promo ? 'PRM' : 'ORD'}-${String(100000 + n).slice(-6)}`,
    sender: pick(r, COMPANIES), recipient: fakeName(r),
    address: `${reg.name}${dist.name}${pick(r, ROADS)}${Math.floor(between(r, 1, 300))}號${r() < 0.4 ? `${Math.floor(between(r, 2, 15))}樓` : ''}`,
    phone: fakePhone(r), region, dest: jitter(dist, r), weightKg: round1(between(r, wa, wb)), cargoType, priority,
    dueHours: PRIORITY_HOURS[priority] + (priority === '一般' ? between(r, 0, 12) : between(r, 0, 2)), note: r() < 0.2 ? pick(r, ['請先電話聯絡', '管理室代收', '易碎請小心輕放', '下午收件', '公司行號，週末不收']) : '',
  };
}

function draftToShipment(d: OrderDraft, id: string, createdMs: number): Shipment {
  const reg = REGION_MAP[d.region];
  const createdAt = new Date(createdMs).toISOString();
  return {
    id, orderNo: d.orderNo, sender: d.sender, recipient: d.recipient, address: d.address, phone: d.phone, region: d.region, dest: d.dest,
    weightKg: d.weightKg, cargoType: d.cargoType, priority: d.priority, createdAt, dueAt: new Date(createdMs + d.dueHours * 3600000).toISOString(),
    status: '待派單', progress: 0, distanceKm: round1(roadKm(reg.depot, d.dest)), note: d.note,
    timeline: [{ time: createdAt, status: '待派單', note: `貨物建立，進入 ${reg.depotName}` }],
  };
}

const ymd = (ms: number) => dayKey(ms).slice(2).replace(/-/g, '');

// 車隊配置：15 輛（機車 3、小型 5、中型 4、大型 3）
const FLEET: [VehicleType, RegionId[]][] = [
  ['機車', ['TPE']], ['機車', ['NTP', 'TPE']], ['機車', ['KHH']],
  ['小型貨車', ['TPE', 'NTP']], ['小型貨車', ['NTP', 'TPE']], ['小型貨車', ['TYN', 'HSZ']], ['小型貨車', ['TXG']], ['小型貨車', ['TNN', 'KHH']],
  ['中型貨車', ['TPE', 'NTP', 'TYN']], ['中型貨車', ['TYN', 'NTP']], ['中型貨車', ['TXG', 'HSZ']], ['中型貨車', ['KHH', 'TNN']],
  ['大型貨車', ['NTP', 'TYN']], ['大型貨車', ['TXG', 'HSZ']], ['大型貨車', ['KHH', 'TNN']],
];
const PLATE_PREFIX: Record<VehicleType, string[]> = { 機車: ['MKA', 'MQB', 'MRC'], 小型貨車: ['KLA', 'KLB', 'KLC', 'KLD', 'KLE'], 中型貨車: ['KTA', 'KTB', 'KTC', 'KTD'], 大型貨車: ['KXA', 'KXB', 'KXC'] };

export function createSeedState(nowIso: string = new Date().toISOString(), seed = 20261214): AppState {
  const r = mulberry32(seed);
  const now = new Date(nowIso).getTime();
  const typeCounter: Record<string, number> = {};
  const vehicles: Vehicle[] = FLEET.map(([type, regions], i) => {
    const k = typeCounter[type] = (typeCounter[type] ?? -1) + 1;
    return {
      id: `V${String(i + 1).padStart(3, '0')}`, plate: `${PLATE_PREFIX[type][k]}-${String(Math.floor(between(r, 1000, 9999)))}`, type,
      maxLoadKg: VEHICLE_SPECS[type].maxLoadKg, regions, driverId: `D${String(i + 1).padStart(3, '0')}`, status: '可用', deliveriesCount: 0,
      maintenance: [{ id: `M${i}a`, date: new Date(now - between(r, 20, 80) * 86400000).toISOString(), type: '定期保養', description: '定期保養：機油、煞車、胎壓檢查', costNTD: type === '機車' ? 1200 : 4500, done: true }],
    };
  });
  const usedNames = new Set<string>();
  const drivers: Driver[] = Array.from({ length: 20 }, (_, i) => {
    let name = fakeName(r);
    while (usedNames.has(name)) name = fakeName(r);
    usedNames.add(name);
    return { id: `D${String(i + 1).padStart(3, '0')}`, name, phone: fakePhone(r), status: i === 17 ? '休假' : i === 19 ? '下班' : '待命', vehicleId: i < 15 ? `V${String(i + 1).padStart(3, '0')}` : undefined, completedCount: 0, onTimeCount: 0 };
  });

  let seq = 0;
  const shipments: Shipment[] = [];
  const exceptions: ExceptionEvent[] = [];
  const histIdx: Shipment[] = [];

  // ----- 30 日歷史配送紀錄（第 1–29 日前） -----
  for (let day = 29; day >= 1; day--) {
    const dayStart = new Date(`${dayKey(now - day * 86400000)}T00:00:00+08:00`).getTime();
    const count = 13 + Math.floor(r() * 8) + (day % 7 === 2 ? 8 : 0); // 每週一次促銷高峰
    for (let j = 0; j < count; j++) {
      const d = draftOrder(r, ++seq);
      const created = dayStart + between(r, 7.5, 17) * 3600000;
      const s = draftToShipment(d, `SHP-${ymd(created)}-${String(seq).padStart(4, '0')}`, created);
      const cands = vehicles.filter((v) => v.regions.includes(s.region) && s.weightKg <= VEHICLE_SPECS[v.type].maxItemKg && !(v.type === '機車' && (s.cargoType === '大型物件' || s.cargoType === '冷藏品')));
      const v = pick(r, cands.length ? cands : vehicles.filter((x) => x.type === '大型貨車'));
      const drv = drivers.find((x) => x.id === v.driverId)!;
      const dist = round1(roadKm(REGION_MAP[v.regions[0]].depot, s.dest));
      const dispatched = created + between(r, 10, 45) * MIN;
      const departed = dispatched + between(r, 20, 70) * MIN;
      const failed = r() < 0.035;
      // 一般情況：行駛時間＋前方停靠／卸貨 10–60 分鐘；約 9% 因塞車、收件人改約等原因逾期 10–120 分鐘（QA-09）
      const normalMs = departed + (travelMinutes(dist, v.type) + between(r, 10, 60)) * MIN;
      const late = r() < 0.09;
      let dueMs = new Date(s.dueAt).getTime();
      let deliveredMs = Math.min(Math.max(normalMs, departed + 15 * MIN), dueMs - 5 * MIN);
      if (late) {
        // 逾期情境：實際多花 30–120 分鐘（塞車、改約），並以較緊的承諾時段（期限早於實際送達 10–90 分鐘）表示
        deliveredMs = normalMs + between(r, 30, 120) * MIN;
        dueMs = Math.max(deliveredMs - between(r, 10, 90) * MIN, created + 60 * MIN); // 期限仍晚於建立時間
        s.dueAt = new Date(dueMs).toISOString();
      }
      s.vehicleId = v.id; s.driverId = drv.id; s.distanceKm = dist;
      s.dispatchedAt = new Date(dispatched).toISOString(); s.departedAt = new Date(departed).toISOString();
      s.timeline.push({ time: s.dispatchedAt, status: '已派單', note: `派單：${v.plate}／司機 ${drv.name}` }, { time: s.departedAt, status: '配送中', note: `${v.plate} 自物流中心出車` });
      if (failed) {
        s.status = '配送失敗'; s.progress = 90;
        s.timeline.push({ time: new Date(deliveredMs).toISOString(), status: '配送失敗', note: '收件人多次聯繫未果，退回物流中心' });
      } else {
        s.status = '已送達'; s.progress = 100; s.deliveredAt = new Date(deliveredMs).toISOString();
        const onTime = deliveredMs <= new Date(s.dueAt).getTime();
        s.timeline.push({ time: s.deliveredAt, status: '已送達', note: onTime ? '準時送達，收件人已簽收' : '已送達（逾期）' });
        drv.completedCount++; if (onTime) drv.onTimeCount++;
        v.deliveriesCount++;
      }
      shipments.push(s);
      histIdx.push(s);
    }
  }

  // ----- 歷史異常事件（13 筆，已結案） -----
  const histTypes: ExceptionType[] = ['交通阻塞', '收件人不在', '配送延遲', '貨物損壞', '配送地址錯誤', '交通阻塞', '收件人不在', '貨物遺失', '其他異常', '配送延遲', '貨物損壞', '配送地址錯誤'];
  const failedOnes = histIdx.filter((s) => s.status === '配送失敗');
  const lateOnes = histIdx.filter((s) => s.status === '已送達' && s.deliveredAt! > s.dueAt);
  histTypes.forEach((type, i) => {
    const pool = type === '收件人不在' || type === '配送地址錯誤' ? (failedOnes.length ? failedOnes : histIdx) : type === '配送延遲' || type === '交通阻塞' ? (lateOnes.length ? lateOnes : histIdx) : histIdx;
    const s = pool[(i * 7) % pool.length];
    const occurred = new Date(s.departedAt!).getTime() + between(r, 20, 60) * MIN;
    const handle = between(r, 25, 240) * MIN;
    const sev = type === '貨物遺失' ? '高' : type === '貨物損壞' ? '中' : pick(r, ['低', '中'] as const);
    exceptions.push({
      id: `EXC-${ymd(occurred)}-${String(i + 1).padStart(3, '0')}`, occurredAt: new Date(occurred).toISOString(), shipmentIds: [s.id], vehicleId: s.vehicleId, driverId: s.driverId,
      type, severity: sev, description: { 交通阻塞: '國道壅塞，車流回堵約 3 公里', 收件人不在: '收件人不在家，電話未接', 配送延遲: '前一站卸貨時間過長', 貨物損壞: '外箱破損，內容物輕微受損', 配送地址錯誤: '門牌號碼不存在，需與寄件人確認', 貨物遺失: '轉運時貨物條碼無法掃描，暫時找不到貨物', 其他異常: '收件社區管制車輛進入', 車輛故障: '' }[type],
      status: '已解決', progressNote: '已結案', result: { 交通阻塞: '改走替代道路，延後送達', 收件人不在: '改約隔日配送／退回寄件人', 配送延遲: '通知收件人新的送達時間', 貨物損壞: '拍照存證並啟動理賠流程', 配送地址錯誤: '取得正確地址後重新配送', 貨物遺失: '於轉運站角落尋獲，補送完成', 其他異常: '改由社區管理室代收', 車輛故障: '' }[type],
      closedAt: new Date(occurred + handle).toISOString(), reassignments: [],
    });
  });
  // 歷史車輛故障一筆（已結案）
  {
    const s = histIdx[Math.floor(histIdx.length * 0.6)];
    const occurred = new Date(s.departedAt!).getTime() + 30 * MIN;
    const v = vehicles.find((x) => x.id === s.vehicleId)!;
    exceptions.push({
      id: `EXC-${ymd(occurred)}-013`, occurredAt: new Date(occurred).toISOString(), shipmentIds: [s.id], vehicleId: v.id, driverId: v.driverId, type: '車輛故障', severity: '高',
      description: `${v.plate} 引擎溫度過高，路邊停車檢查`, status: '已解決', progressNote: '已結案', result: '由備援車輛接駁完成配送，原車送廠維修', closedAt: new Date(occurred + 55 * MIN).toISOString(), reassignments: [],
    });
    v.maintenance.unshift({ id: 'Mhist', date: new Date(occurred).toISOString(), type: '故障維修', description: '水箱及冷卻系統維修（歷史故障）', costNTD: 8600, done: true });
  }

  let st: AppState = { schemaVersion: SCHEMA_VERSION, seededAt: nowIso, seq, shipments, vehicles, drivers, exceptions, notifications: [], dispatchLogs: [], auditLogs: [] };

  // 一輛車目前維修中（定期保養）
  st.vehicles = st.vehicles.map((v) => (v.id === 'V011' ? { ...v, status: '維修中', maintenance: [{ id: 'Mnow', date: new Date(now - 3 * 3600000).toISOString(), type: '定期保養', description: '煞車來令片更換、底盤檢查', costNTD: 6800, done: false }, ...v.maintenance] } : v));

  // ----- 今日貨物（40 筆）：透過真實的派單與配送函式建立，確保載重與狀態一致 -----
  const todayStart = new Date(`${dayKey(now)}T00:00:00+08:00`).getTime();
  const span = Math.max(30 * MIN, Math.min(9 * 3600000, now - todayStart - MIN));
  const todays: Shipment[] = [];
  for (let j = 0; j < 40; j++) {
    const d = draftOrder(r, ++seq);
    const created = now - span + (span * j) / 40 + between(r, 0, 5) * MIN;
    const s = draftToShipment(d, `SHP-${ymd(Math.min(created, now))}-${String(seq).padStart(4, '0')}`, Math.min(created, now - MIN));
    // 今日貨物期限至少為現在之後 1 小時，避免初始即大量逾期
    if (new Date(s.dueAt).getTime() < now + 60 * MIN) s.dueAt = new Date(now + between(r, 60, 240) * MIN).toISOString();
    todays.push(s);
  }
  st = { ...st, seq, shipments: [...todays.slice().reverse(), ...st.shipments] };

  const toDispatch = todays.slice(0, 28).map((s) => s.id);
  const dispatchTime = new Date(now - 40 * MIN).toISOString();
  const plan = planBatch(st, toDispatch, dispatchTime);
  for (const it of plan.items) st = assignShipment(st, it.shipment.id, it.candidate.vehicle.id, dispatchTime, '批次自動', `總分 ${it.candidate.score}`, it.candidate.score);

  // 出車：約 70% 已派單貨物出車並有不同進度；部分已送達
  const assigned = st.shipments.filter((s) => s.status === '已派單');
  const departTime = new Date(now - 25 * MIN).toISOString();
  assigned.forEach((s, i) => {
    if (i % 10 < 7) {
      st = startDelivery(st, s.id, departTime);
      const target = i % 10 < 2 ? 100 : between(r, 15, 85);
      if (target >= 100) st = advanceProgress(st, s.id, 100, new Date(now - between(r, 2, 15) * MIN).toISOString());
      else st = advanceProgress(st, s.id, target - 5, new Date(now).toISOString());
    }
  });

  // 今日異常（2 筆，未結案）
  const inTransit = st.shipments.filter((s) => s.status === '配送中');
  if (inTransit[0]) [st] = reportException(st, { type: '收件人不在', severity: '低', description: '收件人電話未接，已留言等待回覆', shipmentIds: [inTransit[0].id] }, new Date(now - 10 * MIN).toISOString());
  if (inTransit[1]) {
    [st] = reportException(st, { type: '交通阻塞', severity: '中', description: '市區道路施工，車流回堵', shipmentIds: [inTransit[1].id] }, new Date(now - 5 * MIN).toISOString());
    st = { ...st, exceptions: st.exceptions.map((e, idx) => (idx === 0 ? { ...e, status: '處理中', progressNote: '已通知司機改道' } : e)) };
  }
  // 讓兩筆歷史紀錄排序：最新在前
  st = { ...st, exceptions: [...st.exceptions].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)), notifications: [] };
  st = checkDelays(st, nowIso);
  st = notify(st, { time: nowIso, level: 'info', title: '系統已建立展示資料', message: `已產生 ${st.shipments.length} 筆貨物、${st.vehicles.length} 輛車、${st.drivers.length} 名司機、${st.exceptions.length} 筆異常事件`, link: '#/dashboard' });
  st = notify(st, { time: nowIso, level: 'warning', title: '待派單提醒', message: `目前有 ${st.shipments.filter((s) => s.status === '待派單').length} 件貨物等待派單`, link: '#/dispatch' });
  return syncStatuses(st);
}

/** 電商促銷：一次產生大量訂單草稿；orderBase 用於避免多批次訂單編號重複（QA-09） */
export function promoDrafts(count: number, seed: number, orderBase = 0): OrderDraft[] {
  const r = mulberry32(seed);
  return Array.from({ length: count }, (_, i) => draftOrder(r, orderBase + i, undefined, true));
}

/** 比較功能使用的固定樣本（相同種子 → 相同資料） */
export function comparisonSample(nowIso: string, count = 60): Shipment[] {
  const r = mulberry32(777);
  const now = new Date(nowIso).getTime();
  return Array.from({ length: count }, (_, i) => {
    const d = draftOrder(r, 500000 + i);
    return draftToShipment(d, `CMP-${String(i + 1).padStart(3, '0')}`, now - (count - i) * MIN);
  });
}

export { REGIONS };
