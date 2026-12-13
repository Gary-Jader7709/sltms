import { useEffect, useMemo, useRef, useState } from 'react';
import { Zap, ListChecks, Undo2, Repeat, Truck, Sparkles } from 'lucide-react';
import { useStore } from '../services/store';
import { applyBatch, planBatch, sortForDispatch, type BatchPlan } from '../logic/dispatch';
import { cancelAssignment, driverTasks, getDriver, getVehicle, vehicleLoad } from '../logic/ops';
import { Badge, Button, Card, Empty, Modal, Notice, PageHeader, ProgressBar, Tabs, Th, cx, tableCls, tdCls } from '../components/ui';
import { RecommendPanel } from '../components/shared';
import { regionName } from '../data/regions';
import { fmtDateTime, fmtKg, fmtTime } from '../utils/format';

export default function Dispatch({ params }: { params: URLSearchParams }) {
  const { state, run, now } = useStore();
  const [tab, setTab] = useState<'pending' | 'tasks'>('pending');
  const [active, setActive] = useState<string | null>(params.get('id'));
  const [checked, setChecked] = useState<Set<string>>(() => new Set((params.get('ids') ?? '').split(',').filter(Boolean)));
  const [plan, setPlan] = useState<BatchPlan | null>(null);

  useEffect(() => { if (params.get('id')) setActive(params.get('id')); }, [params]);

  const pending = useMemo(() => sortForDispatch(state.shipments.filter((s) => s.status === '待派單')), [state.shipments]);
  const tasks = useMemo(() => state.shipments.filter((s) => s.status === '已派單' || s.status === '配送中' || s.status === '配送延遲').sort((a, b) => (b.dispatchedAt ?? '').localeCompare(a.dispatchedAt ?? '')), [state.shipments]);
  const validChecked = [...checked].filter((id) => pending.some((p) => p.id === id));

  const preview = (ids: string[]) => {
    if (!ids.length) return;
    setPlan(planBatch(state, ids, now()));
  };
  const confirming = useRef(false);
  const confirmPlan = () => {
    // 防止重複點擊：同一份預覽只會套用一次（QA-13）
    if (!plan || confirming.current) return;
    confirming.current = true;
    setTimeout(() => { confirming.current = false; }, 800);
    run<{ ok: number; failed: { id: string; msg: string }[] }>('批次自動派單', `${plan.items.length} 件`, (s) => { const r = applyBatch(s, plan, now()); return [r.state, { ok: r.ok, failed: r.failed }]; },
      (r) => `批次派單完成：成功 ${r.ok} 件${r.failed.length ? `，${r.failed.length} 件驗證失敗` : ''}；${plan.unassigned.length} 件保留待派單`);
    setPlan(null); setChecked(new Set());
  };

  return (
    <div className="space-y-4">
      <PageHeader title="智慧配送調度" desc="規則式調度演算法：排除不可用車輛 → 優先級／期限排序 → 多因子評分 → 推薦與理由 → 管理人員確認"
        actions={<>
          <Button icon={<ListChecks className="h-4 w-4" />} disabled={!validChecked.length} onClick={() => preview(validChecked)}>批次派單選取（{validChecked.length}）</Button>
          <Button variant="primary" icon={<Zap className="h-4 w-4" />} disabled={!pending.length} onClick={() => preview(pending.map((p) => p.id))}>全部智慧自動派單（{pending.length}）</Button>
        </>} />

      <FleetCapacity />

      <Tabs value={tab} onChange={setTab} items={[{ value: 'pending', label: `待派單（${pending.length}）` }, { value: 'tasks', label: `配送任務清單（${tasks.length}）` }]} />

      {tab === 'pending' ? (
        <div className="grid gap-4 xl:grid-cols-5">
          <Card title="待派單貨物" subtitle="已依第二階段規則排序：緊急 > 優先 > 一般，同級依期限" className="xl:col-span-2" bodyClass="p-0">
            {pending.length === 0 ? <Empty title="目前沒有待派單貨物" hint="新增貨物或使用展示模式產生促銷訂單" /> : (
              <ul className="max-h-[640px] divide-y divide-slate-50 overflow-y-auto dark:divide-slate-800">
                {pending.map((s, i) => (
                  <li key={s.id} className={cx('flex items-center gap-2 px-3 py-2', active === s.id && 'bg-brand-50 dark:bg-brand-950/50')}>
                    <input type="checkbox" checked={checked.has(s.id)} aria-label={`勾選 ${s.id}`} onChange={() => setChecked((c) => { const n = new Set(c); n.has(s.id) ? n.delete(s.id) : n.add(s.id); return n; })} />
                    <span className="w-6 text-right text-xs tabular-nums text-slate-400">{i + 1}</span>
                    <button className="min-w-0 flex-1 text-left" onClick={() => setActive(s.id)}>
                      <div className="flex items-center gap-1.5"><span className="font-mono text-xs">{s.id}</span><Badge>{s.priority}</Badge></div>
                      <p className="truncate text-xs text-slate-500">{regionName(s.region)}｜{fmtKg(s.weightKg)}｜{s.cargoType}｜期限 {fmtDateTime(s.dueAt).slice(5)}</p>
                    </button>
                    <Button size="sm" variant={active === s.id ? 'primary' : 'ghost'} onClick={() => setActive(s.id)} icon={<Sparkles className="h-3.5 w-3.5" />}>推薦</Button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="智慧推薦與派單結果預覽" className="xl:col-span-3">
            {active ? <RecommendPanel shipmentId={active} onDone={() => { const idx = pending.findIndex((p) => p.id === active); setActive(pending[idx + 1]?.id ?? null); }} />
              : <Empty title="請從左側選擇一筆待派單貨物" hint="系統將計算所有車輛分數並說明推薦理由" icon={<Sparkles className="mb-2 h-8 w-8 text-slate-300" />} />}
          </Card>
        </div>
      ) : (
        <Card title="配送任務清單" subtitle="已派單尚未出車者可取消或重新指派；已出車者請透過異常回報處理" bodyClass="p-0 overflow-x-auto">
          {tasks.length === 0 ? <Empty title="目前沒有配送任務" /> : (
            <table className={tableCls}>
              <thead className="bg-slate-50 dark:bg-slate-800/50"><tr><Th>貨物編號</Th><Th>優先級</Th><Th>區域</Th><Th>重量</Th><Th>車輛</Th><Th>司機</Th><Th>狀態</Th><Th>派單時間</Th><Th>期限</Th><Th>派單原因</Th><Th className="text-right">操作</Th></tr></thead>
              <tbody className="divide-y divide-slate-50 dark:divide-slate-800">
                {tasks.map((s) => {
                  const log = state.dispatchLogs.find((l) => l.shipmentId === s.id);
                  const cancellable = s.status === '已派單' || (s.status === '配送延遲' && !s.departedAt);
                  return (
                    <tr key={s.id}>
                      <td className={tdCls}><span className="font-mono text-xs">{s.id}</span></td>
                      <td className={tdCls}><Badge>{s.priority}</Badge></td>
                      <td className={tdCls}>{regionName(s.region)}</td>
                      <td className={tdCls}>{s.weightKg} 公斤</td>
                      <td className={tdCls}>{getVehicle(state, s.vehicleId)?.plate}</td>
                      <td className={tdCls}>{getDriver(state, s.driverId)?.name}</td>
                      <td className={tdCls}><Badge>{s.status}</Badge></td>
                      <td className={`${tdCls} text-xs`}>{fmtTime(s.dispatchedAt)}</td>
                      <td className={`${tdCls} text-xs`}>{fmtTime(s.dueAt)}</td>
                      <td className={`${tdCls} max-w-[260px] truncate text-xs text-slate-500`} title={log?.reason}>{log ? `${log.mode}｜${log.reason}` : '—'}</td>
                      <td className={`${tdCls} text-right`}>
                        <div className="inline-flex gap-1">
                          <Button size="sm" variant="ghost" disabled={!cancellable} icon={<Undo2 className="h-3.5 w-3.5" />}
                            onClick={() => run('取消派單', s.id, (st) => cancelAssignment(st, s.id, now()), `已取消 ${s.id} 派單，退回待派單`)}>取消</Button>
                          <Button size="sm" variant="ghost" disabled={!cancellable} icon={<Repeat className="h-3.5 w-3.5" />}
                            onClick={() => { const r = run('重新指派（取消原派單）', s.id, (st) => cancelAssignment(st, s.id, now(), '重新指派：取消原派單')); if (r.ok) { setTab('pending'); setActive(s.id); } }}>重新指派</Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>
      )}

      <Modal open={!!plan} onClose={() => setPlan(null)} title="批次自動派單｜結果預覽" size="xl"
        footer={<><Button onClick={() => setPlan(null)}>取消</Button><Button variant="primary" disabled={!plan?.items.length} onClick={confirmPlan}>確認派單（{plan?.items.length ?? 0} 件）</Button></>}>
        {plan && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2 text-sm">
              <Badge tone="green">可派單 {plan.items.length} 件</Badge><Badge tone="amber">無法派單 {plan.unassigned.length} 件</Badge>
              <Badge tone="slate">演算法運算 {plan.computeMs.toFixed(1)} 毫秒</Badge>
            </div>
            <Notice tone="blue">預覽階段尚未寫入資料。確認後每一筆仍會重新驗證載重、車況與重複派單。</Notice>
            <div className="max-h-[420px] overflow-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className={tableCls}>
                <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800"><tr><Th>順序</Th><Th>貨物</Th><Th>優先級</Th><Th>區域</Th><Th>重量</Th><Th>推薦車輛</Th><Th>司機</Th><Th>分數</Th><Th>裝載後</Th><Th>預估送達</Th><Th>推薦理由</Th></tr></thead>
                <tbody className="divide-y divide-slate-50 dark:divide-slate-800">
                  {plan.items.map((it, i) => (
                    <tr key={it.shipment.id}>
                      <td className={tdCls}>{i + 1}</td>
                      <td className={tdCls}><span className="font-mono text-xs">{it.shipment.id}</span></td>
                      <td className={tdCls}><Badge>{it.shipment.priority}</Badge></td>
                      <td className={tdCls}>{regionName(it.shipment.region)}</td>
                      <td className={tdCls}>{it.shipment.weightKg}</td>
                      <td className={tdCls}>{it.candidate.vehicle.plate}<span className="ml-1 text-xs text-slate-400">{it.candidate.vehicle.type}</span></td>
                      <td className={tdCls}>{it.candidate.driver.name}</td>
                      <td className={`${tdCls} font-semibold tabular-nums`}>{it.candidate.score}</td>
                      <td className={`${tdCls} text-xs`}>{it.candidate.loadAfterKg}/{it.candidate.vehicle.maxLoadKg}</td>
                      <td className={`${tdCls} text-xs`}>{fmtTime(it.candidate.etaIso)}</td>
                      <td className={`${tdCls} max-w-[280px] truncate text-xs text-slate-500`} title={it.candidate.reasons.join('；')}>{it.candidate.reasons.slice(0, 2).join('；')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {plan.unassigned.length > 0 && (
              <div>
                <h4 className="mb-1 text-sm font-semibold text-amber-700 dark:text-amber-400">無適合車輛（保留待派單）</h4>
                <ul className="space-y-1 text-xs">
                  {plan.unassigned.map((u) => <li key={u.shipment.id}><span className="font-mono">{u.shipment.id}</span>（{regionName(u.shipment.region)}，{u.shipment.weightKg} 公斤）：{u.reasons.slice(0, 3).join('；')}</li>)}
                </ul>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

export function FleetCapacity() {
  const { state } = useStore();
  return (
    <Card title="車輛剩餘載重與司機工作量" subtitle="載重由已派單／配送中貨物即時加總，與車隊模組同步" bodyClass="p-3">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
        {state.vehicles.map((v) => {
          const load = vehicleLoad(state, v.id);
          const d = getDriver(state, v.driverId);
          const n = d ? driverTasks(state, d.id).length : 0;
          return (
            <div key={v.id} className={cx('rounded-lg border p-2.5', v.status === '維修中' || v.status === '停用' ? 'border-slate-200 bg-slate-50 opacity-70 dark:border-slate-800 dark:bg-slate-900' : 'border-slate-200 dark:border-slate-800')}>
              <div className="flex items-center gap-1.5"><Truck className="h-3.5 w-3.5 text-slate-400" /><span className="text-sm font-medium">{v.plate}</span><span className="text-[11px] text-slate-400">{v.type}</span><span className="ml-auto"><Badge>{v.status}</Badge></span></div>
              <ProgressBar value={(load / v.maxLoadKg) * 100} className="mt-2" />
              <div className="mt-1 flex justify-between text-[11px] text-slate-500"><span>{Math.round(load * 10) / 10} / {v.maxLoadKg} 公斤</span><span>剩 {Math.round((v.maxLoadKg - load) * 10) / 10}</span></div>
              <div className="mt-1 flex justify-between text-[11px] text-slate-500"><span>司機 {d?.name ?? '未指派'}{d && d.status !== '待命' && d.status !== '配送中' ? `（${d.status}）` : ''}</span><span>{n} 件任務</span></div>
              <div className="text-[11px] text-slate-400">{v.regions.map(regionName).join('、')}</div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
