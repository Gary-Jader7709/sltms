import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  LayoutDashboard, Package, Route, Truck, MapPinned, AlertTriangle, BarChart3, PlayCircle, Database, Bell, Search, Sun, Moon, Menu, X,
  CheckCircle2, XCircle, Info, AlertCircle, UserCog, Smartphone,
} from 'lucide-react';
import { navigate, useStore, type PageKey } from '../../services/store';
import type { Role } from '../../types';
import { cx } from '../ui';
import { fmtDateTime } from '../../utils/format';

export const NAV: { key: PageKey; label: string; icon: typeof Package; roles: Role[] }[] = [
  { key: 'dashboard', label: '營運儀表板', icon: LayoutDashboard, roles: ['管理人員', '調度人員'] },
  { key: 'shipments', label: '貨物管理', icon: Package, roles: ['管理人員', '調度人員'] },
  { key: 'dispatch', label: '智慧配送調度', icon: Route, roles: ['管理人員', '調度人員'] },
  { key: 'fleet', label: '車隊與人員', icon: Truck, roles: ['管理人員', '調度人員'] },
  { key: 'tracking', label: '配送追蹤', icon: MapPinned, roles: ['管理人員', '調度人員'] },
  { key: 'exceptions', label: '異常與重新調度', icon: AlertTriangle, roles: ['管理人員', '調度人員'] },
  { key: 'analytics', label: '營運數據分析', icon: BarChart3, roles: ['管理人員'] },
  { key: 'driver', label: '司機工作台', icon: Smartphone, roles: ['配送司機'] },
  { key: 'demo', label: '展示模式', icon: PlayCircle, roles: ['管理人員', '調度人員', '配送司機'] },
  { key: 'data', label: '資料與系統', icon: Database, roles: ['管理人員'] },
];

function useClock() {
  const [t, setT] = useState(() => new Date());
  useEffect(() => { const i = setInterval(() => setT(new Date()), 1000); return () => clearInterval(i); }, []);
  return t;
}

