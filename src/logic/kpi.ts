// ===== KPI 與分析指標：全部由目前資料即時計算 =====
import type { AppState, RegionId, Shipment } from '../types';
import { REGIONS, VEHICLE_SPECS } from '../data/regions';
import { dayKey } from '../utils/format';
import { isActive, round1, vehicleLoad, vehicleShipments } from './ops';

const pct = (a: number, b: number) => (b > 0 ? round1((a / b) * 100) : 0);
const minutesBetween = (a?: string, b?: string) => (a && b ? (new Date(b).getTime() - new Date(a).getTime()) / 60000 : NaN);

export function dashboardKpis(st: AppState, now: string) {
  const today = dayKey(now);
  const created = (s: Shipment) => dayKey(s.createdAt) === today;
  const deliveredToday = (s: Shipment) => s.status === '已送達' && !!s.deliveredAt && dayKey(s.deliveredAt) === today;
  // 今日貨物 = 今日建立 ∪ 今日仍在處理（待派單/進行中）∪ 今日送達
  const todayShipments = st.shipments.filter((s) => created(s) || s.status === '待派單' || isActive(s) || deliveredToday(s));
  const pending = st.shipments.filter((s) => s.status === '待派單' || s.status === '已派單').length;
  const inTransit = st.shipments.filter((s) => s.status === '配送中').length;
  const done = st.shipments.filter(deliveredToday).length;
  const abnormal = st.shipments.filter((s) => s.status === '異常處理中' || s.status === '配送延遲' || (s.status === '配送失敗' && created(s))).length;
  // 準時率與平均配送時間：近 30 日已送達貨物
  const since = new Date(now).getTime() - 30 * 86400000;
  const recent = st.shipments.filter((s) => s.status === '已送達' && s.deliveredAt && new Date(s.deliveredAt).getTime() >= since);
  const onTime = recent.filter((s) => s.deliveredAt! <= s.dueAt).length;
  const durations = recent.map((s) => minutesBetween(s.departedAt, s.deliveredAt)).filter((x) => Number.isFinite(x));
  const operable = st.vehicles.filter((v) => v.status !== '停用');
  const inUse = operable.filter((v) => vehicleShipments(st, v.id).length > 0);
  const loaded = st.vehicles.filter((v) => vehicleLoad(st, v.id) > 0);
  const loadRate = loaded.length ? loaded.reduce((a, v) => a + vehicleLoad(st, v.id) / v.maxLoadKg, 0) / loaded.length * 100 : 0;
  return {
    total: todayShipments.length, pending, inTransit, done, abnormal,
    onTimeRate: pct(onTime, recent.length), onTimeBase: recent.length,
    avgDeliveryMin: durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : 0,
    vehicleUtil: pct(inUse.length, operable.length), vehiclesInUse: inUse.length, vehiclesOperable: operable.length,
    loadRate: round1(loadRate),
  };
}

export function lastNDays(now: string, n: number): string[] {
  const out: string[] = [];
  const t = new Date(now).getTime();
  for (let i = n - 1; i >= 0; i--) out.push(dayKey(t - i * 86400000));
  return out;
}

export function dailyVolume(st: AppState, days: string[], region?: RegionId | 'ALL') {
  const set = new Set(days);
  const map = new Map(days.map((d) => [d, { date: d.slice(5).replace('-', '/'), key: d, 建立: 0, 送達: 0, 失敗: 0 }]));
  for (const s of st.shipments) {
    if (region && region !== 'ALL' && s.region !== region) continue;
    const c = dayKey(s.createdAt);
    if (set.has(c)) map.get(c)!.建立++;
    if (s.status === '已送達' && s.deliveredAt) { const k = dayKey(s.deliveredAt); if (set.has(k)) map.get(k)!.送達++; }
    if (s.status === '配送失敗') { const k = dayKey(s.timeline[s.timeline.length - 1].time); if (set.has(k)) map.get(k)!.失敗++; }
  }
  return [...map.values()];
}

export function statusDistribution(st: AppState) {
  const m = new Map<string, number>();
  for (const s of st.shipments) {
    if (s.status === '已送達' || s.status === '配送失敗') continue; // 僅統計進行中（歷史資料會淹沒比例）
    m.set(s.status, (m.get(s.status) ?? 0) + 1);
  }
  return [...m.entries()].map(([name, value]) => ({ name, value }));
}

export function regionVolume(st: AppState, filter: (s: Shipment) => boolean) {
  return REGIONS.map((r) => {
    const list = st.shipments.filter((s) => s.region === r.id && filter(s));
    return { region: r.name, 件數: list.length, 重量: round1(list.reduce((a, s) => a + s.weightKg, 0)) };
  });
}

export function vehicleUtilization(st: AppState) {
  return st.vehicles.map((v) => {
    const load = vehicleLoad(st, v.id);
    return { name: v.plate, 裝載率: pct(load, v.maxLoadKg), 任務數: vehicleShipments(st, v.id).length, status: v.status };
  });
}

