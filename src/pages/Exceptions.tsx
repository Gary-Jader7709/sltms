import { useEffect, useMemo, useState } from 'react';
import { Plus, Wrench, ArrowRight, CheckCircle2, AlertTriangle, RefreshCw, History } from 'lucide-react';
import { useStore } from '../services/store';
import type { ExceptionStatus, ExceptionType } from '../types';
import { EXCEPTION_TYPES } from '../types';
import { planReassignment } from '../logic/dispatch';
import { confirmReassignment, getDriver, getShipment, getVehicle, resolveException, setExceptionProgress, type ResolveAction } from '../logic/ops';
import { Badge, Button, Card, Empty, Field, Input, Notice, PageHeader, Select, Textarea, Th, cx, tableCls, tdCls } from '../components/ui';
import { ReportExceptionModal } from '../components/ExceptionForm';
import { fmtDateTime, fmtMin, fmtTime } from '../utils/format';
import { regionName } from '../data/regions';

export default function Exceptions({ params }: { params: URLSearchParams }) {
  const { state } = useStore();
  const [status, setStatus] = useState<ExceptionStatus | ''>('');
  const [type, setType] = useState<ExceptionType | ''>('');
  const [sel, setSel] = useState<string | null>(params.get('id') ?? state.exceptions.find((e) => e.status !== '已解決')?.id ?? null);
  const [modal, setModal] = useState<null | 'report' | 'breakdown'>(null);
  useEffect(() => { if (params.get('id')) setSel(params.get('id')); }, [params]);

  const list = useMemo(() => state.exceptions.filter((e) => (!status || e.status === status) && (!type || e.type === type)), [state.exceptions, status, type]);
  const counts = { 待處理: 0, 處理中: 0, 已解決: 0 } as Record<ExceptionStatus, number>;
  state.exceptions.forEach((e) => counts[e.status]++);

  return (
    <div className="space-y-4">
      <PageHeader title="異常回報與重新調度" desc="車輛故障會自動標記維修、暫停任務並推薦備援車輛；改派須經管理人員確認"
        actions={<>
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => setModal('report')}>回報異常</Button>
          <Button variant="danger" icon={<Wrench className="h-4 w-4" />} onClick={() => setModal('breakdown')}>模擬車輛故障</Button>
        </>} />
      <div className="flex flex-wrap gap-2">
        {(['待處理', '處理中', '已解決'] as ExceptionStatus[]).map((s) => (
          <button key={s} onClick={() => setStatus(status === s ? '' : s)} className={cx('rounded-lg border px-3 py-1.5 text-sm', status === s ? 'border-brand-400 bg-brand-50 dark:bg-brand-950' : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900')}>
            {s} <span className="ml-1 font-semibold tabular-nums">{counts[s]}</span>
          </button>
        ))}
        <Select className="w-40" value={type} onChange={(e) => setType(e.target.value as ExceptionType)} aria-label="異常類型篩選"><option value="">全部類型</option>{EXCEPTION_TYPES.map((t) => <option key={t}>{t}</option>)}</Select>
      </div>
      <div className="grid gap-4 xl:grid-cols-5">
        <Card title={`異常事件（${list.length}）`} bodyClass="p-0" className="xl:col-span-2">
          {list.length === 0 ? <Empty title="沒有符合條件的異常事件" /> : (
            <ul className="max-h-[720px] divide-y divide-slate-50 overflow-y-auto dark:divide-slate-800">
              {list.map((e) => (
                <li key={e.id}>
                  <button onClick={() => setSel(e.id)} className={cx('w-full px-3 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800', sel === e.id && 'bg-brand-50 dark:bg-brand-950/50')}>
                    <div className="flex flex-wrap items-center gap-1.5"><span className="font-mono text-xs">{e.id}</span><Badge>{e.status}</Badge><span className="ml-auto text-[11px] text-slate-400">{fmtDateTime(e.occurredAt)}</span></div>
                    <div className="mt-1 flex items-center gap-1.5"><span className="text-sm font-medium">{e.type}</span><Badge>{e.severity}</Badge><span className="text-xs text-slate-500">{e.shipmentIds.length} 件貨物</span></div>
                    <p className="mt-0.5 truncate text-xs text-slate-500">{e.description}</p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <div className="xl:col-span-3">{sel ? <ExceptionDetail key={sel} id={sel} /> : <Card><Empty title="請選擇異常事件" /></Card>}</div>
      </div>
      <ReportExceptionModal key={modal ?? 'none'} open={!!modal} onClose={() => setModal(null)} defaultType={modal === 'breakdown' ? '車輛故障' : undefined} onCreated={(id) => setSel(id)} />
    </div>
  );
}

function ExceptionDetail({ id }: { id: string }) {
  const { state, run, now } = useStore();
  const ev = state.exceptions.find((e) => e.id === id);
  const [note, setNote] = useState('');
  const [action, setAction] = useState<ResolveAction>(ev?.type === '車輛故障' ? '退回待派單' : '恢復配送');
  const [result, setResult] = useState('');
  const nowIso = useMemo(() => now(), [state, now]); // eslint-disable-line
  const plan = useMemo(() => (ev && ev.type === '車輛故障' && ev.status !== '已解決' ? planReassignment(state, ev.id, nowIso) : []), [state, ev, nowIso]);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  if (!ev) return <Card><Empty title={`找不到異常事件 ${id}`} /></Card>;
  const v = getVehicle(state, ev.vehicleId);
  const d = getDriver(state, ev.driverId);
  const ok = plan.filter((p) => p.candidate && !excluded.has(p.shipment.id));
  const none = plan.filter((p) => !p.candidate);
  const handleMin = ev.closedAt ? (new Date(ev.closedAt).getTime() - new Date(ev.occurredAt).getTime()) / 60000 : NaN;

  return (
    <div className="space-y-4">
      <Card title={<span className="flex items-center gap-2"><span className="font-mono">{ev.id}</span><Badge>{ev.status}</Badge><Badge>{ev.severity}</Badge></span>} subtitle={`${ev.type}｜發生於 ${fmtDateTime(ev.occurredAt)}`}>
        <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
          <Row k="異常說明" v={ev.description} /><Row k="處理進度" v={ev.progressNote} />
          <Row k="關聯車輛" v={v ? `${v.plate}（${v.type}，目前${v.status}）` : '—'} /><Row k="關聯司機" v={d?.name ?? '—'} />
          <Row k="處理結果" v={ev.result ?? '—'} /><Row k="結案時間" v={ev.closedAt ? `${fmtDateTime(ev.closedAt)}（處理 ${fmtMin(handleMin)}）` : '—'} />
        </dl>
        <h4 className="mb-1 mt-4 text-xs font-semibold text-slate-500">關聯貨物</h4>
        <div className="flex flex-wrap gap-2">
          {ev.shipmentIds.length === 0 ? <span className="text-xs text-slate-400">無</span> : ev.shipmentIds.map((sid) => {
            const s = getShipment(state, sid);
            return <a key={sid} href={`#/tracking?id=${sid}`} className="rounded-md border border-slate-200 px-2 py-1 text-xs hover:border-brand-400 dark:border-slate-700"><span className="font-mono">{sid}</span> {s && <Badge>{s.status}</Badge>}</a>;
          })}
        </div>
      </Card>

      {ev.type === '車輛故障' && ev.status !== '已解決' && (
        <Card title="重新調度方案" subtitle="系統已排除故障車輛，依調度演算法推薦備援車輛；勾選後按確認才會正式轉移貨物"
          actions={<Button variant="primary" icon={<CheckCircle2 className="h-4 w-4" />} disabled={!ok.length}
            onClick={() => run('確認異常改派', ev.id, (s) => confirmReassignment(s, ev.id, ok.map((p) => ({ shipmentId: p.shipment.id, toVehicleId: p.candidate!.vehicle.id, etaAfter: p.candidate!.etaIso })), now()), `已確認改派 ${ok.length} 件貨物`)}>確認貨物轉移（{ok.length}）</Button>}>
          {plan.length === 0 ? <Notice tone="green">此故障車輛已無待改派貨物。可於車隊模組完成維修後恢復可用。</Notice> : (
            <>
              {none.length > 0 && <div className="mb-3"><Notice tone="amber" icon={<AlertTriangle className="h-4 w-4" />}>{none.length} 件貨物找不到符合條件的備援車輛，系統不會強制分配，異常將保留「{ev.status}」。可於車隊模組恢復車輛或調整司機狀態後重新整理方案。</Notice></div>}
              <div className="overflow-x-auto">
                <table className={tableCls}>
                  <thead><tr><Th>納入</Th><Th>貨物</Th><Th>區域／重量</Th><Th>原車輛</Th><Th></Th><Th>備援車輛／司機</Th><Th>分數</Th><Th>改派前 ETA</Th><Th>改派後 ETA</Th></tr></thead>
                  <tbody className="divide-y divide-slate-50 dark:divide-slate-800">
                    {plan.map((p) => (
                      <tr key={p.shipment.id} className={!p.candidate ? 'bg-amber-50/50 dark:bg-amber-950/20' : ''}>
                        <td className={tdCls}><input type="checkbox" disabled={!p.candidate} checked={!!p.candidate && !excluded.has(p.shipment.id)} aria-label={`納入 ${p.shipment.id}`} onChange={() => setExcluded((x) => { const n = new Set(x); n.has(p.shipment.id) ? n.delete(p.shipment.id) : n.add(p.shipment.id); return n; })} /></td>
                        <td className={tdCls}><span className="font-mono text-xs">{p.shipment.id}</span><div><Badge>{p.shipment.priority}</Badge></div></td>
                        <td className={`${tdCls} text-xs`}>{regionName(p.shipment.region)}／{p.shipment.weightKg} 公斤</td>
                        <td className={tdCls}>{v?.plate}</td>
                        <td className={tdCls}><ArrowRight className="h-4 w-4 text-slate-400" /></td>
                        <td className={`${tdCls} whitespace-normal`}>{p.candidate ? <><span className="font-medium">{p.candidate.vehicle.plate}</span>／{p.candidate.driver.name}<div className="max-w-[260px] text-[11px] text-slate-500">{p.candidate.reasons.slice(0, 2).join('；')}</div></> : <span className="text-xs text-amber-700 dark:text-amber-400">無可用備援：{p.reasons.slice(0, 2).join('；')}</span>}</td>
                        <td className={`${tdCls} tabular-nums`}>{p.candidate?.score ?? '—'}</td>
                        <td className={`${tdCls} text-xs`}>{p.etaBefore ? fmtTime(p.etaBefore) : '—'}</td>
                        <td className={`${tdCls} text-xs`}>{p.candidate ? <span className={p.candidate.etaIso > p.shipment.dueAt ? 'text-amber-600' : 'text-emerald-600'}>{fmtTime(p.candidate.etaIso)}</span> : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-[11px] text-slate-400">改派前 ETA 為故障當下依原車輛計算之預估送達時間；改派後 ETA 含備援車輛整備、行駛與停靠時間。綠色表示仍可於期限前送達。</p>
            </>
          )}
        </Card>
      )}

      {ev.status !== '已解決' && (
        <Card title="處理作業">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Field label="更新處理進度"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="例：已聯繫收件人，約定 16:00 再送" /></Field>
              <Button size="sm" icon={<RefreshCw className="h-3.5 w-3.5" />} disabled={!note.trim()} onClick={() => { const r = run('更新異常進度', ev.id, (s) => setExceptionProgress(s, ev.id, note.trim()), '處理進度已更新'); if (r.ok) setNote(''); }}>更新進度（設為處理中）</Button>
            </div>
            <div className="space-y-2">
              <Field label="結案方式">
                <Select value={action} onChange={(e) => setAction(e.target.value as ResolveAction)}>
                  <option value="恢復配送">{ev.type === '車輛故障' ? '恢復原車配送（車輛已修復）' : '恢復配送'}</option>
                  <option>退回待派單</option><option>標記配送失敗</option><option>僅結案</option>
                </Select>
              </Field>
              <Textarea rows={2} value={result} onChange={(e) => setResult(e.target.value)} placeholder="處理結果說明（必填）" aria-label="處理結果" />
              <Button size="sm" variant="success" icon={<CheckCircle2 className="h-3.5 w-3.5" />} onClick={() => { const r = run('異常結案', ev.id, (s) => resolveException(s, ev.id, action, result, now()), `${ev.id} 已結案`); if (r.ok) setResult(''); }}>結案</Button>
            </div>
          </div>
        </Card>
      )}

      {ev.reassignments.length > 0 && (
        <Card title={<span className="flex items-center gap-1"><History className="h-4 w-4" />重新調度紀錄</span>} bodyClass="p-0 overflow-x-auto">
          <table className={tableCls}>
            <thead><tr><Th>時間</Th><Th>貨物</Th><Th>原車輛</Th><Th>新車輛</Th><Th>新司機</Th><Th>改派前 ETA</Th><Th>改派後 ETA</Th></tr></thead>
            <tbody>{ev.reassignments.map((r, i) => <tr key={i}><td className={tdCls}>{fmtDateTime(r.time)}</td><td className={tdCls}><span className="font-mono text-xs">{r.shipmentId}</span></td><td className={tdCls}>{getVehicle(state, r.fromVehicleId)?.plate}</td><td className={tdCls}>{getVehicle(state, r.toVehicleId)?.plate}</td><td className={tdCls}>{getDriver(state, r.toDriverId)?.name}</td><td className={tdCls}>{fmtTime(r.etaBefore)}</td><td className={tdCls}>{fmtTime(r.etaAfter)}</td></tr>)}</tbody>
          </table>
        </Card>
      )}
    </div>
  );
}

const Row = ({ k, v }: { k: string; v: string }) => <div className="flex gap-2"><dt className="w-20 shrink-0 text-slate-500">{k}</dt><dd className="min-w-0 break-words">{v}</dd></div>;
