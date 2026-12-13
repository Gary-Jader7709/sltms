import { useState } from 'react';
import { Play, FastForward, CheckCircle2, AlertTriangle, Truck, MapPin, Phone } from 'lucide-react';
import { useStore } from '../services/store';
import { advanceProgress, currentEta, driverTasks, getVehicle, markDelivered, startDelivery, vehicleLoad } from '../logic/ops';
import { Badge, Button, Card, Empty, Notice, PageHeader, ProgressBar } from '../components/ui';
import { ReportExceptionModal } from '../components/ExceptionForm';
import { regionName } from '../data/regions';
import { dayKey, fmtPct, fmtTime, maskPhone } from '../utils/format';

/** 配送司機工作台：只顯示個人任務，可更新進度與回報異常 */
export default function DriverPage() {
  const { state, run, now, driverIdentity } = useStore();
  const d = state.drivers.find((x) => x.id === driverIdentity);
  const [report, setReport] = useState<{ sid?: string; vid?: string; breakdown?: boolean } | null>(null);
  if (!d) return <Empty title="請於左側選擇司機身分" />;
  const v = getVehicle(state, d.vehicleId);
  const tasks = driverTasks(state, d.id).sort((a, b) => b.progress - a.progress || a.dueAt.localeCompare(b.dueAt));
  const today = dayKey(now());
  const doneToday = state.shipments.filter((s) => s.driverId === d.id && s.status === '已送達' && s.deliveredAt && dayKey(s.deliveredAt) === today).length;
  const nowIso = now();
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader title={`${d.name} 的工作台`} desc={`司機編號 ${d.id}｜狀態 ${d.status}`} />
      <div className="grid grid-cols-3 gap-2 text-center">
        <Card bodyClass="p-3"><p className="text-xs text-slate-500">待完成任務</p><p className="text-2xl font-semibold">{tasks.length}</p></Card>
        <Card bodyClass="p-3"><p className="text-xs text-slate-500">今日已送達</p><p className="text-2xl font-semibold">{doneToday}</p></Card>
        <Card bodyClass="p-3"><p className="text-xs text-slate-500">準時率</p><p className="text-2xl font-semibold">{d.completedCount ? fmtPct((d.onTimeCount / d.completedCount) * 100, 0) : '—'}</p></Card>
      </div>
      <Card title={<span className="flex items-center gap-1"><Truck className="h-4 w-4" />駕駛車輛</span>}
        actions={v && v.status !== '維修中' && <Button size="sm" variant="danger" icon={<AlertTriangle className="h-3.5 w-3.5" />} onClick={() => setReport({ vid: v.id, breakdown: true })}>回報車輛故障</Button>}>
        {v ? (
          <div className="text-sm"><span className="font-medium">{v.plate}</span>（{v.type}）<Badge>{v.status}</Badge>
            <ProgressBar value={(vehicleLoad(state, v.id) / v.maxLoadKg) * 100} className="mt-2" /><p className="mt-1 text-xs text-slate-500">載重 {vehicleLoad(state, v.id)} / {v.maxLoadKg} 公斤</p></div>
        ) : <Notice tone="slate">目前未綁定車輛（備援司機）。</Notice>}
      </Card>
      <Card title="我的配送任務" bodyClass="p-0">
        {tasks.length === 0 ? <Empty title="目前沒有任務" /> : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {tasks.map((s) => {
              const moving = s.status === '配送中' || (s.status === '配送延遲' && !!s.departedAt);
              const canStart = s.status === '已派單' || (s.status === '配送延遲' && !s.departedAt);
              const eta = currentEta(state, s, nowIso);
              return (
                <li key={s.id} className="p-4">
                  <div className="flex flex-wrap items-center gap-2"><span className="font-mono text-sm">{s.id}</span><Badge>{s.status}</Badge><Badge>{s.priority}</Badge><span className="ml-auto text-xs text-slate-500">期限 {fmtTime(s.dueAt)}｜ETA {fmtTime(eta)}</span></div>
                  <p className="mt-1 flex items-center gap-1 text-sm text-slate-600 dark:text-slate-300"><MapPin className="h-3.5 w-3.5" />{s.address}</p>
                  <p className="flex items-center gap-1 text-xs text-slate-500"><Phone className="h-3 w-3" />{s.recipient}｜{maskPhone(s.phone)}｜{regionName(s.region)}｜{s.weightKg} 公斤 {s.cargoType}{s.note && `｜${s.note}`}</p>
                  <ProgressBar value={s.progress} tone="green" className="mt-2" />
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" disabled={!canStart} icon={<Play className="h-3.5 w-3.5" />} onClick={() => run('司機：開始配送', s.id, (st) => startDelivery(st, s.id, now()), '已出車')}>開始配送</Button>
                    <Button size="sm" disabled={!moving} icon={<FastForward className="h-3.5 w-3.5" />} onClick={() => run('司機：更新配送進度', s.id, (st) => advanceProgress(st, s.id, 25, now()))}>更新進度 +25%</Button>
                    <Button size="sm" variant="success" disabled={!moving} icon={<CheckCircle2 className="h-3.5 w-3.5" />} onClick={() => run('司機：完成送達', s.id, (st) => markDelivered(st, s.id, now()), `${s.id} 已送達`)}>完成送達</Button>
                    <Button size="sm" variant="ghost" icon={<AlertTriangle className="h-3.5 w-3.5" />} disabled={s.status === '異常處理中'} onClick={() => setReport({ sid: s.id })}>回報異常</Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <p className="text-[11px] text-slate-400">司機可檢視自身任務之收件地址以利配送；電話仍遮罩，實務上應透過系統代撥。</p>
      {report && <ReportExceptionModal open onClose={() => setReport(null)} shipmentId={report.sid} vehicleId={report.vid} defaultType={report.breakdown ? '車輛故障' : undefined} lockTarget />}
    </div>
  );
}
