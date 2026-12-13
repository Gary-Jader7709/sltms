import { useMemo, useState, type ReactNode } from 'react';
import { PlayCircle, RotateCcw, CheckCircle2, Circle, ShoppingCart, Truck, Wrench, ArrowRight, ExternalLink } from 'lucide-react';
import { useStore, navigate, type PageKey } from '../services/store';
import { promoDrafts } from '../data/seed';
import { REGION_MAP, regionName } from '../data/regions';
import { addShipment, advanceProgress, confirmReassignment, getVehicle, markDelivered, startDelivery, vehicleBreakdown, vehicleLoad, vehicleShipments } from '../logic/ops';
import { applyBatch, planBatch, planReassignment } from '../logic/dispatch';
import { compareMethods } from '../logic/compare';
import { dashboardKpis } from '../logic/kpi';
import { Badge, Button, Card, ConfirmDialog, Notice, PageHeader, Select, Th, cx, tableCls, tdCls } from '../components/ui';
import { RecommendPanel } from '../components/shared';
import { FleetCapacity } from './Dispatch';
import { fmtKm, fmtMin, fmtNTD, fmtPct, fmtTime } from '../utils/format';

function useSession<T>(key: string, init: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => { try { const r = sessionStorage.getItem(key); return r ? JSON.parse(r) : init; } catch { return init; } });
  return [v, (x: T) => { setV(x); try { sessionStorage.setItem(key, JSON.stringify(x)); } catch { /* ignore */ } }];
}

export default function Demo() {
  const { resetDemo } = useStore();
  const [scene, setScene] = useState<1 | 2 | 3>(1);
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="space-y-4">
      <PageHeader title="展示模式" desc="期末簡報用的引導式操作流程；每一步都呼叫真實的系統功能並同步更新所有模組"
        actions={<Button variant="danger" icon={<RotateCcw className="h-4 w-4" />} onClick={() => setConfirm(true)}>一鍵還原展示資料</Button>} />
      <Notice tone="blue">操作說明：選擇情境後依序執行步驟。每步完成後可點「前往查看」切換到對應模組確認資料連動，回到本頁仍可繼續下一步。展示前建議先「一鍵還原展示資料」。</Notice>
      <div className="grid gap-3 md:grid-cols-3">
        {([
          [1, '情境一：日常智慧配送', '新增貨物 → 智慧推薦 → 確認派單 → 模擬配送 → 完成送達 → 儀表板變化', Truck],
          [2, '情境二：電商促銷大量訂單', '產生大量訂單 → 批次自動派單 → 檢查載重 → 比較人工與智慧調度', ShoppingCart],
          [3, '情境三：配送車輛故障', '選擇配送中車輛 → 模擬故障 → 推薦備援 → 確認轉移 → 更新進度', Wrench],
        ] as const).map(([n, t, d, Icon]) => (
          <button key={n} onClick={() => setScene(n)} className={cx('rounded-xl border p-4 text-left transition', scene === n ? 'border-brand-500 bg-brand-50 ring-2 ring-brand-500/20 dark:bg-brand-950/50' : 'border-slate-200 bg-white hover:border-brand-300 dark:border-slate-800 dark:bg-slate-900')}>
            <Icon className="h-5 w-5 text-brand-700 dark:text-brand-300" />
            <p className="mt-2 text-sm font-semibold">{t}</p>
            <p className="mt-1 text-xs text-slate-500">{d}</p>
          </button>
        ))}
      </div>
      {scene === 1 && <Scene1 />}
      {scene === 2 && <Scene2 />}
      {scene === 3 && <Scene3 />}
      <ConfirmDialog open={confirm} danger title="還原展示資料" confirmText="確認還原" onClose={() => setConfirm(false)}
        message="將清除目前所有資料（含新增的貨物、派單與異常紀錄），重新產生初始展示資料。此操作無法復原，建議先至「資料與系統」匯出 JSON 備份。"
        onConfirm={() => { resetDemo(); setScene(scene); setTimeout(() => window.location.reload(), 300); }} />
    </div>
  );
}

