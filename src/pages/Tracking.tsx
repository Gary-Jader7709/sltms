import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Search, Play, FastForward, CheckCircle2, AlertTriangle, Truck, User, MapPin, Navigation, Timer, PauseCircle, PlayCircle } from 'lucide-react';
import { useStore, navigate } from '../services/store';
import type { Shipment } from '../types';
import { REGION_MAP, regionName } from '../data/regions';
import { advanceProgress, currentEta, getDriver, getVehicle, isActive, markDelivered, startDelivery, vehicleBase } from '../logic/ops';
import { interpolate } from '../logic/geo';
import { Badge, Button, Card, Empty, Input, Notice, PageHeader, ProgressBar, cx } from '../components/ui';
import { Timeline } from '../components/shared';
import { TaiwanMap } from '../components/TaiwanMap';
import { ReportExceptionModal } from '../components/ExceptionForm';
import { fmtDateTime, fmtKm, fmtMin, fmtTime, maskName } from '../utils/format';

export function trackingInfo(state: ReturnType<typeof useStore>['state'], s: Shipment, nowIso: string) {
  const v = getVehicle(state, s.vehicleId);
  const origin = v ? vehicleBase(v) : REGION_MAP[s.region].depot;
  const pos = interpolate(origin, s.dest, s.progress);
  const eta = currentEta(state, s, nowIso);
  const remainingKm = s.status === '已送達' ? 0 : s.distanceKm * (1 - s.progress / 100);
  const late = s.status !== '已送達' && !!eta && eta > s.dueAt;
  const minsLeft = eta ? (new Date(eta).getTime() - new Date(nowIso).getTime()) / 60000 : NaN;
  return { v, origin, pos, eta, remainingKm, late, minsLeft };
}