export function Layout({ page, children, dark, setDark }: { page: PageKey; children: ReactNode; dark: boolean; setDark: (b: boolean) => void }) {
  const { role, setRole, state, toasts, dismissToast, setDriverIdentity, driverIdentity } = useStore();
  const [mobileOpen, setMobileOpen] = useState(false);
  const nav = NAV.filter((n) => n.roles.includes(role));

  const SidebarInner = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 px-4 py-4">
        <div className="rounded-lg bg-white/10 p-1.5"><Truck className="h-5 w-5 text-white" /></div>
        <div>
          <p className="text-sm font-semibold text-white">SLTMS</p>
          <p className="text-[11px] text-brand-200">智慧物流配送與調度管理</p>
        </div>
      </div>
      <nav className="flex-1 space-y-0.5 px-2">
        {nav.map((n) => (
          <a key={n.key} href={`#/${n.key}`} onClick={() => setMobileOpen(false)}
            className={cx('flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm', page === n.key ? 'bg-white/15 font-medium text-white' : 'text-brand-100 hover:bg-white/10 hover:text-white')}>
            <n.icon className="h-4 w-4" />{n.label}
          </a>
        ))}
      </nav>
      <div className="m-3 rounded-lg bg-white/5 p-3 text-[11px] leading-relaxed text-brand-200">
        <p className="mb-1 flex items-center gap-1 font-medium text-white"><UserCog className="h-3.5 w-3.5" />展示用角色切換</p>
        <select value={role} onChange={(e) => { const r = e.target.value as Role; setRole(r); navigate(r === '配送司機' ? 'driver' : 'dashboard'); }}
          className="mb-1 w-full rounded-md border-0 bg-white/10 px-2 py-1.5 text-xs text-white [&>option]:text-slate-800" aria-label="切換角色">
          {(['管理人員', '調度人員', '配送司機'] as Role[]).map((r) => <option key={r}>{r}</option>)}
        </select>
        {role === '配送司機' && (
          <select value={driverIdentity} onChange={(e) => setDriverIdentity(e.target.value)} className="mb-1 w-full rounded-md border-0 bg-white/10 px-2 py-1.5 text-xs text-white [&>option]:text-slate-800" aria-label="司機身分">
            {state.drivers.map((d) => <option key={d.id} value={d.id}>{d.id} {d.name}</option>)}
          </select>
        )}
        僅供功能展示，非正式身分驗證或權限控管。
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 dark:bg-slate-950 dark:text-slate-200">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 bg-brand-950 lg:block">{SidebarInner}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-[900] lg:hidden">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative h-full w-64 bg-brand-950">
            <button className="absolute right-2 top-3 rounded p-1 text-white" onClick={() => setMobileOpen(false)} aria-label="關閉選單"><X className="h-5 w-5" /></button>
            {SidebarInner}
          </aside>
        </div>
      )}
      <div className="lg:pl-60">
        <Topbar onMenu={() => setMobileOpen(true)} dark={dark} setDark={setDark} />
        <main className="mx-auto max-w-[1600px] p-4 sm:p-6">{children}</main>
      </div>
      <div className="fixed bottom-4 right-4 z-[1100] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2" aria-live="polite">
        {toasts.map((t) => {
          const Icon = { success: CheckCircle2, error: XCircle, info: Info, warning: AlertCircle }[t.kind];
          const tone = { success: 'border-emerald-200 text-emerald-800 dark:border-emerald-900 dark:text-emerald-300', error: 'border-red-200 text-red-800 dark:border-red-900 dark:text-red-300', info: 'border-blue-200 text-blue-800 dark:border-blue-900 dark:text-blue-300', warning: 'border-amber-200 text-amber-800 dark:border-amber-900 dark:text-amber-300' }[t.kind];
          return (
            <div key={t.id} className={cx('flex items-start gap-2 rounded-lg border bg-white px-3 py-2.5 text-sm shadow-lg dark:bg-slate-900', tone)}>
              <Icon className="mt-0.5 h-4 w-4 shrink-0" /><span className="flex-1">{t.text}</span>
              <button onClick={() => dismissToast(t.id)} className="opacity-60 hover:opacity-100" aria-label="關閉提示"><X className="h-4 w-4" /></button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Topbar({ onMenu, dark, setDark }: { onMenu: () => void; dark: boolean; setDark: (b: boolean) => void }) {
  const { state, run, role } = useStore();
  const clock = useClock();
  const [q, setQ] = useState('');
  const [openSearch, setOpenSearch] = useState(false);
  const [openNotif, setOpenNotif] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const unread = state.notifications.filter((n) => !n.read).length;
  const results = useMemo(() => {
    const k = q.trim().toLowerCase();
    if (k.length < 2) return [];
    return state.shipments.filter((s) => s.id.toLowerCase().includes(k) || s.orderNo.toLowerCase().includes(k)).slice(0, 8);
  }, [q, state.shipments]);

  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) { setOpenSearch(false); setOpenNotif(false); } };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  return (
    <header ref={ref} className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95 sm:px-6">
      <button className="rounded-md p-1.5 hover:bg-slate-100 lg:hidden dark:hover:bg-slate-800" onClick={onMenu} aria-label="開啟選單"><Menu className="h-5 w-5" /></button>
      {role !== '配送司機' && (
        <div className="relative max-w-md flex-1">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <input value={q} onChange={(e) => { setQ(e.target.value); setOpenSearch(true); }} onFocus={() => setOpenSearch(true)}
            onKeyDown={(e) => { if (e.key === 'Enter' && results[0]) { navigate('tracking', { id: results[0].id }); setOpenSearch(false); setQ(''); } }}
            placeholder="搜尋貨物編號或訂單編號…" className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-sm focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800" aria-label="全域搜尋" />
          {openSearch && q.trim().length >= 2 && (
            <div className="absolute left-0 right-0 top-11 rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
              {results.length === 0 ? <p className="px-3 py-2 text-xs text-slate-500">查無符合的貨物</p> : results.map((s) => (
                <button key={s.id} onClick={() => { navigate('tracking', { id: s.id }); setOpenSearch(false); setQ(''); }} className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800">
                  <span className="font-mono text-xs">{s.id}</span><span className="text-xs text-slate-500">{s.orderNo}｜{s.status}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="ml-auto flex items-center gap-1 sm:gap-2">
        <span className="hidden text-xs tabular-nums text-slate-500 md:inline" title="臺北時間 (UTC+8)">{fmtDateTime(clock.toISOString())}:{String(clock.getSeconds()).padStart(2, '0')}</span>
        <span className="hidden rounded-md bg-brand-50 px-2 py-1 text-xs font-medium text-brand-800 sm:inline dark:bg-brand-950 dark:text-brand-300">{role}</span>
        <button onClick={() => setDark(!dark)} className="rounded-md p-2 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="切換深淺色模式">{dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}</button>
        <div className="relative">
          <button onClick={() => setOpenNotif((o) => !o)} className="relative rounded-md p-2 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="通知">
            <Bell className="h-4 w-4" />
            {unread > 0 && <span className="absolute right-0.5 top-0.5 min-w-[16px] rounded-full bg-red-600 px-1 text-center text-[10px] font-semibold text-white">{unread > 99 ? '99+' : unread}</span>}
          </button>
          {openNotif && (
            <div className="absolute right-0 top-11 w-[min(360px,calc(100vw-2rem))] rounded-lg border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900">
              <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2 dark:border-slate-800">
                <span className="text-sm font-semibold">通知（{unread} 則未讀）</span>
                <button className="text-xs text-brand-700 hover:underline dark:text-brand-300" disabled={!unread}
                  onClick={() => run('通知全部標示已讀', '通知', (s) => ({ ...s, notifications: s.notifications.map((n) => ({ ...n, read: true })) }))}>全部已讀</button>
              </div>
              <div className="max-h-96 overflow-y-auto">
                {state.notifications.length === 0 ? <p className="p-4 text-center text-xs text-slate-500">目前沒有通知</p> : state.notifications.slice(0, 30).map((n) => (
                  <button key={n.id} onClick={() => {
                    run('閱讀通知', n.title, (s) => ({ ...s, notifications: s.notifications.map((x) => (x.id === n.id ? { ...x, read: true } : x)) }));
                    if (n.link) window.location.hash = n.link; setOpenNotif(false);
                  }} className={cx('block w-full border-b border-slate-50 px-3 py-2 text-left hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800', !n.read && 'bg-brand-50/50 dark:bg-brand-950/40')}>
                    <div className="flex items-center gap-1.5">
                      <span className={cx('h-2 w-2 rounded-full', { info: 'bg-blue-500', success: 'bg-emerald-500', warning: 'bg-amber-500', danger: 'bg-red-500' }[n.level])} />
                      <span className="text-xs font-medium">{n.title}</span>
                      <span className="ml-auto text-[10px] text-slate-400">{fmtDateTime(n.time)}</span>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">{n.message}</p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