function Step({ n, title, done, active, children, link }: { n: number; title: string; done: boolean; active: boolean; children?: ReactNode; link?: { page: PageKey; params?: Record<string, string>; label: string } }) {
  return (
    <li className={cx('rounded-lg border p-3', active ? 'border-brand-300 bg-white dark:border-brand-800 dark:bg-slate-900' : 'border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-900/40')}>
      <div className="flex items-center gap-2">
        {done ? <CheckCircle2 className="h-5 w-5 text-emerald-600" /> : <Circle className={cx('h-5 w-5', active ? 'text-brand-600' : 'text-slate-300')} />}
        <span className="text-sm font-semibold">步驟 {n}｜{title}</span>
        {link && <button onClick={() => navigate(link.page, link.params)} className="ml-auto flex items-center gap-1 text-xs text-brand-700 hover:underline dark:text-brand-300">{link.label}<ExternalLink className="h-3 w-3" /></button>}
      </div>
      {active && children && <div className="mt-3">{children}</div>}
    </li>
  );
}

// ---------- 情境一 ----------
function Scene1() {
  const { state, run, now } = useStore();
  const [d, setD] = useSession<{ id?: string; before?: ReturnType<typeof dashboardKpis> }>('demo1', {});
  const s = state.shipments.find((x) => x.id === d.id);
  const departed = !!s?.departedAt;
  const stage = !s ? 0 : s.status === '待派單' ? 1 : s.status === '已派單' || (s.status === '配送延遲' && !departed) ? 2 : s.status === '配送中' || s.status === '配送延遲' ? 3 : s.status === '已送達' ? 5 : -1;
  const after = dashboardKpis(state, now());
  const create = () => {
    const before = dashboardKpis(state, now());
    const reg = REGION_MAP.TPE;
    const r = run<string>('展示：新增貨物', '情境一', (st) => addShipment(st, {
      orderNo: `DEMO-${String(Date.now()).slice(-5)}`, sender: '好日子電商', recipient: '陳怡君', address: `${reg.name}信義區松仁路 100 號 12 樓`, phone: '0922-555-321', region: 'TPE',
      weightKg: 8.5, cargoType: '易碎品', priority: '優先', dueAt: new Date(Date.now() + 4 * 3600000).toISOString(), note: '展示情境一：易碎品請小心輕放', dest: { lat: 25.0355, lng: 121.5680 },
    }, now()), (id) => `已新增展示貨物 ${id}`);
    if (r.ok) setD({ id: r.result, before });
  };
  return (
    <Card title="情境一：日常智慧配送" actions={<Button size="sm" variant="ghost" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => setD({})}>重新開始本情境</Button>}>
      {stage === -1 && <div className="mb-2"><Notice tone="amber">展示貨物目前狀態為「{s?.status}」（可能已被回報異常或標記失敗），請按「重新開始本情境」。</Notice></div>}
      <ol className="space-y-2">
        <Step n={1} title="新增一筆貨物" done={stage >= 1} active={stage === 0} link={s ? { page: 'shipments', label: '前往貨物管理' } : undefined}>
          <p className="mb-2 text-xs text-slate-500">建立一筆臺北市信義區、8.5 公斤易碎品、優先件，期限 4 小時後。</p>
          <Button variant="primary" icon={<PlayCircle className="h-4 w-4" />} onClick={create}>新增展示貨物</Button>
        </Step>
        <Step n={2} title="智慧推薦車輛並確認派單" done={stage >= 2} active={stage === 1} link={s ? { page: 'dispatch', params: { id: s.id }, label: '前往調度頁' } : undefined}>
          {s && <RecommendPanel shipmentId={s.id} />}
        </Step>
        <Step n={3} title="模擬配送（出車並推進進度）" done={stage >= 3} active={stage === 2} link={s ? { page: 'tracking', params: { id: s.id }, label: '前往追蹤頁' } : undefined}>
          <Button variant="primary" onClick={() => run('展示：開始配送', s!.id, (st) => advanceProgress(startDelivery(st, s!.id, now()), s!.id, 45, now()), '已出車，進度推進至 50%')}>出車並推進至 50%</Button>
        </Step>
        <Step n={4} title="完成送達" done={stage >= 5} active={stage === 3} link={s ? { page: 'tracking', params: { id: s.id }, label: '前往追蹤頁' } : undefined}>
          {s && <p className="mb-2 text-xs text-slate-500">目前進度 {Math.round(s.progress)}%，車輛 {getVehicle(state, s.vehicleId)?.plate} 載重 {getVehicle(state, s.vehicleId) ? vehicleLoad(state, s.vehicleId!) : 0} 公斤</p>}
          <Button variant="success" onClick={() => run('展示：完成送達', s!.id, (st) => markDelivered(st, s!.id, now()), '已送達：載重已釋放、績效已更新')}>完成送達</Button>
        </Step>
        <Step n={5} title="查看儀表板變化" done={false} active={stage === 5} link={{ page: 'dashboard', label: '前往儀表板' }}>
          {d.before && (
            <table className={tableCls}>
              <thead><tr><Th>指標</Th><Th>情境開始前</Th><Th>目前</Th></tr></thead>
              <tbody>
                {([['今日貨物總數', 'total'], ['今日已完成配送', 'done'], ['待配送貨物', 'pending'], ['配送中貨物', 'inTransit']] as const).map(([k, f]) => (
                  <tr key={k}><td className={tdCls}>{k}</td><td className={tdCls}>{d.before![f]}</td><td className={`${tdCls} font-semibold`}>{after[f]}</td></tr>
                ))}
                <tr><td className={tdCls}>準時送達率（近 30 日）</td><td className={tdCls}>{fmtPct(d.before.onTimeRate)}</td><td className={`${tdCls} font-semibold`}>{fmtPct(after.onTimeRate)}</td></tr>
              </tbody>
            </table>
          )}
          <Button className="mt-2" variant="ghost" onClick={() => setD({})}>重新開始本情境</Button>
        </Step>
      </ol>
    </Card>
  );
}

