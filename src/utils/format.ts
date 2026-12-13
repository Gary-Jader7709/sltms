const TZ = 'Asia/Taipei';

const dtFmt = new Intl.DateTimeFormat('zh-TW', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
const dFmt = new Intl.DateTimeFormat('zh-TW', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const tFmt = new Intl.DateTimeFormat('zh-TW', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
const keyFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

/** 2026/12/14 09:30 */
export const fmtDateTime = (iso?: string) => (iso ? dtFmt.format(new Date(iso)) : '—');
export const fmtDate = (iso?: string) => (iso ? dFmt.format(new Date(iso)) : '—');
export const fmtTime = (iso?: string) => (iso ? tFmt.format(new Date(iso)) : '—');
/** 以臺北時區取得日期鍵 YYYY-MM-DD */
export const dayKey = (d: string | number | Date) => keyFmt.format(new Date(d));
export const fmtNTD = (n: number) => `NT$ ${Math.round(n).toLocaleString('zh-TW')}`;
export const fmtKg = (n: number) => `${(Math.round(n * 10) / 10).toLocaleString('zh-TW')} 公斤`;
export const fmtKm = (n: number) => `${(Math.round(n * 10) / 10).toLocaleString('zh-TW')} 公里`;
export const fmtPct = (n: number, digits = 1) => `${(Number.isFinite(n) ? n : 0).toFixed(digits)}%`;
export const fmtMin = (n: number) => {
  if (!Number.isFinite(n)) return '—';
  const m = Math.round(n);
  if (m < 60) return `${m} 分鐘`;
  return m % 60 ? `${Math.floor(m / 60)} 小時 ${m % 60} 分` : `${m / 60} 小時`;
};

/** 臺北時區 Date → <input type="datetime-local"> 字串 */
export const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? '00';
  return `${g('year')}-${g('month')}-${g('day')}T${g('hour') === '24' ? '00' : g('hour')}:${g('minute')}`;
};
/** <input type="datetime-local"> 字串（視為臺北時間）→ ISO */
export const fromLocalInput = (v: string) => new Date(`${v}:00+08:00`).toISOString();

// ===== 個資遮罩 =====
export const maskName = (n: string) => (n.length <= 1 ? n : n.length === 2 ? `${n[0]}○` : `${n[0]}${'○'.repeat(n.length - 2)}${n[n.length - 1]}`);
export const maskPhone = (p: string) => {
  const d = p.replace(/\D/g, '');
  if (d.length < 7) return '***';
  return `${d.slice(0, 4)}-***-${d.slice(-3)}`;
};
export const maskAddress = (a: string) => {
  const m = a.match(/^(.*?[市縣].*?[區鄉鎮市])/);
  return m ? `${m[1]}＊＊＊` : `${a.slice(0, 6)}＊＊＊`;
};
