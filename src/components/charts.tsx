import { createContext, useContext } from 'react';
// 圖表共用設定：類別色依固定順序指派（參考已驗證之色盤），文字使用文字色而非系列色
export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
export const SERIES_DARK = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
export const series = (i: number, dark: boolean) => (dark ? SERIES_DARK : SERIES)[i % 8];

// 狀態固定色（狀態色保留給狀態，且搭配文字標籤）
export const STATUS_COLOR: Record<string, string> = {
  待派單: '#94a3b8', 已派單: '#6a4ce2', 配送中: '#257de0', 已送達: '#008a17', 配送延遲: '#f2a600', 配送失敗: '#ec4647', 異常處理中: '#f47230',
};

export const axisProps = (dark: boolean) => ({
  tick: { fontSize: 11, fill: dark ? '#9c9c9c' : '#666666' },
  axisLine: false as const,
  tickLine: false as const,
});
export const gridStroke = (dark: boolean) => (dark ? '#2a2f3a' : '#eef0f3');
export const tooltipStyle = (dark: boolean) => ({
  contentStyle: { background: dark ? '#0f172a' : '#ffffff', border: `1px solid ${dark ? '#334155' : '#e2e8f0'}`, borderRadius: 8, fontSize: 12, color: dark ? '#efefef' : '#191919' },
  labelStyle: { color: dark ? '#efefef' : '#191919', fontWeight: 600 },
  cursor: { fill: dark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.04)' },
});
export const DarkCtx = createContext(false);
export const useDark = () => useContext(DarkCtx);