// ---------- 情境二 ----------
function Scene2() {
  const { state, run, now } = useStore();
  const [d, setD] = useSession<{ ids: string[]; dispatched: boolean; count: number }>('demo2', { ids: [], dispatched: false, count: 40 });
  const [plan, setPlan] = useState<ReturnType<typeof planBatch> | null>(null);
  const ships = state.shipments.filter((s) => d.ids.includes(s.id));
  const stale = d.ids.length > 0 && ships.length === 0; // 資料已重置或匯入，舊情境紀錄失效
  const pendingOfThese = ships.filter((s) => s.status === '待派單');
  const overloaded = state.vehicles.filter((v) => vehicleLoad(state, v.id) > v.maxLoadKg);
  const cmp = useMemo(() => (d.dispatched && ships.length ? compareMethods(state, ships, now()) : null), [d.dispatched, d.ids.join()]); // eslint-disable-line
  const stage = !d.ids.length || stale ? 0 : !d.dispatched ? 1 : 2;

  const generate = () => {
    const drafts = promoDrafts(d.count, Date.now() % 100000, state.seq + 1);
    const r = run<string[]>('展示：產生促銷訂單', `${drafts.length} 筆`, (st) => {
      let next = st; const ids: string[] = [];
      for (const x of drafts) { const [n, id] = addShipment(next, { ...x, dueAt: new Date(Date.now() + x.dueHours * 3600000).toISOString() }, now()); next = n; ids.push(id); }
      return [next, ids];
    }, (ids) => `已產生 ${ids.length} 筆促銷訂單`);
    if (r.ok) setD({ ...d, ids: r.result!, dispatched: false });
  };
  return (
    <Card title="情境二：電商促銷大量訂單" actions={<Button size="sm" variant="ghost" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => { setPlan(null); setD({ ids: [], dispatched: false, count: d.count }); }}>重新開始本情境</Button>}>
      <ol className="space-y-2">
        <Step n={1} title="一鍵產生大量模擬訂單" done={stage >= 1} active={stage === 0} link={stage >= 1 ? { page: 'shipments', label: '前往貨物管理' } : undefined}>
          <div className="flex flex-wrap items-center gap-2">
            <Select className="w-32" value={d.count} onChange={(e) => setD({ ...d, count: Number(e.target.value) })} aria-label="訂單數量">{[20, 40, 60, 80].map((n) => <option key={n} value={n}>{n} 筆</option>)}</Select>
            <Button variant="primary" icon={<ShoppingCart className="h-4 w-4" />} onClick={generate}>產生促銷訂單</Button>
          </div>
        </Step>
        <Step n={2} title="批次自動派單" done={stage >= 2} active={stage === 1} link={{ page: 'dispatch', label: '前往調度頁' }}>
          <p className="mb-2 text-xs text-slate-500">本批次待派單 {pendingOfThese.length} 筆。先產生預覽，確認後才寫入。</p>
          {!plan ? <Button variant="primary" onClick={() => setPlan(planBatch(state, pendingOfThese.map((s) => s.id), now()))} disabled={!pendingOfThese.length}>產生派單預覽</Button> : (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-2"><Badge tone="green">可派單 {plan.items.length}</Badge><Badge tone="amber">無適合車輛 {plan.unassigned.length}</Badge><Badge>運算 {plan.computeMs.toFixed(1)} 毫秒</Badge></div>
              {plan.unassigned.length > 0 && <p className="text-xs text-amber-700 dark:text-amber-400">保留待派單原因（例）：{plan.unassigned[0].reasons.slice(0, 2).join('；')}</p>}
              <Button variant="primary" onClick={() => { if (!plan) return; const r = run('展示：批次派單', `${plan.items.length} 件`, (st) => applyBatch(st, plan, now()).state, `批次派單完成 ${plan.items.length} 件`); if (r.ok) { setPlan(null); setD({ ...d, dispatched: true }); } }}>確認批次派單</Button>
            </div>
          )}
        </Step>
        <Step n={3} title="檢查車輛載重" done={stage >= 2} active={stage === 2} link={{ page: 'fleet', label: '前往車隊管理' }}>
          <Notice tone={overloaded.length ? 'red' : 'green'}>{overloaded.length ? `發現 ${overloaded.length} 輛超載！` : `檢查通過：全部 ${state.vehicles.length} 輛車載重皆未超過上限。`}</Notice>
          <div className="mt-2"><FleetCapacity /></div>
        </Step>
        <Step n={4} title="比較人工與智慧調度結果" done={false} active={stage === 2} link={{ page: 'analytics', label: '前往完整比較' }}>
          {cmp && (
            <table className={tableCls}>
              <thead><tr><Th>指標（同一批 {ships.length} 筆促銷訂單）</Th><Th>傳統人工</Th><Th>智慧調度</Th></tr></thead>
              <tbody>
                <tr><td className={tdCls}>派單時間</td><td className={tdCls}>{fmtMin(cmp.manual.dispatchMinutes)}</td><td className={tdCls}>{fmtMin(cmp.smart.dispatchMinutes)}</td></tr>
                <tr><td className={tdCls}>成功派單數量</td><td className={tdCls}>{cmp.manual.assigned}</td><td className={tdCls}>{cmp.smart.assigned}</td></tr>
                <tr><td className={tdCls}>車輛平均裝載率</td><td className={tdCls}>{fmtPct(cmp.manual.avgLoadRate)}</td><td className={tdCls}>{fmtPct(cmp.smart.avgLoadRate)}</td></tr>
                <tr><td className={tdCls}>預估配送距離</td><td className={tdCls}>{fmtKm(cmp.manual.distanceKm)}</td><td className={tdCls}>{fmtKm(cmp.smart.distanceKm)}</td></tr>
                <tr><td className={tdCls}>預估配送成本</td><td className={tdCls}>{fmtNTD(cmp.manual.cost)}</td><td className={tdCls}>{fmtNTD(cmp.smart.cost)}</td></tr>
                <tr><td className={tdCls}>使用車輛數</td><td className={tdCls}>{cmp.manual.vehiclesUsed}</td><td className={tdCls}>{cmp.smart.vehiclesUsed}</td></tr>
                <tr><td className={tdCls}>預估準時送達率（相同出車時間）</td><td className={tdCls}>{fmtPct(cmp.manual.onTimeRate)}</td><td className={tdCls}>{fmtPct(cmp.smart.onTimeRate)}</td></tr>
              </tbody>
            </table>
          )}
          <p className="mt-1 text-[11px] text-slate-400">比較使用空車快照與相同訂單，屬模擬估算；假設與公式見「營運數據分析」頁。</p>
          <Button className="mt-2" variant="ghost" onClick={() => setD({ ids: [], dispatched: false, count: d.count })}>重新開始本情境</Button>
        </Step>
      </ol>
    </Card>
  );
}

