import { useMemo } from 'react';
import { Package, Clock, Truck, CheckCircle2, AlertTriangle, Timer, Gauge, Weight, Target } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useStore, navigate } from '../services/store';
import { dashboardKpis, dailyVolume, lastNDays, regionVolume, statusDistribution, vehicleUtilization } from '../logic/kpi';
import { currentEta, getDriver, getVehicle, isActive } from '../logic/ops';
import { Badge, Card, Empty, KpiCard, PageHeader, Th, tableCls, tdCls } from '../components/ui';
import { axisProps, gridStroke, series, STATUS_COLOR, tooltipStyle, useDark } from '../components/charts';
import { dayKey, fmtDateTime, fmtMin, fmtPct, fmtTime } from '../utils/format';
import { regionName } from '../data/regions';

export default function Dashboard() {
  const { state, now } = useStore();
  const dark = useDark();
  const nowIso = now();
  const k = useMemo(() => dashboardKpis(state, nowIso), [state]); // eslint-disable-line
  const trend = useMemo(() => dailyVolume(state, lastNDays(nowIso, 7)), [state]); // eslint-disable-line
  const dist = useMemo(() => statusDistribution(state), [state]);
  const today = dayKey(nowIso);
  const regions = useMemo(() => regionVolume(state, (s) => dayKey(s.createdAt) === today || s.status === '待派單' || isActive(s)), [state, today]);
  const util = useMemo(() => vehicleUtilization(state), [state]);
  const recentExc = state.exceptions.slice(0, 6);
  const tasks = useMemo(() => state.shipments.filter((s) => isActive(s)).sort((a, b) => a.dueAt.localeCompare(b.dueAt)).slice(0, 10), [state]);
  const tt = tooltipStyle(dark);

  return (
    <div className="space-y-4">
      <PageHeader title="營運儀表板" desc={`所有數據由系統資料即時計算｜更新於 ${fmtDateTime(nowIso)}（臺北時間）`} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <KpiCard label="今日貨物總數" value={k.total} sub="今日建立＋處理中＋今日送達" icon={<Package className="h-5 w-5" />} onClick={() => navigate('shipments')} />
        <KpiCard label="待配送貨物" value={k.pending} sub="待派單＋已派單未出車" tone="indigo" icon={<Clock className="h-5 w-5" />} onClick={() => navigate('dispatch')} />
        <KpiCard label="配送中貨物" value={k.inTransit} tone="blue" icon={<Truck className="h-5 w-5" />} onClick={() => navigate('tracking')} />
        <KpiCard label="今日已完成配送" value={k.done} tone="green" icon={<CheckCircle2 className="h-5 w-5" />} />
        <KpiCard label="配送異常件數" value={k.abnormal} sub="異常處理中＋延遲＋今日失敗" tone="red" icon={<AlertTriangle className="h-5 w-5" />} onClick={() => navigate('exceptions')} />
        <KpiCard label="貨物準時送達率" value={fmtPct(k.onTimeRate)} sub={`近 30 日 ${k.onTimeBase} 件已送達`} tone="green" icon={<Target className="h-5 w-5" />} />
        <KpiCard label="平均配送時間" value={fmtMin(k.avgDeliveryMin)} sub="出車至送達，近 30 日" tone="slate" icon={<Timer className="h-5 w-5" />} />
        <KpiCard label="車輛使用率" value={fmtPct(k.vehicleUtil)} sub={`${k.vehiclesInUse} / ${k.vehiclesOperable} 輛有任務`} tone="amber" icon={<Gauge className="h-5 w-5" />} />
        <KpiCard label="平均車輛裝載率" value={fmtPct(k.loadRate)} sub="有載貨車輛之平均" tone="purple" icon={<Weight className="h-5 w-5" />} />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="最近七日配送量趨勢" subtitle="每日建立件數與送達件數" className="xl:col-span-2">
          <div className="h-64">
            <ResponsiveContainer>
              <LineChart data={trend} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                <CartesianGrid stroke={gridStroke(dark)} vertical={false} />
                <XAxis dataKey="date" {...axisProps(dark)} />
                <YAxis allowDecimals={false} {...axisProps(dark)} />
                <Tooltip {...tt} cursor={{ stroke: dark ? '#475569' : '#cbd5e1' }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line type="monotone" dataKey="建立" stroke={series(0, dark)} strokeWidth={2} dot={{ r: 4 }} activeDot={{ r: 6 }} />
                <Line type="monotone" dataKey="送達" stroke={series(1, dark)} strokeWidth={2} dot={{ r: 4 }} activeDot={{ r: 6 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="進行中貨物狀態分布" subtitle="不含已結束（已送達／失敗）之歷史貨物">
          {dist.length === 0 ? <Empty /> : (
            <div className="h-64">
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={dist} dataKey="value" nameKey="name" innerRadius={55} outerRadius={85} paddingAngle={2} stroke={dark ? '#0f172a' : '#ffffff'} strokeWidth={2}>
                    {dist.map((d) => <Cell key={d.name} fill={STATUS_COLOR[d.name]} />)}
                  </Pie>
                  <Tooltip {...tt} />
                  <Legend wrapperStyle={{ fontSize: 12 }} formatter={(v, e) => `${v} ${(e.payload as { value?: number })?.value ?? ''}`} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="各配送區域貨量比較" subtitle="今日建立及處理中之貨物">
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={regions} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid stroke={gridStroke(dark)} vertical={false} />
                <XAxis dataKey="region" {...axisProps(dark)} />
                <YAxis allowDecimals={false} {...axisProps(dark)} />
                <Tooltip {...tt} />
                <Bar dataKey="件數" fill={series(0, dark)} radius={[4, 4, 0, 0]} maxBarSize={36} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="車輛使用率分析" subtitle="各車輛目前裝載率（%）；維修中車輛以灰色顯示">
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={util} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid stroke={gridStroke(dark)} vertical={false} />
                <XAxis dataKey="name" {...axisProps(dark)} interval={0} angle={-35} textAnchor="end" height={52} />
                <YAxis domain={[0, 100]} {...axisProps(dark)} unit="%" />
                <Tooltip {...tt} formatter={(v: number, n) => (n === '裝載率' ? `${v}%` : v)} />
                <Bar dataKey="裝載率" radius={[4, 4, 0, 0]} maxBarSize={28}>
                  {util.map((u) => <Cell key={u.name} fill={u.status === '維修中' || u.status === '停用' ? '#94a3b8' : series(0, dark)} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-5">
        <Card title="今日配送任務清單" subtitle="進行中任務，依期限排序（前 10 筆）" className="xl:col-span-3" bodyClass="p-0 overflow-x-auto">
          {tasks.length === 0 ? <Empty title="目前沒有進行中的任務" /> : (
            <table className={tableCls}>
              <thead><tr><Th>貨物編號</Th><Th>區域</Th><Th>車輛／司機</Th><Th>狀態</Th><Th>期限</Th><Th>預估送達</Th></tr></thead>
              <tbody className="divide-y divide-slate-50 dark:divide-slate-800">
                {tasks.map((s) => {
                  const eta = currentEta(state, s, nowIso);
                  return (
                    <tr key={s.id} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50" onClick={() => navigate('tracking', { id: s.id })}>
                      <td className={tdCls}><span className="font-mono text-xs">{s.id}</span></td>
                      <td className={tdCls}>{regionName(s.region)}</td>
                      <td className={tdCls}>{getVehicle(state, s.vehicleId)?.plate ?? '—'}／{getDriver(state, s.driverId)?.name ?? '—'}</td>
                      <td className={tdCls}><Badge>{s.status}</Badge></td>
                      <td className={tdCls}>{dayKey(s.dueAt) === today ? fmtTime(s.dueAt) : fmtDateTime(s.dueAt).slice(5)}</td>
                      <td className={tdCls}><span className={eta && eta > s.dueAt ? 'text-amber-600' : ''}>{eta ? (dayKey(eta) === today ? fmtTime(eta) : fmtDateTime(eta).slice(5)) : '—'}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>
        <Card title="近期配送異常事件" className="xl:col-span-2" actions={<button className="text-xs text-brand-700 hover:underline dark:text-brand-300" onClick={() => navigate('exceptions')}>查看全部</button>}>
          {recentExc.length === 0 ? <Empty title="沒有異常事件" /> : (
            <ul className="space-y-2">
              {recentExc.map((e) => (
                <li key={e.id}>
                  <button onClick={() => navigate('exceptions', { id: e.id })} className="flex w-full items-start gap-2 rounded-lg p-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5"><span className="text-sm font-medium">{e.type}</span><Badge>{e.severity}</Badge><Badge>{e.status}</Badge></div>
                      <p className="truncate text-xs text-slate-500">{e.id}｜{e.description}</p>
                    </div>
                    <span className="text-[11px] text-slate-400">{fmtDateTime(e.occurredAt).slice(5)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