/** 期間分析（日期範圍 + 區域） */
export function periodAnalytics(st: AppState, from: string, to: string, region: RegionId | 'ALL') {
  const inRange = (iso?: string) => !!iso && dayKey(iso) >= from && dayKey(iso) <= to;
  const ships = st.shipments.filter((s) => inRange(s.createdAt) && (region === 'ALL' || s.region === region));
  const delivered = ships.filter((s) => s.status === '已送達');
  const failed = ships.filter((s) => s.status === '配送失敗');
  const finished = delivered.length + failed.length;
  const onTime = delivered.filter((s) => s.deliveredAt! <= s.dueAt).length;
  const durs = delivered.map((s) => minutesBetween(s.departedAt, s.deliveredAt)).filter(Number.isFinite);
  const ids = new Set(ships.map((s) => s.id));
  const exc = st.exceptions.filter((e) => inRange(e.occurredAt) && (region === 'ALL' || e.shipmentIds.some((x) => ids.has(x))));
  const resolved = exc.filter((e) => e.closedAt);
  const handle = resolved.map((e) => minutesBetween(e.occurredAt, e.closedAt));

  const vehStats = st.vehicles.map((v) => {
    const list = ships.filter((s) => s.vehicleId === v.id && (s.status === '已送達' || s.status === '配送失敗'));
    const km = list.reduce((a, s) => a + s.distanceKm * 2, 0); // 往返估算
    const spec = VEHICLE_SPECS[v.type];
    const tripDays = new Set(list.map((s) => dayKey(s.departedAt ?? s.createdAt))).size;
    const weight = list.reduce((a, s) => a + s.weightKg, 0);
    return {
      id: v.id, plate: v.plate, type: v.type, deliveries: list.length, km: round1(km), weight: round1(weight),
      avgLoadRate: tripDays ? round1((weight / tripDays / v.maxLoadKg) * 100) : 0,
      cost: Math.round(tripDays * spec.fixedCost + km * spec.costPerKm),
    };
  });
  const totalCost = vehStats.reduce((a, v) => a + v.cost, 0);
  const totalKm = vehStats.reduce((a, v) => a + v.km, 0);
  const driverStats = st.drivers.map((d) => {
    const list = ships.filter((s) => s.driverId === d.id);
    const dl = list.filter((s) => s.status === '已送達');
    const ot = dl.filter((s) => s.deliveredAt! <= s.dueAt).length;
    const dd = dl.map((s) => minutesBetween(s.departedAt, s.deliveredAt)).filter(Number.isFinite);
    return { id: d.id, name: d.name, assigned: list.length, delivered: dl.length, failed: list.filter((s) => s.status === '配送失敗').length, onTimeRate: pct(ot, dl.length), avgMin: dd.length ? round1(dd.reduce((a, b) => a + b, 0) / dd.length) : 0, exceptions: exc.filter((e) => e.driverId === d.id).length };
  });
  const activeVehicleDays = vehStats.reduce((a, v) => a + (v.deliveries > 0 ? 1 : 0), 0);
  return {
    total: ships.length, delivered: delivered.length, failed: failed.length,
    completionRate: pct(delivered.length, finished), onTimeRate: pct(onTime, delivered.length),
    avgDeliveryMin: durs.length ? durs.reduce((a, b) => a + b, 0) / durs.length : 0,
    vehicleUtil: pct(activeVehicleDays, st.vehicles.filter((v) => v.status !== '停用').length),
    avgLoadRate: (() => { const u = vehStats.filter((v) => v.deliveries); return u.length ? round1(u.reduce((a, v) => a + v.avgLoadRate, 0) / u.length) : 0; })(),
    exceptionCount: exc.length, exceptionRate: pct(exc.length, ships.length),
    avgHandleMin: handle.length ? handle.reduce((a, b) => a + b, 0) / handle.length : 0,
    totalCost, totalKm: round1(totalKm), costPerShipment: finished ? Math.round(totalCost / finished) : 0,
    vehStats, driverStats, ships, exc,
  };
}

/** 依日 / 週 / 月彙總件數 */
export function groupVolume(ships: Shipment[], mode: 'day' | 'week' | 'month') {
  const m = new Map<string, { label: string; 件數: number; 送達: number }>();
  for (const s of ships) {
    const k = dayKey(s.createdAt);
    let key = k;
    if (mode === 'month') key = k.slice(0, 7);
    if (mode === 'week') {
      // 以週一為一週起始；以日期字串的 UTC 正午計算星期，避免時區偏移
      const d = new Date(`${k}T12:00:00Z`);
      const dow = (d.getUTCDay() + 6) % 7;
      key = new Date(d.getTime() - dow * 86400000).toISOString().slice(0, 10);
    }
    const label = mode === 'month' ? `${key.slice(0, 4)}/${key.slice(5)}` : mode === 'week' ? `${key.slice(5).replace('-', '/')} 週` : key.slice(5).replace('-', '/');
    const cur = m.get(key) ?? { label, 件數: 0, 送達: 0 };
    cur.件數++;
    if (s.status === '已送達') cur.送達++;
    m.set(key, cur);
  }
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([, v]) => v);
}
