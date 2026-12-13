import { useMemo, useState } from 'react';
import { Plus, Pencil, Wrench, ListTodo, Link2, Search } from 'lucide-react';
import { useStore } from '../services/store';
import type { MaintenanceRecord, RegionId, Vehicle, VehicleType } from '../types';
import { VEHICLE_TYPES } from '../types';
import { REGIONS, VEHICLE_SPECS, regionName } from '../data/regions';
import { addDriver, addMaintenance, addVehicle, bindDriver, driverTasks, getDriver, getVehicle, setDriverStatus, setVehicleStatus, updateDriver, updateVehicle, vehicleLoad, vehicleShipments, type VehicleInput } from '../logic/ops';
import { Badge, Button, Card, Empty, Field, Input, Modal, Notice, PageHeader, ProgressBar, Select, Tabs, Th, cx, tableCls, tdCls } from '../components/ui';
import { fmtDate, fmtNTD, fmtPct, fmtTime, maskPhone } from '../utils/format';

export default function Fleet() {
  const { state, run } = useStore();
  const [tab, setTab] = useState<'vehicles' | 'drivers'>('vehicles');
  const [q, setQ] = useState('');
  const [vForm, setVForm] = useState<{ open: boolean; editing?: Vehicle }>({ open: false });
  const [maint, setMaint] = useState<Vehicle | null>(null);
  const [taskV, setTaskV] = useState<Vehicle | null>(null);
  const [bindV, setBindV] = useState<Vehicle | null>(null);
  const [dForm, setDForm] = useState<{ open: boolean; id?: string }>({ open: false });

  const vehicles = useMemo(() => state.vehicles.filter((v) => !q || v.plate.toLowerCase().includes(q.toLowerCase()) || v.id.toLowerCase().includes(q.toLowerCase()) || v.type.includes(q)), [state.vehicles, q]);
  const drivers = useMemo(() => state.drivers.filter((d) => !q || d.name.includes(q) || d.id.toLowerCase().includes(q.toLowerCase())), [state.drivers, q]);

  return (
    <div className="space-y-4">
      <PageHeader title="車隊與人員管理" desc="車輛載重、狀態與司機任務即時與調度模組同步"
        actions={tab === 'vehicles'
          ? <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setVForm({ open: true })}>新增車輛</Button>
          : <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setDForm({ open: true })}>新增司機</Button>} />
      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={tab} onChange={setTab} items={[{ value: 'vehicles', label: `車輛（${state.vehicles.length}）` }, { value: 'drivers', label: `司機（${state.drivers.length}）` }]} />
        <div className="relative w-64"><Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" /><Input className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tab === 'vehicles' ? '搜尋車牌、編號、車型' : '搜尋姓名或編號'} aria-label="搜尋" /></div>
      </div>

      {tab === 'vehicles' ? (
        <Card bodyClass="p-0 overflow-x-auto">
          {vehicles.length === 0 ? <Empty /> : (
            <table className={tableCls}>
              <thead className="bg-slate-50 dark:bg-slate-800/50"><tr><Th>車輛編號</Th><Th>車牌</Th><Th>類型</Th><Th>載重（目前／最大）</Th><Th>剩餘載重</Th><Th>服務區域</Th><Th>指派司機</Th><Th>狀態</Th><Th>累積配送</Th><Th className="text-right">操作</Th></tr></thead>
              <tbody className="divide-y divide-slate-50 dark:divide-slate-800">
                {vehicles.map((v) => {
                  const load = vehicleLoad(state, v.id);
                  const d = getDriver(state, v.driverId);
                  return (
                    <tr key={v.id}>
                      <td className={tdCls}>{v.id}</td>
                      <td className={`${tdCls} font-medium`}>{v.plate}</td>
                      <td className={tdCls}>{v.type}</td>
                      <td className={`${tdCls} min-w-[160px]`}><div className="text-xs tabular-nums">{Math.round(load * 10) / 10} / {v.maxLoadKg} 公斤</div><ProgressBar value={(load / v.maxLoadKg) * 100} className="mt-1" /></td>
                      <td className={`${tdCls} tabular-nums`}>{Math.round((v.maxLoadKg - load) * 10) / 10} 公斤</td>
                      <td className={`${tdCls} text-xs`}>{v.regions.map(regionName).join('、')}</td>
                      <td className={tdCls}>{d?.name ?? <span className="text-slate-400">未指派</span>}</td>
                      <td className={tdCls}>
                        <Select className="w-24 py-1 text-xs" value={v.status === '配送中' ? '可用' : v.status} aria-label={`${v.plate} 狀態`}
                          onChange={(e) => run('調整車輛狀態', `${v.plate} → ${e.target.value}`, (s) => setVehicleStatus(s, v.id, e.target.value as '可用' | '維修中' | '停用'), `${v.plate} 已設為${e.target.value}`)}>
                          <option value="可用">{v.status === '配送中' ? '配送中' : '可用'}</option><option>維修中</option><option>停用</option>
                        </Select>
                      </td>
                      <td className={`${tdCls} tabular-nums`}>{v.deliveriesCount}</td>
                      <td className={`${tdCls} text-right`}>
                        <div className="inline-flex gap-1">
                          <Button size="sm" variant="ghost" title="編輯" aria-label="編輯" onClick={() => setVForm({ open: true, editing: v })}><Pencil className="h-4 w-4" /></Button>
                          <Button size="sm" variant="ghost" title="綁定司機" aria-label="綁定司機" onClick={() => setBindV(v)}><Link2 className="h-4 w-4" /></Button>
                          <Button size="sm" variant="ghost" title="維修保養紀錄" aria-label="維修保養紀錄" onClick={() => setMaint(v)}><Wrench className="h-4 w-4" /></Button>
                          <Button size="sm" variant="ghost" title="任務檢視" aria-label="任務檢視" onClick={() => setTaskV(v)}><ListTodo className="h-4 w-4" /><span className="text-xs">{vehicleShipments(state, v.id).length}</span></Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>
      ) : (
        <Card bodyClass="p-0 overflow-x-auto">
          {drivers.length === 0 ? <Empty /> : (
            <table className={tableCls}>
              <thead className="bg-slate-50 dark:bg-slate-800/50"><tr><Th>司機編號</Th><Th>姓名</Th><Th>聯絡方式</Th><Th>工作狀態</Th><Th>駕駛車輛</Th><Th>目前任務</Th><Th>已完成配送</Th><Th>準時配送率</Th><Th className="text-right">操作</Th></tr></thead>
              <tbody className="divide-y divide-slate-50 dark:divide-slate-800">
                {drivers.map((d) => {
                  const t = driverTasks(state, d.id);
                  return (
                    <tr key={d.id}>
                      <td className={tdCls}>{d.id}</td>
                      <td className={`${tdCls} font-medium`}>{d.name}</td>
                      <td className={tdCls}>{maskPhone(d.phone)}</td>
                      <td className={tdCls}><Badge>{d.status}</Badge></td>
                      <td className={tdCls}>{getVehicle(state, d.vehicleId)?.plate ?? <span className="text-slate-400">備援（未綁定）</span>}</td>
                      <td className={`${tdCls} text-xs`}>{t.length ? `${t.length} 件：${t.slice(0, 2).map((x) => x.id.slice(-4)).join('、')}${t.length > 2 ? '…' : ''}` : '—'}</td>
                      <td className={`${tdCls} tabular-nums`}>{d.completedCount}</td>
                      <td className={`${tdCls} tabular-nums`}>{d.completedCount ? fmtPct((d.onTimeCount / d.completedCount) * 100) : '—'}</td>
                      <td className={`${tdCls} text-right`}>
                        <div className="inline-flex items-center gap-1">
                          <Select className="w-24 py-1 text-xs" value={d.status === '配送中' ? '待命' : d.status} aria-label={`${d.name} 狀態`}
                            onChange={(e) => run('調整司機狀態', `${d.name} → ${e.target.value}`, (s) => setDriverStatus(s, d.id, e.target.value as '待命' | '休假' | '下班'), `${d.name} 已設為${e.target.value}`)}>
                            <option value="待命">{d.status === '配送中' ? '配送中' : '待命'}</option><option>休假</option><option>下班</option>
                          </Select>
                          <Button size="sm" variant="ghost" aria-label="編輯" onClick={() => setDForm({ open: true, id: d.id })}><Pencil className="h-4 w-4" /></Button>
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

      <VehicleFormModal key={vForm.editing?.id ?? 'new'} open={vForm.open} editing={vForm.editing} onClose={() => setVForm({ open: false })} />
      <DriverFormModal key={dForm.id ?? 'newd'} open={dForm.open} id={dForm.id} onClose={() => setDForm({ open: false })} />
      {maint && <MaintenanceModal vehicleId={maint.id} onClose={() => setMaint(null)} />}
      {bindV && <BindModal vehicleId={bindV.id} onClose={() => setBindV(null)} />}
      <Modal open={!!taskV} onClose={() => setTaskV(null)} title={`任務檢視｜${taskV?.plate}`}>
        {taskV && (() => {
          const list = vehicleShipments(state, taskV.id);
          return list.length === 0 ? <Empty title="此車輛目前沒有任務" /> : (
            <table className={tableCls}><thead><tr><Th>貨物</Th><Th>區域</Th><Th>重量</Th><Th>狀態</Th><Th>期限</Th></tr></thead>
              <tbody>{list.map((s) => <tr key={s.id}><td className={tdCls}><a className="font-mono text-xs text-brand-700 hover:underline" href={`#/tracking?id=${s.id}`}>{s.id}</a></td><td className={tdCls}>{regionName(s.region)}</td><td className={tdCls}>{s.weightKg}</td><td className={tdCls}><Badge>{s.status}</Badge></td><td className={tdCls}>{fmtTime(s.dueAt)}</td></tr>)}</tbody></table>
          );
        })()}
      </Modal>
    </div>
  );
}

function VehicleFormModal({ open, editing, onClose }: { open: boolean; editing?: Vehicle; onClose: () => void }) {
  const { run } = useStore();
  const [f, setF] = useState<VehicleInput>(() => editing ? { plate: editing.plate, type: editing.type, maxLoadKg: editing.maxLoadKg, regions: editing.regions } : { plate: '', type: '小型貨車', maxLoadKg: VEHICLE_SPECS['小型貨車'].maxLoadKg, regions: ['TPE'] });
  const submit = () => {
    const input = { ...f, maxLoadKg: Number(f.maxLoadKg) };
    const r = editing
      ? run('修改車輛', editing.plate, (s) => updateVehicle(s, editing.id, input), '車輛資料已更新')
      : run<string>('新增車輛', input.plate, (s) => addVehicle(s, input), (id) => `已新增車輛 ${id}，請綁定司機後即可接受派單`);
    if (r.ok) onClose();
  };
  return (
    <Modal open={open} onClose={onClose} title={editing ? `編輯車輛 ${editing.plate}` : '新增車輛'} footer={<><Button onClick={onClose}>取消</Button><Button variant="primary" onClick={submit}>儲存</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="車牌號碼" required hint="例：KLA-1234（虛構）"><Input value={f.plate} onChange={(e) => setF({ ...f, plate: e.target.value.toUpperCase() })} /></Field>
        <Field label="車輛類型"><Select value={f.type} onChange={(e) => { const t = e.target.value as VehicleType; setF({ ...f, type: t, maxLoadKg: VEHICLE_SPECS[t].maxLoadKg }); }}>{VEHICLE_TYPES.map((t) => <option key={t}>{t}</option>)}</Select></Field>
        <Field label="最大載重（公斤）" required><Input type="number" min={1} value={f.maxLoadKg} onChange={(e) => setF({ ...f, maxLoadKg: e.target.value as unknown as number })} /></Field>
        <div className="sm:col-span-2">
          <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">服務區域（第一個勾選者為駐點）</span>
          <div className="flex flex-wrap gap-2">
            {REGIONS.map((r) => (
              <label key={r.id} className={cx('flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-xs', f.regions.includes(r.id) ? 'border-brand-400 bg-brand-50 dark:bg-brand-950' : 'border-slate-200 dark:border-slate-700')}>
                <input type="checkbox" checked={f.regions.includes(r.id)} onChange={() => setF({ ...f, regions: f.regions.includes(r.id) ? f.regions.filter((x) => x !== r.id) : [...f.regions, r.id as RegionId] })} />{r.name}
              </label>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}

function DriverFormModal({ open, id, onClose }: { open: boolean; id?: string; onClose: () => void }) {
  const { state, run } = useStore();
  const d = getDriver(state, id);
  const [f, setF] = useState({ name: d?.name ?? '', phone: d?.phone ?? '' });
  const submit = () => {
    const r = d ? run('修改司機', d.name, (s) => updateDriver(s, d.id, f), '司機資料已更新') : run<string>('新增司機', f.name, (s) => addDriver(s, f), (nid) => `已新增司機 ${nid}`);
    if (r.ok) onClose();
  };
  return (
    <Modal open={open} onClose={onClose} title={d ? `編輯司機 ${d.id}` : '新增司機'} size="sm" footer={<><Button onClick={onClose}>取消</Button><Button variant="primary" onClick={submit}>儲存</Button></>}>
      <div className="space-y-3">
        <Field label="姓名" required><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="手機" required hint="例：0912-345-678"><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function BindModal({ vehicleId, onClose }: { vehicleId: string; onClose: () => void }) {
  const { state, run } = useStore();
  const v = getVehicle(state, vehicleId)!;
  const [sel, setSel] = useState(v.driverId ?? '');
  return (
    <Modal open onClose={onClose} title={`綁定司機｜${v.plate}`} size="sm"
      footer={<><Button onClick={onClose}>取消</Button><Button variant="primary" onClick={() => { const r = run('綁定司機', `${v.plate} ↔ ${sel || '無'}`, (s) => bindDriver(s, v.id, sel || undefined), '司機綁定已更新'); if (r.ok) onClose(); }}>儲存</Button></>}>
      <Notice tone="slate">同一司機不得同時駕駛兩輛車；已綁定其他車輛的司機需先解除原綁定。</Notice>
      <Select className="mt-3" value={sel} onChange={(e) => setSel(e.target.value)} aria-label="選擇司機">
        <option value="">（不指派）</option>
        {state.drivers.map((d) => <option key={d.id} value={d.id}>{d.id} {d.name}｜{d.status}{d.vehicleId ? `｜已綁定 ${getVehicle(state, d.vehicleId)?.plate}` : '｜未綁定'}</option>)}
      </Select>
    </Modal>
  );
}

function MaintenanceModal({ vehicleId, onClose }: { vehicleId: string; onClose: () => void }) {
  const { state, run, now } = useStore();
  const v = getVehicle(state, vehicleId)!;
  const [f, setF] = useState<{ type: MaintenanceRecord['type']; description: string; costNTD: number }>({ type: '定期保養', description: '', costNTD: 0 });
  return (
    <Modal open onClose={onClose} title={`維修保養紀錄｜${v.plate}`} size="lg"
      footer={<>{v.status === '維修中' && <Button variant="success" onClick={() => run('完成維修', v.plate, (s) => setVehicleStatus(s, v.id, '可用'), `${v.plate} 維修完成，恢復可用`)}>完成維修並恢復可用</Button>}<Button variant="primary" onClick={onClose}>關閉</Button></>}>
      <div className="mb-4 grid gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-4 dark:bg-slate-800/50">
        <Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as MaintenanceRecord['type'] })} aria-label="類型">{(['定期保養', '故障維修', '輪胎更換', '其他'] as const).map((t) => <option key={t}>{t}</option>)}</Select>
        <Input className="sm:col-span-2" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="維修內容" aria-label="維修內容" />
        <div className="flex min-w-0 gap-2"><Input className="min-w-0 flex-1" type="number" min={0} value={f.costNTD} onChange={(e) => setF({ ...f, costNTD: Number(e.target.value) })} aria-label="費用" /><Button variant="primary" onClick={() => { const r = run('新增維修紀錄', v.plate, (s) => addMaintenance(s, v.id, { ...f, date: now(), done: true }), '已新增維修紀錄'); if (r.ok) setF({ ...f, description: '', costNTD: 0 }); }}>新增</Button></div>
      </div>
      {v.maintenance.length === 0 ? <Empty title="尚無紀錄" /> : (
        <table className={tableCls}><thead><tr><Th>日期</Th><Th>類型</Th><Th>內容</Th><Th>費用</Th><Th>狀態</Th></tr></thead>
          <tbody>{v.maintenance.map((m) => <tr key={m.id}><td className={tdCls}>{fmtDate(m.date)}</td><td className={tdCls}>{m.type}</td><td className={`${tdCls} whitespace-normal`}>{m.description}</td><td className={tdCls}>{fmtNTD(m.costNTD)}</td><td className={tdCls}><Badge tone={m.done ? 'green' : 'amber'}>{m.done ? '已完成' : '進行中'}</Badge></td></tr>)}</tbody></table>
      )}
    </Modal>
  );
}
