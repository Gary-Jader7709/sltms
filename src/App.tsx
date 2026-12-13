import { useEffect, useState } from 'react';
import { ShieldOff } from 'lucide-react';
import { StoreProvider, useRoute, useStore, navigate } from './services/store';
import { Layout, NAV } from './components/layout/Layout';
import { DarkCtx } from './components/charts';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Button, Empty } from './components/ui';
import Dashboard from './pages/Dashboard';
import Shipments from './pages/Shipments';
import Dispatch from './pages/Dispatch';
import Fleet from './pages/Fleet';
import Tracking from './pages/Tracking';
import Exceptions from './pages/Exceptions';
import Analytics from './pages/Analytics';
import Demo from './pages/Demo';
import DataPage from './pages/DataPage';
import DriverPage from './pages/DriverPage';

function Router({ dark, setDark }: { dark: boolean; setDark: (b: boolean) => void }) {
  const { page, params } = useRoute();
  const { role } = useStore();
  const nav = NAV.find((n) => n.key === page);
  const allowed = nav ? nav.roles.includes(role) : false;
  useEffect(() => { window.scrollTo(0, 0); }, [page]);
  let content;
  if (!nav) content = <Empty title="找不到頁面" hint={<Button className="mt-2" onClick={() => navigate('dashboard')}>回到儀表板</Button>} />;
  else if (!allowed) content = <Empty icon={<ShieldOff className="mb-2 h-8 w-8 text-slate-300" />} title={`目前角色「${role}」無法使用此功能`} hint="此為展示用角色切換，請於左側選單切換角色（非正式權限控管）" />;
  else content = {
    dashboard: <Dashboard />, shipments: <Shipments />, dispatch: <Dispatch params={params} />, fleet: <Fleet />, tracking: <Tracking params={params} />,
    exceptions: <Exceptions params={params} />, analytics: <Analytics />, demo: <Demo />, data: <DataPage />, driver: <DriverPage />,
  }[page];
  return <Layout page={page} dark={dark} setDark={setDark}>{content}</Layout>;
}

export default function App() {
  const [dark, setDark] = useState(() => { try { return localStorage.getItem('sltms:theme') === 'dark'; } catch { return false; } });
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try { localStorage.setItem('sltms:theme', dark ? 'dark' : 'light'); } catch { /* ignore */ }
  }, [dark]);
  return (
    <DarkCtx.Provider value={dark}>
      <ErrorBoundary><StoreProvider><Router dark={dark} setDark={setDark} /></StoreProvider></ErrorBoundary>
    </DarkCtx.Provider>
  );
}