export default function Tracking({ params }: { params: URLSearchParams }) {
  const { state, now, autoSim, setAutoSim, toast } = useStore();
  const [q, setQ] = useState(params.get('id') ?? '');
  const [sel, setSel] = useState<string | null>(params.get('id'));
  const [report, setReport] = useState(false);
  useEffect(() => { const id = params.get('id'); if (id) { setSel(id); setQ(id); } }, [params]);

  const active = useMemo(() => state.shipments.filter((s) => isActive(s)).sort((a, b) => a.dueAt.localeCompare(b.dueAt)), [state.shipments]);
  const s = state.shipments.find((x) => x.id === sel);
  const nowIso = now();

  const search = () => {
    const k = q.trim().toUpperCase();
    const hit = state.shipments.find((x) => x.id.toUpperCase() === k || x.orderNo.toUpperCase() === k) ?? state.shipments.find((x) => x.id.toUpperCase().includes(k));
    if (hit) { setSel(hit.id); navigate('tracking', { id: hit.id }); } else toast('warning', `查無貨物「${q.trim()}」，請確認編號`);
  };

  return (
    <div className="space-y-4">
      <PageHeader title="配送追蹤" desc="以貨物編號查詢配送進度；地圖為模擬配送路線，非真實 GPS 即時定位"
        actions={<Button variant={autoSim ? 'warning' : 'secondary'} icon={autoSim ? <PauseCircle className="h-4 w-4" /> : <PlayCircle className="h-4 w-4" />} onClick={() => setAutoSim(!autoSim)}>{autoSim ? '停止自動模擬' : '自動模擬配送進度'}</Button>} />
      <div className="grid gap-4 xl:grid-cols-4">
        <Card title="查詢與進行中貨物" bodyClass="p-0" className="xl:col-span-1">
          <form className="flex gap-2 border-b border-slate-100 p-3 dark:border-slate-800" onSubmit={(e) => { e.preventDefault(); search(); }}>
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="輸入貨物編號或訂單編號" aria-label="貨物編號" />
            <Button type="submit" variant="primary" aria-label="查詢"><Search className="h-4 w-4" /></Button>
          </form>
          {active.length === 0 ? <Empty title="沒有進行中的貨物" /> : (
            <ul className="max-h-[680px] divide-y divide-slate-50 overflow-y-auto dark:divide-slate-800">
              {active.map((x) => (
                <li key={x.id}>
                  <button onClick={() => { setSel(x.id); setQ(x.id); }} className={cx('w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800', sel === x.id && 'bg-brand-50 dark:bg-brand-950/50')}>
                    <div className="flex items-center gap-1.5"><span className="font-mono text-xs">{x.id}</span><span className="ml-auto"><Badge>{x.status}</Badge></span></div>
                    <ProgressBar value={x.progress} tone="green" className="mt-1.5 h-1.5" />
                    <p className="mt-1 text-[11px] text-slate-500">{regionName(x.region)}｜{getVehicle(state, x.vehicleId)?.plate}｜期限 {fmtTime(x.dueAt)}</p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <div className="space-y-4 xl:col-span-3">
          {!s ? <Card><Empty title={sel ? `查無貨物 ${sel}` : '請輸入貨物編號或從左側選擇'} icon={<Navigation className="mb-2 h-8 w-8 text-slate-300" />} /></Card> : (
            <TrackingDetail s={s} nowIso={nowIso} onReport={() => setReport(true)} />
          )}
        </div>
      </div>
      {s && <ReportExceptionModal key={s.id} open={report} onClose={() => setReport(false)} shipmentId={s.id} lockTarget />}
    </div>
  );


}

function TrackingDetail({ s, nowIso, onReport }: { s: Shipment; nowIso: string; onReport: () => void }) {
    const { state, run, now } = useStore();
    const info = trackingInfo(state, s, nowIso);
    const d = getDriver(state, s.driverId);
    const moving = s.status === '配送中' || (s.status === '配送延遲' && !!s.departedAt);
    const canStart = s.status === '已派單' || (s.status === '配送延遲' && !s.departedAt);
    return (
      <>
        <Card title={<span className="flex items-center gap-2"><span className="font-mono">{s.id}</span><Badge>{s.status}</Badge><Badge>{s.priority}</Badge></span>}
          subtitle={`訂單 ${s.orderNo}｜收件人 ${maskName(s.recipient)}｜${s.weightKg} 公斤 ${s.cargoType}`}
          actions={<>
            <Button size="sm" icon={<Play className="h-3.5 w-3.5" />} disabled={!canStart} onClick={() => run('開始配送', s.id, (st) => startDelivery(st, s.id, now()), `${s.id} 已出車`)}>開始配送</Button>
            <Button size="sm" icon={<FastForward className="h-3.5 w-3.5" />} disabled={!moving} onClick={() => run('模擬推進配送進度', s.id, (st) => advanceProgress(st, s.id, 25, now()))}>模擬推進 +25%</Button>
            <Button size="sm" variant="success" icon={<CheckCircle2 className="h-3.5 w-3.5" />} disabled={!moving} onClick={() => run('完成送達', s.id, (st) => markDelivered(st, s.id, now()), `${s.id} 已送達，車輛載重已釋放`)}>完成送達</Button>
            <Button size="sm" variant="danger" icon={<AlertTriangle className="h-3.5 w-3.5" />} disabled={!isActive(s)} onClick={onReport}>回報異常</Button>
          </>}>
          {info.late && <div className="mb-3"><Notice tone="amber" icon={<AlertTriangle className="h-4 w-4" />}>配送延遲警告：預估送達 {fmtDateTime(info.eta)} 晚於期限 {fmtDateTime(s.dueAt)}</Notice></div>}
          {s.status === '異常處理中' && <div className="mb-3"><Notice tone="orange" icon={<AlertTriangle className="h-4 w-4" />}>此貨物正在異常處理中，請至「異常與重新調度」處理。</Notice></div>}
          <div className="mb-3">
            <div className="mb-1 flex justify-between text-xs text-slate-500"><span>配送進度</span><span className="font-semibold tabular-nums text-slate-700 dark:text-slate-200">{Math.round(s.progress)}%</span></div>
            <ProgressBar value={s.progress} tone="green" className="h-3" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Info icon={<Timer className="h-4 w-4" />} label="預計送達時間 ETA" value={s.status === '已送達' ? fmtDateTime(s.deliveredAt) : info.eta ? fmtDateTime(info.eta) : '尚未派單'} sub={s.status !== '已送達' && Number.isFinite(info.minsLeft) ? `約 ${fmtMin(Math.max(0, info.minsLeft))}後` : undefined} />
            <Info icon={<Navigation className="h-4 w-4" />} label="預估剩餘距離" value={fmtKm(info.remainingKm)} sub={`全程約 ${fmtKm(s.distanceKm)}`} />
            <Info icon={<Truck className="h-4 w-4" />} label="負責車輛" value={info.v ? `${info.v.plate}` : '—'} sub={info.v?.type} />
            <Info icon={<User className="h-4 w-4" />} label="負責司機" value={d?.name ?? '—'} sub={d ? `狀態：${d.status}` : undefined} />
            <Info icon={<MapPin className="h-4 w-4" />} label="配送起點" value={info.v ? REGION_MAP[info.v.regions[0]].depotName : REGION_MAP[s.region].depotName} />
            <Info icon={<MapPin className="h-4 w-4" />} label="目的地" value={`${regionName(s.region)}（地址已遮罩）`} />
            <Info icon={<Timer className="h-4 w-4" />} label="配送期限" value={fmtDateTime(s.dueAt)} />
            <Info icon={<Timer className="h-4 w-4" />} label="出車時間" value={fmtDateTime(s.departedAt)} />
          </div>
        </Card>
        <div className="grid gap-4 lg:grid-cols-5">
          <Card title="模擬配送路線" subtitle="直線示意路徑與依進度內插的模擬位置；非真實道路或 GPS 資料" className="lg:col-span-3">
            <TaiwanMap mapKey={s.id} height={380} center={{ lat: (info.origin.lat + s.dest.lat) / 2, lng: (info.origin.lng + s.dest.lng) / 2 }} zoom={s.distanceKm < 12 ? 12 : s.distanceKm < 30 ? 11 : s.distanceKm < 70 ? 10 : 9}
              routes={[{ from: info.origin, to: s.dest, color: '#94a3b8', dashed: true }, { from: info.origin, to: info.pos, color: '#257de0' }]}
              markers={[
                { pos: info.origin, color: '#1b348b', label: '起點：物流中心' },
                { pos: s.dest, color: '#ec4647', label: '目的地（模擬座標）' },
                ...(s.status !== '已送達' && s.status !== '待派單' ? [{ pos: info.pos, color: '#00b894', label: `模擬目前位置 ${Math.round(s.progress)}%`, radius: 9 }] : []),
              ]} />
            <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-slate-500">
              <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-[#1b348b]" />起點</span>
              <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-[#00b894]" />模擬位置</span>
              <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-[#ec4647]" />目的地</span>
            </div>
          </Card>
          <Card title="配送時間軸" className="lg:col-span-2"><div className="max-h-[420px] overflow-y-auto"><Timeline shipment={s} /></div></Card>
        </div>
        <p className="text-[11px] text-slate-400">ETA 計算：剩餘距離 ÷ 車種平均車速 + 前方停靠點數 × 8 分鐘 + 本站卸貨 8 分鐘（未出車另加 20 分鐘整備）。</p>
      </>
    );
  }

function Info({ icon, label, value, sub }: { icon: ReactNode; label: string; value: ReactNode; sub?: string }) {
  return (
    <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
      <p className="flex items-center gap-1 text-xs text-slate-500">{icon}{label}</p>
      <p className="mt-1 text-sm font-semibold text-slate-800 dark:text-slate-100">{value}</p>
      {sub && <p className="text-[11px] text-slate-400">{sub}</p>}
    </div>
  );
}
