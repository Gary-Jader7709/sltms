import { useState } from 'react';
import type { ExceptionType, Severity } from '../types';
import { EXCEPTION_TYPES, SEVERITIES } from '../types';
import { useStore } from '../services/store';
import { isActive, reportException } from '../logic/ops';
import { Button, Field, Modal, Notice, Select, Textarea } from './ui';

/** 異常回報表單：可指定預設貨物或車輛；車輛故障會觸發自動改派流程 */
export function ReportExceptionModal({ open, onClose, shipmentId, vehicleId, defaultType, onCreated, lockTarget }: {
  open: boolean; onClose: () => void; shipmentId?: string; vehicleId?: string; defaultType?: ExceptionType; onCreated?: (id: string) => void; lockTarget?: boolean;
}) {
  const { state, run, now } = useStore();
  const [type, setType] = useState<ExceptionType>(defaultType ?? (vehicleId && !shipmentId ? '車輛故障' : '收件人不在'));
  const [severity, setSeverity] = useState<Severity>(defaultType === '車輛故障' ? '高' : '中');
  const [desc, setDesc] = useState('');
  const [sid, setSid] = useState(shipmentId ?? '');
  const [vid, setVid] = useState(vehicleId ?? state.shipments.find((s) => s.id === shipmentId)?.vehicleId ?? '');
  const active = state.shipments.filter(isActive);
  const submit = () => {
    const r = run<string>('回報異常', type === '車輛故障' ? vid : sid, (s) => reportException(s, { type, severity, description: desc, shipmentIds: sid ? [sid] : [], vehicleId: vid || undefined }, now()),
      (id) => type === '車輛故障' ? `已建立 ${id}：車輛標記維修中，請確認改派` : `已建立異常事件 ${id}`);
    if (r.ok) { onCreated?.(r.result!); onClose(); setDesc(''); }
  };
  return (
    <Modal open={open} onClose={onClose} title="回報配送異常" footer={<><Button onClick={onClose}>取消</Button><Button variant="danger" onClick={submit}>送出回報</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="異常類型" required><Select value={type} onChange={(e) => setType(e.target.value as ExceptionType)}>{EXCEPTION_TYPES.map((t) => <option key={t}>{t}</option>)}</Select></Field>
        <Field label="嚴重程度"><Select value={severity} onChange={(e) => setSeverity(e.target.value as Severity)}>{SEVERITIES.map((t) => <option key={t}>{t}</option>)}</Select></Field>
        {type === '車輛故障' ? (
          <div className="sm:col-span-2">
            <Field label="故障車輛" required>
              <Select value={vid} onChange={(e) => setVid(e.target.value)} disabled={lockTarget && !!vehicleId}>
                <option value="">選擇車輛…</option>
                {state.vehicles.filter((v) => v.status !== '維修中' && v.status !== '停用').map((v) => <option key={v.id} value={v.id}>{v.plate}｜{v.type}｜{v.status}｜{active.filter((s) => s.vehicleId === v.id).length} 件任務</option>)}
              </Select>
            </Field>
            <Notice tone="amber">送出後系統將自動：標記車輛維修中 → 暫停該車未完成任務 → 產生通知 → 搜尋備援車輛；貨物須經「確認改派」後才會正式轉移。</Notice>
          </div>
        ) : (
          <div className="sm:col-span-2">
            <Field label="關聯貨物" required>
              <Select value={sid} onChange={(e) => setSid(e.target.value)} disabled={lockTarget && !!shipmentId}>
                <option value="">選擇進行中的貨物…</option>
                {active.map((s) => <option key={s.id} value={s.id}>{s.id}｜{s.status}</option>)}
              </Select>
            </Field>
          </div>
        )}
        <div className="sm:col-span-2"><Field label="異常說明" required={type !== '車輛故障'}><Textarea rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={200} placeholder="描述現場狀況" /></Field></div>
      </div>
    </Modal>
  );
}
