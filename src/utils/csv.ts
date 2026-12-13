export function toCSV(headers: string[], rows: (string | number | undefined | null)[][]): string {
  const esc = (v: unknown) => {
    let s = v === undefined || v === null ? '' : String(v);
    // CSV 公式注入防護：文字以 = + - @ Tab CR 開頭時加上單引號，避免 Excel 當成公式執行（QA-06）
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers, ...rows].map((r) => r.map(esc).join(',')).join('\r\n');
}

type SaveFn = (r: { filename: string; data: string }) => Promise<unknown>;
interface HostClaude { use?: (name: string) => Promise<{ save: SaveFn } | null> }

/**
 * 下載文字檔。一般瀏覽器（GitHub Pages）使用 <a download>；
 * 若頁面在 Claude 成品檢視器中執行，改用平台提供的 downloads 功能。
 */
export async function downloadText(filename: string, content: string, mime = 'text/csv;charset=utf-8') {
  // CSV 加上 BOM，讓 Excel 正確辨識 UTF-8 中文
  const body = mime.startsWith('text/csv') ? '﻿' + content : content;
  const host = (window as unknown as { claude?: HostClaude }).claude;
  if (host?.use) {
    try {
      const dl = await host.use('downloads');
      if (dl) { await dl.save({ filename, data: body }); return; }
    } catch { /* 使用者取消或不可用時改用一般方式 */ }
  }
  const blob = new Blob([body], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
