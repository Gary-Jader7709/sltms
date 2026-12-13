import { useMemo, useState } from 'react';
import { Plus, Download, Trash2, Pencil, Eye, Search, Route, FilterX } from 'lucide-react';
import { useStore, navigate } from '../services/store';
import type { Priority, RegionId, Shipment, ShipmentStatus } from '../types';
import { PRIORITIES, SHIPMENT_STATUSES } from '../types';
import { REGIONS, regionName } from '../data/regions';
import { deleteShipments, getDriver, getVehicle } from '../logic/ops';
import { Badge, Button, Card, ConfirmDialog, Empty, Input, PageHeader, Pagination, Select, Th, tableCls, tdCls } from '../components/ui';
import { ShipmentDetailModal, ShipmentFormModal } from '../components/shared';
import { dayKey, fmtDateTime, maskAddress, maskName, maskPhone } from '../utils/format';
import { downloadText, toCSV } from '../utils/csv';

type SortKey = 'id' | 'createdAt' | 'dueAt' | 'weightKg' | 'priority' | 'status';
const PR: Record<Priority, number> = { 緊急: 0, 優先: 1, 一般: 2 };

export default function Shipments() {
  const { state, run, role } = useStore();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<ShipmentStatus | ''>('');
  const [region, setRegion] = useState<RegionId | ''>('');
  const [priority, setPriority] = useState<Priority | ''>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'createdAt', dir: 'desc' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Shipment | undefined>();
  const [detail, setDetail] = useState<Shipment | undefined>();
  const [confirmDel, setConfirmDel] = useState<string[] | null>(null);

  const filtered = useMemo(() => {
    const k = q.trim().toLowerCase();
    const list = state.shipments.filter((s) =>
      (!k || s.id.toLowerCase().includes(k) || s.orderNo.toLowerCase().includes(k) || s.recipient.includes(k) || s.sender.toLowerCase().includes(k)) &&
      (!status || s.status === status) && (!region || s.region === region) && (!priority || s.priority === priority) &&
      (!from || dayKey(s.createdAt) >= from) && (!to || dayKey(s.createdAt) <= to));
    const dir = sort.dir === 'asc' ? 1 : -1;
    return list.sort((a, b) => {
      const va = sort.key === 'priority' ? PR[a.priority] : a[sort.key];
      const vb = sort.key === 'priority' ? PR[b.priority] : b[sort.key];
      return (va < vb ? -1 : va > vb ? 1 : 0) * dir;
    });
  }, [state.shipments, q, status, region, priority, from, to, sort]);

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const curPage = Math.min(page, pages);
  const rows = filtered.slice((curPage - 1) * pageSize, curPage * pageSize);
  const toggleSort = (key: SortKey) => setSort((s) => ({ key, dir: s.key === key && s.dir === 'desc' ? 'asc' : 'desc' }));
  const allOnPage = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const reset = () => { setQ(''); setStatus(''); setRegion(''); setPriority(''); setFrom(''); setTo(''); setPage(1); };

  const exportCSV = (list: Shipment[]) => {
    const headers = ['貨物編號', '訂單編號', '寄件人', '收件人', '收件地址', '聯絡電話', '配送區域', '重量(公斤)', '貨物類型', '優先級', '建立時間', '預計送達時間', '實際送達時間', '配送狀態', '指派車輛', '指派司機', '備註'];
    const data = list.map((s) => [s.id, s.orderNo, s.sender, maskName(s.recipient), maskAddress(s.address), maskPhone(s.phone), regionName(s.region), s.weightKg, s.cargoType, s.priority,
      fmtDateTime(s.createdAt), fmtDateTime(s.dueAt), s.deliveredAt ? fmtDateTime(s.deliveredAt) : '', s.status, getVehicle(state, s.vehicleId)?.plate ?? '', getDriver(state, s.driverId)?.name ?? '', s.note]);
    downloadText(`SLTMS_貨物清單_${dayKey(Date.now())}.csv`, toCSV(headers, data));
    run('匯出貨物 CSV', `${list.length} 筆`, (s) => s, `已匯出 ${list.length} 筆貨物（個資已遮罩）`);
  };

  return (
    <div>
      <PageHeader title="貨物管理" desc="新增、編輯、查詢與匯出貨物資料；新增貨物會自動進入待派單清單"
        actions={<>
          <Button icon={<Download className="h-4 w-4" />} onClick={() => exportCSV(filtered)} disabled={!filtered.length}>匯出 CSV（{filtered.length}）</Button>
          <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => { setEditing(undefined); setFormOpen(true); }}>新增貨物</Button>
        </>} />
      <Card bodyClass="p-0">
        <div className="grid gap-2 border-b border-slate-100 p-3 sm:grid-cols-2 lg:grid-cols-7 dark:border-slate-800">
          <div className="relative lg:col-span-2">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <Input className="pl-8" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="貨物編號／訂單／收寄件人" aria-label="搜尋貨物" />
          </div>
          <Select value={status} onChange={(e) => { setStatus(e.target.value as ShipmentStatus); setPage(1); }} aria-label="狀態篩選"><option value="">全部狀態</option>{SHIPMENT_STATUSES.map((s) => <option key={s}>{s}</option>)}</Select>
          <Select value={region} onChange={(e) => { setRegion(e.target.value as RegionId); setPage(1); }} aria-label="區域篩選"><option value="">全部區域</option>{REGIONS.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>
          <Select value={priority} onChange={(e) => { setPriority(e.target.value as Priority); setPage(1); }} aria-label="優先級篩選"><option value="">全部優先級</option>{PRIORITIES.map((p) => <option key={p}>{p}</option>)}</Select>
          <Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} aria-label="建立日期起" title="建立日期（起）" />
          <div className="flex min-w-0 gap-2"><Input className="min-w-0 flex-1" type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} aria-label="建立日期迄" title="建立日期（迄）" /><Button variant="ghost" onClick={reset} title="清除篩選" aria-label="清除篩選"><FilterX className="h-4 w-4" /></Button></div>
        </div>
        {selected.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-brand-50/60 px-3 py-2 text-sm dark:border-slate-800 dark:bg-brand-950/40">
            <span>已選取 {selected.size} 筆</span>
            <Button size="sm" icon={<Download className="h-3.5 w-3.5" />} onClick={() => exportCSV(state.shipments.filter((s) => selected.has(s.id)))}>匯出選取</Button>
            <Button size="sm" icon={<Route className="h-3.5 w-3.5" />} onClick={() => navigate('dispatch', { ids: [...selected].join(',') })}>送往批次派單</Button>
            {role === '管理人員' && <Button size="sm" variant="danger" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setConfirmDel([...selected])}>刪除選取</Button>}
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>取消選取</Button>
          </div>
        )}
        <div className="overflow-x-auto">
          {rows.length === 0 ? <Empty title="查無符合條件的貨物" hint="請調整搜尋或篩選條件" /> : (
            <table className={tableCls}>
              <thead className="bg-slate-50 dark:bg-slate-800/50">
                <tr>
                  <th className="w-8 px-3"><input type="checkbox" checked={allOnPage} aria-label="全選本頁" onChange={() => setSelected((s) => { const n = new Set(s); rows.forEach((r) => (allOnPage ? n.delete(r.id) : n.add(r.id))); return n; })} /></th>
                  <Th onClick={() => toggleSort('id')} active={sort.key === 'id'} dir={sort.dir}>貨物編號</Th>
                  <Th>收件人</Th><Th>配送區域</Th>
                  <Th onClick={() => toggleSort('weightKg')} active={sort.key === 'weightKg'} dir={sort.dir}>重量</Th>
                  <Th onClick={() => toggleSort('priority')} active={sort.key === 'priority'} dir={sort.dir}>優先級</Th>
                  <Th onClick={() => toggleSort('status')} active={sort.key === 'status'} dir={sort.dir}>狀態</Th>
                  <Th>車輛／司機</Th>
                  <Th onClick={() => toggleSort('createdAt')} active={sort.key === 'createdAt'} dir={sort.dir}>建立時間</Th>
                  <Th onClick={() => toggleSort('dueAt')} active={sort.key === 'dueAt'} dir={sort.dir}>預計送達</Th>
                  <Th className="text-right">操作</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50 dark:divide-slate-800">
                {rows.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-3"><input type="checkbox" checked={selected.has(s.id)} aria-label={`選取 ${s.id}`} onChange={() => setSelected((x) => { const n = new Set(x); n.has(s.id) ? n.delete(s.id) : n.add(s.id); return n; })} /></td>
                    <td className={tdCls}><button className="font-mono text-xs text-brand-700 hover:underline dark:text-brand-300" onClick={() => setDetail(s)}>{s.id}</button><div className="text-[11px] text-slate-400">{s.orderNo}</div></td>
                    <td className={tdCls}>{maskName(s.recipient)}<div className="text-[11px] text-slate-400">{maskPhone(s.phone)}</div></td>
                    <td className={tdCls}>{regionName(s.region)}</td>
                    <td className={`${tdCls} tabular-nums`}>{s.weightKg} 公斤</td>
                    <td className={tdCls}><Badge>{s.priority}</Badge></td>
                    <td className={tdCls}><Badge>{s.status}</Badge></td>
                    <td className={tdCls}>{getVehicle(state, s.vehicleId)?.plate ?? '—'}<div className="text-[11px] text-slate-400">{getDriver(state, s.driverId)?.name ?? ''}</div></td>
                    <td className={`${tdCls} text-xs`}>{fmtDateTime(s.createdAt)}</td>
                    <td className={`${tdCls} text-xs`}>{fmtDateTime(s.dueAt)}</td>
                    <td className={`${tdCls} text-right`}>
                      <div className="inline-flex gap-1">
                        <Button size="sm" variant="ghost" onClick={() => setDetail(s)} aria-label="查看"><Eye className="h-4 w-4" /></Button>
                        <Button size="sm" variant="ghost" disabled={s.status === '已送達'} onClick={() => { setEditing(s); setFormOpen(true); }} aria-label="編輯"><Pencil className="h-4 w-4" /></Button>
                        {s.status === '待派單' && <Button size="sm" variant="ghost" onClick={() => navigate('dispatch', { id: s.id })} aria-label="派單"><Route className="h-4 w-4" /></Button>}
                        {role === '管理人員' && <Button size="sm" variant="ghost" onClick={() => setConfirmDel([s.id])} aria-label="刪除"><Trash2 className="h-4 w-4 text-red-500" /></Button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 p-3 dark:border-slate-800">
          <Select className="w-28" value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }} aria-label="每頁筆數">{[10, 15, 30, 50].map((n) => <option key={n} value={n}>每頁 {n} 筆</option>)}</Select>
          <div className="flex-1"><Pagination page={curPage} pageSize={pageSize} total={filtered.length} onPage={setPage} /></div>
        </div>
      </Card>
      <ShipmentFormModal open={formOpen} onClose={() => setFormOpen(false)} editing={editing} />
      <ShipmentDetailModal shipment={detail} onClose={() => setDetail(undefined)} />
      <ConfirmDialog open={!!confirmDel} title="確認刪除貨物" danger confirmText="刪除" onClose={() => setConfirmDel(null)}
        message={<>確定要刪除 {confirmDel?.length} 筆貨物嗎？此操作無法復原。配送中的貨物不可刪除。</>}
        onConfirm={() => { const ids = confirmDel!; const r = run('刪除貨物', ids.join('、'), (s) => deleteShipments(s, ids), `已刪除 ${ids.length} 筆貨物`); if (r.ok) setSelected(new Set()); }} />
    </div>
  );
}
