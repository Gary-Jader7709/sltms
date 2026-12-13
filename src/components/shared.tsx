import { useMemo, useState, type ReactNode } from 'react';
import { Eye, EyeOff, Sparkles, CheckCircle2, ChevronDown, ChevronUp, MapPin, Clock } from 'lucide-react';
import type { CargoType, Priority, RegionId, Shipment } from '../types';
import { CARGO_TYPES, PRIORITIES } from '../types';
import { REGIONS, REGION_MAP, regionName } from '../data/regions';
import { useStore } from '../services/store';
import { addShipment, assignShipment, currentEta, getDriver, getVehicle, updateShipment, validateShipmentInput, type ShipmentInput } from '../logic/ops';
import { evaluateCandidates, summarizeReason } from '../logic/dispatch';
import { fmtDateTime, fmtKg, fmtKm, fromLocalInput, maskAddress, maskName, maskPhone, toLocalInput } from '../utils/format';
import { Badge, Button, Field, Input, Modal, Notice, ProgressBar, Select, Textarea, cx } from './ui';

// ---------- 新增 / 編輯貨物表單 ----------
export function ShipmentFormModal({ open, onClose, editing, onCreated }: { open: boolean; onClose: () => void; editing?: Shipment; onCreated?: (id: string) => void }) {
  const { run, now } = useStore();
  const init = (): ShipmentInput & { dueLocal: string } => editing
    ? { ...editing, dueLocal: toLocalInput(editing.dueAt) }
    : { orderNo: `ORD-${String(Date.now()).slice(-6)}`, sender: '', recipient: '', address: '', phone: '', region: 'TPE', weightKg: 5, cargoType: '一般貨物', priority: '一般', dueAt: '', note: '', dueLocal: toLocalInput(new Date(Date.now() + 6 * 3600000).toISOString()) };
  const [f, setF] = useState(init);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [key, setKey] = useState(editing?.id ?? 'new');
  if ((editing?.id ?? 'new') !== key) { setKey(editing?.id ?? 'new'); setF(init()); setErrors({}); }
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  const submit = () => {
    const input: ShipmentInput = { ...f, weightKg: Number(f.weightKg), dueAt: f.dueLocal ? fromLocalInput(f.dueLocal) : '' };
    const errs = validateShipmentInput(input, now(), !!editing);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    if (editing) {
      const r = run('修改貨物', editing.id, (s) => updateShipment(s, editing.id, input, now()), `已更新貨物 ${editing.id}`);
      if (r.ok) onClose();
    } else {
      const r = run<string>('新增貨物', input.orderNo, (s) => addShipment(s, input, now()), (id) => `已新增貨物 ${id}，已加入待派單清單`);
      if (r.ok) { onCreated?.(r.result!); onClose(); setF(init()); }
    }
  };
  const fillSample = () => {
    const reg = REGIONS[Math.floor(Math.random() * REGIONS.length)];
    const d = reg.districts[0];
    setF((x) => ({ ...x, sender: '晨光選物商行', recipient: '林雅婷', phone: '0912-345-678', region: reg.id, address: `${reg.name}${d.name}民生路 88 號 5 樓`, weightKg: 12.5, priority: '優先' }));
  };

  return (
    <Modal open={open} onClose={onClose} title={editing ? `編輯貨物 ${editing.id}` : '新增貨物'} size="lg"
      footer={<>{!editing && <Button variant="ghost" onClick={fillSample} className="mr-auto">填入範例資料</Button>}<Button onClick={onClose}>取消</Button><Button variant="primary" onClick={submit}>{editing ? '儲存變更' : '建立貨物'}</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="訂單編號" required error={errors.orderNo}><Input value={f.orderNo} onChange={(e) => set('orderNo', e.target.value)} /></Field>
        <Field label="寄件人" required error={errors.sender}><Input value={f.sender} onChange={(e) => set('sender', e.target.value)} placeholder="例：晨光選物商行" /></Field>
        <Field label="收件人" required error={errors.recipient}><Input value={f.recipient} onChange={(e) => set('recipient', e.target.value)} /></Field>
        <Field label="聯絡電話" required error={errors.phone} hint="例：0912-345-678"><Input value={f.phone} onChange={(e) => set('phone', e.target.value)} inputMode="tel" /></Field>
        <Field label="配送區域" required error={errors.region}>
          <Select value={f.region} onChange={(e) => set('region', e.target.value as RegionId)} disabled={!!editing && !!editing.vehicleId}>
            {REGIONS.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
        </Field>
        <Field label="收件地址" required error={errors.address}><Input value={f.address} onChange={(e) => set('address', e.target.value)} placeholder={`${REGION_MAP[f.region].name}○○區○○路 1 號`} /></Field>
        <Field label="貨物重量（公斤）" required error={errors.weightKg}><Input type="number" min={0.1} step={0.1} value={f.weightKg} onChange={(e) => set('weightKg', e.target.value as unknown as number)} /></Field>
        <Field label="貨物類型"><Select value={f.cargoType} onChange={(e) => set('cargoType', e.target.value as CargoType)}>{CARGO_TYPES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
        <Field label="配送優先級"><Select value={f.priority} onChange={(e) => set('priority', e.target.value as Priority)}>{PRIORITIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
        <Field label="預計送達時間（臺北時間）" required error={errors.dueAt}><Input type="datetime-local" value={f.dueLocal} onChange={(e) => set('dueLocal', e.target.value)} /></Field>
        <div className="sm:col-span-2"><Field label="備註" error={errors.note}><Textarea rows={2} value={f.note} onChange={(e) => set('note', e.target.value)} maxLength={200} /></Field></div>
      </div>
    </Modal>
  );
}

// ---------- 貨物詳細資訊 ----------
export function ShipmentDetailModal({ shipment, onClose }: { shipment?: Shipment; onClose: () => void }) {
  const { state, revealPII, role, now } = useStore();
  const [show, setShow] = useState(false);
  if (!shipment) return null;
  const s = state.shipments.find((x) => x.id === shipment.id) ?? shipment;
  const v = getVehicle(state, s.vehicleId);
  const d = getDriver(state, s.driverId);
  const canReveal = role !== '配送司機';
  const eta = currentEta(state, s, now());
  const rows: [string, ReactNode][] = [
    ['貨物編號', <span className="font-mono">{s.id}</span>], ['訂單編號', s.orderNo], ['寄件人', s.sender],
    ['收件人', show ? s.recipient : maskName(s.recipient)], ['聯絡電話', show ? s.phone : maskPhone(s.phone)], ['收件地址', show ? s.address : maskAddress(s.address)],
    ['配送區域', regionName(s.region)], ['貨物重量', fmtKg(s.weightKg)], ['貨物類型', s.cargoType], ['配送優先級', <Badge>{s.priority}</Badge>],
    ['建立時間', fmtDateTime(s.createdAt)], ['預計送達時間', fmtDateTime(s.dueAt)], ['目前預估送達', eta ? fmtDateTime(eta) : '—'], ['實際送達時間', fmtDateTime(s.deliveredAt)],
    ['配送狀態', <Badge>{s.status}</Badge>], ['指派車輛', v ? `${v.plate}（${v.type}）` : '—'], ['指派司機', d?.name ?? '—'], ['預估距離', fmtKm(s.distanceKm)], ['備註', s.note || '—'],
  ];
  return (
    <Modal open onClose={onClose} title={`貨物詳細資訊｜${s.id}`} size="lg"
      footer={<><Button onClick={() => { window.location.hash = `#/tracking?id=${s.id}`; onClose(); }} icon={<MapPin className="h-4 w-4" />}>配送追蹤</Button><Button variant="primary" onClick={onClose}>關閉</Button></>}>
      <div className="mb-3 flex items-center justify-between">
        <Notice tone="slate">個人資料預設遮罩顯示；檢視完整資料將記錄於操作紀錄。</Notice>
        {canReveal && <Button size="sm" variant="ghost" icon={show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />} onClick={() => { if (!show) revealPII(s.id); setShow(!show); }}>{show ? '隱藏' : '顯示完整資料'}</Button>}
      </div>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        {rows.map(([k, val]) => <div key={k} className="flex gap-2 border-b border-slate-50 py-1 dark:border-slate-800"><dt className="w-28 shrink-0 text-slate-500">{k}</dt><dd className="min-w-0 break-words text-slate-800 dark:text-slate-200">{val}</dd></div>)}
      </dl>
      <h4 className="mb-2 mt-5 text-sm font-semibold">配送時間軸</h4>
      <Timeline shipment={s} />
    </Modal>
  );
}

export function Timeline({ shipment }: { shipment: Shipment }) {
  return (
    <ol className="relative ml-2 border-l border-slate-200 dark:border-slate-700">
      {[...shipment.timeline].reverse().map((t, i) => (
        <li key={i} className="mb-3 ml-4">
          <span className={cx('absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full', i === 0 ? 'bg-brand-600 ring-4 ring-brand-100 dark:ring-brand-900' : 'bg-slate-300 dark:bg-slate-600')} />
          <div className="flex flex-wrap items-center gap-2"><Badge>{t.status}</Badge><span className="text-xs text-slate-400"><Clock className="mr-0.5 inline h-3 w-3" />{fmtDateTime(t.time)}</span></div>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">{t.note}</p>
        </li>
      ))}
    </ol>
  );
}

// ---------- 智慧推薦面板（第三、四、五階段） ----------
export function RecommendPanel({ shipmentId, onDone }: { shipmentId: string; onDone?: () => void }) {
  const { state, run, now } = useStore();
  const s = state.shipments.find((x) => x.id === shipmentId);
  const [showExcluded, setShowExcluded] = useState(false);
  const [manualV, setManualV] = useState('');
  const nowIso = useMemo(() => now(), [state, now]); // 資料變動時重新計算
  const ev = useMemo(() => (s ? evaluateCandidates(state, s, nowIso) : null), [state, s, nowIso]);
  if (!s || !ev) return <Notice tone="amber">找不到貨物 {shipmentId}</Notice>;
  if (s.status !== '待派單') return <Notice tone="green" icon={<CheckCircle2 className="h-4 w-4" />}>貨物 {s.id} 目前狀態為「{s.status}」{s.vehicleId && `，已指派 ${getVehicle(state, s.vehicleId)?.plate}`}。</Notice>;
  const confirm = (vid: string, mode: '智慧推薦' | '手動', reason: string, score?: number) => {
    const r = run('確認派單', `${s.id} → ${vid}`, (st) => assignShipment(st, s.id, vid, now(), mode, reason, score), `派單成功：${s.id} 已指派 ${getVehicle(state, vid)?.plate}`);
    if (r.ok) onDone?.();
  };
  const best = ev.candidates[0];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-mono font-medium">{s.id}</span><Badge>{s.priority}</Badge><span className="text-slate-500">{regionName(s.region)}｜{fmtKg(s.weightKg)}｜{s.cargoType}｜期限 {fmtDateTime(s.dueAt)}</span>
      </div>
      {ev.candidates.length === 0 ? (
        <Notice tone="amber">目前沒有符合條件的車輛，貨物維持「待派單」。主要原因：{ev.excluded.length ? [...new Set(ev.excluded.flatMap((e) => e.reasons))].slice(0, 4).join('；') : '無車輛'}</Notice>
      ) : (
        <div className="space-y-2">
          {ev.candidates.slice(0, 4).map((c, i) => (
            <div key={c.vehicle.id} className={cx('rounded-lg border p-3', i === 0 ? 'border-brand-300 bg-brand-50/60 dark:border-brand-800 dark:bg-brand-950/40' : 'border-slate-200 dark:border-slate-800')}>
              <div className="flex flex-wrap items-center gap-2">
                {i === 0 && <Badge tone="blue"><Sparkles className="mr-1 h-3 w-3" />最佳推薦</Badge>}
                <span className="font-medium">{c.vehicle.plate}</span><span className="text-xs text-slate-500">{c.vehicle.type}｜司機 {c.driver.name}</span>
                <span className="ml-auto text-lg font-semibold tabular-nums text-brand-800 dark:text-brand-300">{c.score}<span className="text-xs font-normal text-slate-400"> / 100</span></span>
              </div>
              <div className="mt-2 grid grid-cols-5 gap-1 text-[10px] text-slate-500">
                {([['區域', c.breakdown.region, 35], ['距離', c.breakdown.distance, 20], ['工作量', c.breakdown.workload, 20], ['裝載', c.breakdown.capacity, 15], ['期限', c.breakdown.deadline, 10]] as const).map(([k, v, m]) => (
                  <div key={k}><div className="flex justify-between"><span>{k}</span><span className="tabular-nums">{v}/{m}</span></div><ProgressBar value={(v / m) * 100} tone="green" className="h-1.5" /></div>
                ))}
              </div>
              <ul className="mt-2 grid gap-x-4 text-xs text-slate-600 sm:grid-cols-2 dark:text-slate-300">{c.reasons.map((r) => <li key={r}>• {r}</li>)}</ul>
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-xs text-slate-500">預估送達 {fmtDateTime(c.etaIso)}｜裝載後剩餘 {fmtKg(c.remainingAfterKg)}</span>
                <Button size="sm" variant={i === 0 ? 'primary' : 'secondary'} onClick={() => confirm(c.vehicle.id, '智慧推薦', summarizeReason(c), c.score)}>確認派單</Button>
              </div>
            </div>
          ))}
          {ev.candidates.length > 4 && <p className="text-xs text-slate-500">另有 {ev.candidates.length - 4} 輛候選車輛分數較低。</p>}
        </div>
      )}
      <button onClick={() => setShowExcluded((x) => !x)} className="flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800">
        {showExcluded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}第一階段排除的車輛（{ev.excluded.length} 輛）
      </button>
      {showExcluded && (
        <ul className="max-h-48 space-y-1 overflow-y-auto rounded-lg bg-slate-50 p-2 text-xs dark:bg-slate-800/60">
          {ev.excluded.map((e) => <li key={e.vehicle.id}><span className="font-medium">{e.vehicle.plate}</span>（{e.vehicle.type}）：{e.reasons.join('；')}</li>)}
        </ul>
      )}
      <div className="flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
        <div className="min-w-[200px] flex-1">
          <Field label="手動派單（系統仍會檢查載重、車況與司機）">
            <Select value={manualV} onChange={(e) => setManualV(e.target.value)}>
              <option value="">選擇車輛…</option>
              {state.vehicles.map((v) => <option key={v.id} value={v.id}>{v.plate}｜{v.type}｜{v.status}{v.regions.map((r) => regionName(r)).join('/') ? `｜${v.regions.map((r) => regionName(r)).join('/')}` : ''}</option>)}
            </Select>
          </Field>
        </div>
        <Button disabled={!manualV} onClick={() => confirm(manualV, '手動', '人工指定')}>手動指派</Button>
      </div>
      {best && <p className="text-[11px] text-slate-400">評分權重：區域 35、距離 20、司機工作量 20、裝載效率 15、配送期限 10（詳見 README）。</p>}
    </div>
  );
}