// ---------- 情境三 ----------
function Scene3() {
  const { state, run, now } = useStore();
  const [d, setD] = useSession<{ vehicleId?: string; exId?: string; transferred?: boolean }>('demo3', {});
  const movingVehicles = state.vehicles.filter((v) => v.status === '配送中' && vehicleShipments(state, v.id).length);
  const [pickState, setPick] = useState('');
  const pick = movingVehicles.some((v) => v.id === pickState) ? pickState : movingVehicles[0]?.id ?? '';
  const ev = state.exceptions.find((e) => e.id === d.exId);
  const stale = (!!d.vehicleId && !getVehicle(state, d.vehicleId)) || (!!d.exId && !ev);
  const plan = useMemo(() => (ev && ev.status !== '已解決' ? planReassignment(state, ev.id, now()) : []), [state, ev]); // eslint-disable-line
  const stage = !d.vehicleId || stale ? 0 : !d.exId ? 1 : !d.transferred ? 2 : 4;
  const transferredIds = ev?.reassignments.map((r) => r.shipmentId) ?? [];

  return (
    <Card title="情境三：配送車輛故障" actions={<Button size="sm" variant="ghost" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => setD({})}>重新開始本情境</Button>}>
      <ol className="space-y-2">
        <Step n={1} title="選擇配送中的車輛" done={stage >= 1} active={stage === 0} link={{ page: 'fleet', label: '前往車隊管理' }}>
          {movingVehicles.length === 0 ? <Notice tone="amber">目前沒有配送中的車輛。請先在情境一或「配送追蹤」讓貨物出車，或一鍵還原展示資料。</Notice> : (
            <div className="flex flex-wrap items-center gap-2">
              <Select className="w-72" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="選擇車輛">
                {movingVehicles.map((v) => <option key={v.id} value={v.id}>{v.plate}｜{v.type}｜{vehicleShipments(state, v.id).length} 件任務｜{vehicleLoad(state, v.id)} 公斤</option>)}
              </Select>
              <Button variant="primary" disabled={!pick} onClick={() => setD({ vehicleId: pick })}>選定此車輛</Button>
            </div>
          )}
        </Step>
        <Step n={2} title="模擬故障並產生異常通知" done={stage >= 2} active={stage === 1} link={ev ? { page: 'exceptions', params: { id: ev.id }, label: '前往異常模組' } : undefined}>
          {d.vehicleId && <p className="mb-2 text-xs text-slate-500">車輛 {getVehicle(state, d.vehicleId)?.plate} 目前有 {vehicleShipments(state, d.vehicleId).length} 件未完成任務。</p>}
          <Button variant="danger" icon={<Wrench className="h-4 w-4" />} onClick={() => {
            const r = run<string>('展示：模擬車輛故障', getVehicle(state, d.vehicleId)?.plate ?? '', (st) => vehicleBreakdown(st, d.vehicleId!, '行駛中引擎警示燈亮起，路邊停車', '高', now()), (id) => `${id}：車輛已標記維修中，任務暫停，已發出通知`);
            if (r.ok) setD({ ...d, exId: r.result });
          }}>模擬故障</Button>
        </Step>
        <Step n={3} title="推薦備援車輛（改派前後 ETA）" done={stage >= 4} active={stage === 2} link={ev ? { page: 'exceptions', params: { id: ev.id }, label: '前往異常模組' } : undefined}>
          {plan.length === 0 ? <Notice tone="green">沒有待改派貨物。</Notice> : (
            <div className="overflow-x-auto">
              <table className={tableCls}>
                <thead><tr><Th>貨物</Th><Th>原車輛</Th><Th></Th><Th>備援車輛</Th><Th>改派前 ETA</Th><Th>改派後 ETA</Th></tr></thead>
                <tbody>{plan.map((p) => <tr key={p.shipment.id}><td className={tdCls}><span className="font-mono text-xs">{p.shipment.id}</span></td><td className={tdCls}>{getVehicle(state, d.vehicleId)?.plate}</td><td className={tdCls}><ArrowRight className="h-4 w-4 text-slate-400" /></td><td className={tdCls}>{p.candidate ? `${p.candidate.vehicle.plate}／${p.candidate.driver.name}（${p.candidate.score} 分）` : <span className="text-amber-600">無可用備援：{p.reasons[0]}</span>}</td><td className={tdCls}>{fmtTime(p.etaBefore)}</td><td className={tdCls}>{p.candidate ? fmtTime(p.candidate.etaIso) : '—'}</td></tr>)}</tbody>
              </table>
            </div>
          )}
          <Button className="mt-2" variant="primary" disabled={!plan.some((p) => p.candidate)} onClick={() => {
            const ok = plan.filter((p) => p.candidate);
            const r = run('展示：確認貨物轉移', ev!.id, (st) => confirmReassignment(st, ev!.id, ok.map((p) => ({ shipmentId: p.shipment.id, toVehicleId: p.candidate!.vehicle.id, etaAfter: p.candidate!.etaIso })), now()), `已轉移 ${ok.length} 件貨物`);
            if (r.ok) setD({ ...d, transferred: true });
          }}>確認貨物轉移及重新調度</Button>
        </Step>
        <Step n={4} title="更新配送進度" done={false} active={stage === 4} link={transferredIds[0] ? { page: 'tracking', params: { id: transferredIds[0] }, label: '前往追蹤頁' } : undefined}>
          <p className="mb-2 text-xs text-slate-500">異常狀態：{ev?.status}。已轉移貨物 {transferredIds.length} 件，備援車輛出車後即可追蹤新進度。</p>
          <Button variant="primary" disabled={!transferredIds.some((id) => state.shipments.find((s) => s.id === id)?.status === '已派單')} onClick={() => run('展示：備援車輛出車', `${transferredIds.length} 件`, (st) => {
            let n = st;
            for (const id of transferredIds) { const s = n.shipments.find((x) => x.id === id); if (s?.status === '已派單') n = advanceProgress(startDelivery(n, id, now()), id, 20, now()); }
            return n;
          }, '備援車輛已出車，配送進度已更新')}>備援車輛出車</Button>
          <Button className="ml-2" variant="ghost" onClick={() => setD({})}>重新開始本情境</Button>
          <p className="mt-2 text-xs text-slate-500">原車 {getVehicle(state, d.vehicleId)?.plate} 目前狀態：{getVehicle(state, d.vehicleId)?.status}，載重 {d.vehicleId ? vehicleLoad(state, d.vehicleId) : 0} 公斤；涉及區域：{[...new Set(state.shipments.filter((s) => transferredIds.includes(s.id)).map((s) => regionName(s.region)))].join('、') || '—'}</p>
        </Step>
      </ol>
    </Card>
  );
}
