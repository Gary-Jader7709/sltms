import { useRef, useState } from 'react';
import { Download, Upload, RotateCcw, ShieldAlert, FileJson, History } from 'lucide-react';
import { useStore } from '../services/store';
import { MAX_IMPORT_BYTES, STORAGE_KEY, validateBackup } from '../services/storage';
import type { AppState } from '../types';
import { Badge, Button, Card, ConfirmDialog, Notice, PageHeader, Pagination, Th, tableCls, tdCls } from '../components/ui';
import { dayKey, fmtDateTime } from '../utils/format';
import { downloadText, toCSV } from '../utils/csv';

export default function DataPage() {
  const { state, replaceState, resetDemo, toast, run } = useStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [pending, setPending] = useState<AppState | null>(null);
  const [page, setPage] = useState(1);
  const size = (() => { try { return (localStorage.getItem(STORAGE_KEY)?.length ?? 0) * 2; } catch { return 0; } })();

  const exportJSON = () => {
    downloadText(`SLTMS_備份_${dayKey(Date.now())}.json`, JSON.stringify(state, null, 2), 'application/json');
    run('匯出 JSON 備份', '全系統資料', (s) => s, '已匯出完整 JSON 備份');
  };
  const onFile = async (f: File) => {
    if (f.size > MAX_IMPORT_BYTES) { toast('error', `匯入失敗：檔案超過 ${MAX_IMPORT_BYTES / 1024 / 1024} MB 上限`); if (fileRef.current) fileRef.current.value = ''; return; }
    try {
      const parsed = JSON.parse(await f.text());
      const err = validateBackup(parsed);
      if (err) { toast('error', `匯入失敗：${err}`); return; }
      setPending(parsed);
    } catch { toast('error', '匯入失敗：檔案不是有效的 JSON'); }
    if (fileRef.current) fileRef.current.value = '';
  };
  const logs = state.auditLogs;

  return (
    <div className="space-y-4">
      <PageHeader title="資料與系統" desc="資料備份、匯入、重置與操作紀錄" />
      <Notice tone="amber" icon={<ShieldAlert className="h-4 w-4 shrink-0" />}>
        本系統雛形使用瀏覽器 LocalStorage 儲存資料（目前約 {(size / 1024).toFixed(0)} KB）。LocalStorage 僅適合本次展示：資料僅存在此瀏覽器、未加密、無備援、無交易一致性，也不具備多使用者同步與後端權限控管能力。正式商用系統應改用後端 API 與資料庫（例如 PostgreSQL）並導入身分驗證。
      </Notice>
      <div className="grid gap-4 md:grid-cols-3">
        <Card title="匯出 JSON 備份"><p className="mb-3 text-xs text-slate-500">匯出包含貨物、車輛、司機、異常、通知、派單與操作紀錄的完整資料。</p><Button variant="primary" icon={<Download className="h-4 w-4" />} onClick={exportJSON}>下載備份</Button></Card>
        <Card title="匯入 JSON 備份"><p className="mb-3 text-xs text-slate-500">匯入前會驗證資料版本、欄位、編號唯一性、載重與司機綁定一致性。</p>
          <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
          <Button icon={<Upload className="h-4 w-4" />} onClick={() => fileRef.current?.click()}>選擇檔案</Button></Card>
        <Card title="重置展示資料"><p className="mb-3 text-xs text-slate-500">清除所有資料並重新產生初始模擬資料（30 日歷史、15 輛車、20 名司機）。</p><Button variant="danger" icon={<RotateCcw className="h-4 w-4" />} onClick={() => setConfirmReset(true)}>一鍵重置</Button></Card>
      </div>
      <Card title="資料概況">
        <div className="flex flex-wrap gap-2 text-sm">
          <Badge tone="blue">貨物 {state.shipments.length}</Badge><Badge tone="blue">車輛 {state.vehicles.length}</Badge><Badge tone="blue">司機 {state.drivers.length}</Badge>
          <Badge tone="blue">異常事件 {state.exceptions.length}</Badge><Badge tone="blue">派單紀錄 {state.dispatchLogs.length}</Badge><Badge tone="blue">通知 {state.notifications.length}</Badge><Badge tone="blue">操作紀錄 {state.auditLogs.length}</Badge>
          <Badge tone="slate">資料建立於 {fmtDateTime(state.seededAt)}</Badge>
        </div>
      </Card>
      <Card title={<span className="flex items-center gap-1"><History className="h-4 w-4" />操作紀錄</span>} subtitle="記錄角色、操作與對象（含檢視完整個資）" bodyClass="p-0"
        actions={<Button size="sm" icon={<Download className="h-3.5 w-3.5" />} disabled={!logs.length} onClick={() => downloadText(`SLTMS_操作紀錄_${dayKey(Date.now())}.csv`, toCSV(['時間', '角色', '操作', '對象'], logs.map((l) => [fmtDateTime(l.time), l.role, l.action, l.target])))}>匯出 CSV</Button>}>
        <div className="overflow-x-auto">
          {logs.length === 0 ? <p className="p-4 text-center text-xs text-slate-500">尚無操作紀錄</p> : (
            <table className={tableCls}>
              <thead className="bg-slate-50 dark:bg-slate-800/50"><tr><Th>時間</Th><Th>角色</Th><Th>操作</Th><Th>對象</Th></tr></thead>
              <tbody className="divide-y divide-slate-50 dark:divide-slate-800">{logs.slice((page - 1) * 15, page * 15).map((l) => <tr key={l.id}><td className={tdCls}>{fmtDateTime(l.time)}</td><td className={tdCls}><Badge>{l.role}</Badge></td><td className={tdCls}>{l.action}</td><td className={`${tdCls} max-w-[360px] truncate`}>{l.target}</td></tr>)}</tbody>
            </table>
          )}
        </div>
        {logs.length > 15 && <div className="border-t border-slate-100 p-3 dark:border-slate-800"><Pagination page={page} pageSize={15} total={logs.length} onPage={setPage} /></div>}
      </Card>
      <ConfirmDialog open={confirmReset} danger title="確認重置展示資料" confirmText="確認重置" onClose={() => setConfirmReset(false)}
        message="此操作會清除所有目前資料並重新產生初始展示資料，無法復原。建議先匯出 JSON 備份。" onConfirm={resetDemo} />
      <ConfirmDialog open={!!pending} title="確認匯入備份" confirmText="匯入並覆蓋" onClose={() => setPending(null)}
        message={pending && <div className="space-y-1"><p className="flex items-center gap-1"><FileJson className="h-4 w-4" />驗證通過：貨物 {pending.shipments.length}、車輛 {pending.vehicles.length}、司機 {pending.drivers.length}、異常 {pending.exceptions.length}。</p><p>匯入後將覆蓋目前所有資料。</p></div>}
        onConfirm={() => { replaceState(pending!, '匯入 JSON 備份'); toast('success', '備份已匯入'); }} />
    </div>
  );
}
