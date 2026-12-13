import { useMemo, useState } from 'react';
import { Download, Scale, Info, PlayCircle } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useStore } from '../services/store';
import type { RegionId } from '../types';
import { REGIONS, VEHICLE_SPECS, regionName } from '../data/regions';
import { groupVolume, periodAnalytics, regionVolume } from '../logic/kpi';
import { ASSUMPTIONS, compareMethods } from '../logic/compare';
import { comparisonSample } from '../data/seed';
import { Badge, Button, Card, Empty, Input, KpiCard, Notice, PageHeader, Select, Tabs, Th, tableCls, tdCls } from '../components/ui';
import { axisProps, gridStroke, series, tooltipStyle, useDark } from '../components/charts';
import { dayKey, fmtKm, fmtMin, fmtNTD, fmtPct } from '../utils/format';
import { downloadText, toCSV } from '../utils/csv';

export default function Analytics() {
  const { state, now, run } = useStore();
  const dark = useDark();
  const nowIso = now();
  const today = dayKey(nowIso);
  const [from, setFrom] = useState(dayKey(new Date(nowIso).getTime() - 29 * 86400000));
  const [to, setTo] = useState(today);
  const [region, setRegion] = useState<RegionId | 'ALL'>('ALL');
  const [gran, setGran] = useState<'day' | 'week' | 'month'>('day');
  const [chart, setChart] = useState<'bar' | 'line'>('bar');
  const a = useMemo(() => periodAnalytics(state, from, to, region), [state, from, to, region]);
  const vol = useMemo(() => groupVolume(a.ships, gran), [a.ships, gran]);
  const regionData = useMemo(() => regionVolume(state, (s) => dayKey(s.createdAt) >= from && dayKey(s.createdAt) <= to), [state, from, to]);
  const tt = tooltipStyle(dark);
  const invalid = from > to;

  const exportReport = () => {
    const rows: (string | number)[][] = [
      ['期間', `${from} ~ ${to}`], ['區域', region === 'ALL' ? '全部' : regionName(region)], ['貨物總數', a.total], ['已送達', a.delivered], ['配送失敗', a.failed],
      ['配送完成率(%)', a.completionRate], ['準時配送率(%)', a.onTimeRate], ['平均配送時間(分鐘)', Math.round(a.avgDeliveryMin)], ['車輛使用率(%)', a.vehicleUtil], ['平均車輛裝載率(%)', a.avgLoadRate],
      ['異常件數', a.exceptionCount], ['配送異常率(%)', a.exceptionRate], ['平均異常處理時間(分鐘)', Math.round(a.avgHandleMin)], ['預估運輸成本(NT$)', a.totalCost], ['每件成本(NT$)', a.costPerShipment],
      [], ['區間', '件數', '送達'], ...vol.map((v) => [v.label, v.件數, v.送達]),
      [], ['司機', '指派件數', '送達', '失敗', '準時率(%)', '平均配送分鐘', '異常數'], ...a.driverStats.map((d) => [d.name, d.assigned, d.delivered, d.failed, d.onTimeRate, d.avgMin, d.exceptions]),
      [], ['車輛', '類型', '配送件數', '估算里程(公里)', '載運重量(公斤)', '平均裝載率(%)', '預估成本(NT$)'], ...a.vehStats.map((v) => [v.plate, v.type, v.deliveries, v.km, v.weight, v.avgLoadRate, v.cost]),
    ];
    downloadText(`SLTMS_營運分析_${from}_${to}.csv`, toCSV(['項目', '數值'], rows));
    run('匯出營運分析報表', `${from}~${to}`, (s) => s, '已匯出營運分析 CSV 報表');
  };

  return (
    <div className="space-y-4">
      <PageHeader title="營運數據分析" desc="依日期與區域篩選，所有指標由貨物、車輛與異常資料計算"
        actions={<Button icon={<Download className="h-4 w-4" />} onClick={exportReport} disabled={invalid}>匯出 CSV 報表</Button>} />
      <Card bodyClass="p-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs text-slate-500">開始日期<Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="text-xs text-slate-500">結束日期<Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label>
          <label className="text-xs text-slate-500">配送區域<Select value={region} onChange={(e) => setRegion(e.target.value as RegionId | 'ALL')}><option value="ALL">全部區域</option>{REGIONS.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select></label>
          <div className="flex gap-1">
            {[7, 14, 30].map((n) => <Button key={n} size="sm" variant="ghost" onClick={() => { setFrom(dayKey(new Date(nowIso).getTime() - (n - 1) * 86400000)); setTo(today); }}>近 {n} 日</Button>)}
          </div>
        </div>
        {invalid && <p className="mt-2 text-xs text-red-600">開始日期不可晚於結束日期</p>}
      </Card>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 2xl:grid-cols-7">
        <KpiCard label="貨物總數" value={a.total} icon={<Scale className="h-5 w-5" />} />
        <KpiCard label="配送完成率" value={fmtPct(a.completionRate)} sub="送達 ÷（送達＋失敗）" tone="green" icon={<Scale className="h-5 w-5" />} />
        <KpiCard label="準時配送率" value={fmtPct(a.onTimeRate)} tone="green" icon={<Scale className="h-5 w-5" />} />
        <KpiCard label="平均配送時間" value={fmtMin(a.avgDeliveryMin)} tone="slate" icon={<Scale className="h-5 w-5" />} />
        <KpiCard label="配送異常率" value={fmtPct(a.exceptionRate)} sub={`${a.exceptionCount} 件異常`} tone="red" icon={<Scale className="h-5 w-5" />} />
        <KpiCard label="平均異常處理時間" value={fmtMin(a.avgHandleMin)} tone="amber" icon={<Scale className="h-5 w-5" />} />
        <KpiCard label="預估運輸成本" value={fmtNTD(a.totalCost)} sub={`每件約 ${fmtNTD(a.costPerShipment)}`} tone="purple" icon={<Scale className="h-5 w-5" />} />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="配送量" className="xl:col-span-2" actions={<>
          <Tabs value={gran} onChange={setGran} items={[{ value: 'day', label: '每日' }, { value: 'week', label: '每週' }, { value: 'month', label: '每月' }]} />
          <Tabs value={chart} onChange={setChart} items={[{ value: 'bar', label: '長條圖' }, { value: 'line', label: '折線圖' }]} />
        </>}>
          {vol.length === 0 ? <Empty title="此期間沒有資料" /> : (
            <div className="h-72">
              <ResponsiveContainer>
                {chart === 'bar' ? (
                  <BarChart data={vol} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid stroke={gridStroke(dark)} vertical={false} /><XAxis dataKey="label" {...axisProps(dark)} /><YAxis allowDecimals={false} {...axisProps(dark)} /><Tooltip {...tt} /><Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="件數" fill={series(0, dark)} radius={[4, 4, 0, 0]} maxBarSize={28} /><Bar dataKey="送達" fill={series(1, dark)} radius={[4, 4, 0, 0]} maxBarSize={28} />
                  </BarChart>
                ) : (
                  <LineChart data={vol} margin={{ top: 8, right: 16, left: -16, bottom: 0 }}>
                    <CartesianGrid stroke={gridStroke(dark)} vertical={false} /><XAxis dataKey="label" {...axisProps(dark)} /><YAxis allowDecimals={false} {...axisProps(dark)} /><Tooltip {...tt} cursor={{ stroke: '#94a3b8' }} /><Legend wrapperStyle={{ fontSize: 12 }} />
                    <Line dataKey="件數" stroke={series(0, dark)} strokeWidth={2} dot={{ r: 4 }} /><Line dataKey="送達" stroke={series(1, dark)} strokeWidth={2} dot={{ r: 4 }} />
                  </LineChart>
                )}
              </ResponsiveContainer>
            </div>
          )}
        </Card>
        <Card title="各配送區域貨量" subtitle="期間內建立之貨物（不受區域篩選影響）">
          <div className="h-72">
            <ResponsiveContainer>
              <BarChart data={regionData} layout="vertical" margin={{ top: 4, right: 16, left: 4, bottom: 0 }}>
                <CartesianGrid stroke={gridStroke(dark)} horizontal={false} /><XAxis type="number" allowDecimals={false} {...axisProps(dark)} /><YAxis type="category" dataKey="region" width={56} {...axisProps(dark)} /><Tooltip {...tt} />
                <Bar dataKey="件數" fill={series(0, dark)} radius={[0, 4, 4, 0]} maxBarSize={20} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="各司機配送績效" bodyClass="p-0 overflow-x-auto max-h-[420px]">
          <table className={tableCls}>
            <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800"><tr><Th>司機</Th><Th>指派</Th><Th>送達</Th><Th>失敗</Th><Th>準時率</Th><Th>平均配送</Th><Th>異常</Th></tr></thead>
            <tbody className="divide-y divide-slate-50 dark:divide-slate-800">
              {[...a.driverStats].sort((x, y) => y.delivered - x.delivered).map((d) => <tr key={d.id}><td className={tdCls}>{d.name}</td><td className={tdCls}>{d.assigned}</td><td className={tdCls}>{d.delivered}</td><td className={tdCls}>{d.failed}</td><td className={tdCls}>{d.delivered ? fmtPct(d.onTimeRate) : '—'}</td><td className={tdCls}>{d.avgMin ? fmtMin(d.avgMin) : '—'}</td><td className={tdCls}>{d.exceptions}</td></tr>)}
            </tbody>
          </table>
        </Card>
        <Card title="各車輛配送效率與成本" subtitle={`車輛使用率 ${fmtPct(a.vehicleUtil)}｜平均裝載率 ${fmtPct(a.avgLoadRate)}｜估算里程 ${fmtKm(a.totalKm)}`} bodyClass="p-0 overflow-x-auto max-h-[420px]">
          <table className={tableCls}>
            <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800"><tr><Th>車輛</Th><Th>類型</Th><Th>配送件數</Th><Th>估算里程</Th><Th>平均日裝載率</Th><Th>預估成本</Th></tr></thead>
            <tbody className="divide-y divide-slate-50 dark:divide-slate-800">
              {a.vehStats.map((v) => <tr key={v.id}><td className={tdCls}>{v.plate}</td><td className={tdCls}>{v.type}</td><td className={tdCls}>{v.deliveries}</td><td className={tdCls}>{fmtKm(v.km)}</td><td className={tdCls}>{fmtPct(v.avgLoadRate)}</td><td className={tdCls}>{fmtNTD(v.cost)}</td></tr>)}
            </tbody>
          </table>
        </Card>
      </div>
      <p className="text-[11px] text-slate-400">成本估算公式：Σ（車輛出勤日數 × 車種固定成本 ＋ 估算里程 × 每公里成本）；估算里程 = 物流中心至目的地距離 × 2（往返）。車種參數：{Object.entries(VEHICLE_SPECS).map(([k, v]) => `${k} 固定 NT$${v.fixedCost}／每公里 NT$${v.costPerKm}`).join('；')}。</p>

      <Comparison />
    </div>
  );
}

function Comparison() {
  const { state, now, run } = useStore();
  const pending = state.shipments.filter((s) => s.status === '待派單');
  const [source, setSource] = useState<'sample' | 'pending'>('sample');
  const [result, setResult] = useState<ReturnType<typeof compareMethods> | null>(null);
  const [usedCount, setUsedCount] = useState(0);
  const runIt = () => {
    const nowIso = now();
    const ships = source === 'pending' ? pending : comparisonSample(nowIso);
    if (!ships.length) return;
    setUsedCount(ships.length);
    setResult(compareMethods(state, ships, nowIso));
    run('執行調度方式比較', source === 'pending' ? '目前待派單' : '固定模擬樣本', (s) => s);
  };
  // 比較結果：相等時顯示「相同」，不得把相同結果標成任何一方較佳（QA-15）
  const cmp = (smart: number, manual: number, lowerIsBetter = false) => (smart === manual ? null : lowerIsBetter ? smart < manual : smart > manual);
  const rows = result ? [
    { k: '派單時間', m: fmtMin(result.manual.dispatchMinutes), s: fmtMin(result.smart.dispatchMinutes), better: cmp(result.smart.dispatchMinutes, result.manual.dispatchMinutes, true) },
    { k: '成功派單數量', m: `${result.manual.assigned} / ${result.manual.total}`, s: `${result.smart.assigned} / ${result.smart.total}`, better: cmp(result.smart.assigned, result.manual.assigned) },
    { k: '使用車輛數（越少越省）', m: `${result.manual.vehiclesUsed} 輛`, s: `${result.smart.vehiclesUsed} 輛`, better: cmp(result.smart.vehiclesUsed, result.manual.vehiclesUsed, true) },
    { k: '車輛平均裝載率', m: fmtPct(result.manual.avgLoadRate), s: fmtPct(result.smart.avgLoadRate), better: cmp(result.smart.avgLoadRate, result.manual.avgLoadRate) },
    { k: '預估配送距離', m: fmtKm(result.manual.distanceKm), s: fmtKm(result.smart.distanceKm), better: cmp(result.smart.distanceKm, result.manual.distanceKm, true) },
    { k: '預估配送成本', m: fmtNTD(result.manual.cost), s: fmtNTD(result.smart.cost), better: cmp(result.smart.cost, result.manual.cost, true) },
    { k: '預估準時送達率（相同出車時間）', m: fmtPct(result.manual.onTimeRate), s: fmtPct(result.smart.onTimeRate), better: cmp(result.smart.onTimeRate, result.manual.onTimeRate) },
    { k: '準時率（計入派單耗時，參考）', m: fmtPct(result.manual.onTimeRateWithDispatchDelay), s: fmtPct(result.smart.onTimeRateWithDispatchDelay), better: null },
  ] : [];
  return (
    <Card title="傳統人工調度 vs 智慧調度｜模擬比較" subtitle="兩種方法使用同一組貨物與同一組車隊快照，差異僅來自派單規則；結果為模擬估算，非實測企業成果"
      actions={<>
        <Select className="w-56" value={source} onChange={(e) => setSource(e.target.value as 'sample' | 'pending')} aria-label="比較資料來源">
          <option value="sample">固定模擬樣本（60 筆，種子 777）</option>
          <option value="pending" disabled={!pending.length}>目前待派單貨物（{pending.length} 筆）</option>
        </Select>
        <Button variant="primary" icon={<PlayCircle className="h-4 w-4" />} onClick={runIt}>執行比較</Button>
      </>}>
      {!result ? <Empty title="按「執行比較」開始模擬" hint="可選擇固定樣本（結果可重現）或目前待派單貨物" icon={<Scale className="mb-2 h-8 w-8 text-slate-300" />} /> : (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="overflow-x-auto">
            <p className="mb-2 text-xs text-slate-500">比較貨物 {usedCount} 筆｜涵蓋區域：{result.regions.join('、')}｜演算法實際運算 {result.computeMs.toFixed(1)} 毫秒</p>
            <table className={tableCls}>
              <thead><tr><Th>指標</Th><Th>傳統人工調度</Th><Th>智慧調度</Th><Th>比較</Th></tr></thead>
              <tbody className="divide-y divide-slate-50 dark:divide-slate-800">
                {rows.map((r) => <tr key={r.k}><td className={`${tdCls} font-medium`}>{r.k}</td><td className={tdCls}>{r.m}</td><td className={tdCls}>{r.s}</td><td className={tdCls}>{r.better === null ? <Badge tone="slate">相同／參考</Badge> : r.better ? <Badge tone="green">智慧較佳</Badge> : <Badge tone="amber">人工較佳</Badge>}</td></tr>)}
              </tbody>
            </table>
          </div>
          <div className="space-y-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            <Notice tone="slate" icon={<Info className="h-4 w-4 shrink-0" />}>
              <p className="font-semibold">模擬假設與計算方式</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                <li>人工調度：依建立時間先到先派，從車輛清單輪流尋找「服務區域相同、載重足夠、車況可用」的第一輛車；本區無車時與智慧調度一樣可改派鄰近區域車輛。不考慮優先級、期限與裝載效率。</li>
                <li>智慧調度：本系統五階段評分演算法（區域 35／距離 20／工作量 20／裝載 15／期限 10）。</li>
                <li>派單時間：人工每件 {ASSUMPTIONS.manualMinPerShipment} 分鐘；智慧＝演算法實測運算時間＋每件 {ASSUMPTIONS.smartReviewSecPerShipment} 秒人員確認。</li>
                <li>車隊快照：保留維修／停用與司機狀態，清除既有載重，兩方法起點相同。</li>
                <li>配送距離：每輛車以最近鄰居法排序停靠點（物流中心 → 各目的地 → 返回），道路距離＝直線距離 × 1.35。</li>
                <li>配送成本：Σ（車種固定成本 ＋ 里程 × 每公里成本）。</li>
                <li>準時率：兩種方法以「相同出車時間」（現在＋20 分鐘整備）計算，只反映派單結果差異；另列「計入派單耗時」版本作為參考。依車速與每站 8 分鐘卸貨推算到達時間；未派單者視為未準時。</li>
                <li>裝載率：已使用車輛之（載運重量 ÷ 最大載重）平均值。</li>
              </ul>
            </Notice>
            <p className="text-amber-700 dark:text-amber-400">提醒：專案目標（派單時間縮短 50%、裝載率提升 15% 等）為預期改善目標，本比較為模擬估算，不代表已驗證之實際營運成果。</p>
          </div>
        </div>
      )}
    </Card>
  );
}
