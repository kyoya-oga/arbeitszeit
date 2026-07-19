/**
 * Time string parsing shared by the QuickPick flow and extension-side validation.
 * The Webview UI (media/panel.js) duplicates this — see IMPLEMENTATION_PLAN
 * (1).md: ビルドを分けない限り共有できないため複製し、乖離リスクは許容する。
 */

export function parseHours(raw: string): number | null {
  const s = (raw ?? '').trim();
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^(\d{1,2}):([0-5]?\d)$/))) return Number(m[1]) + Number(m[2]) / 60;
  if ((m = s.match(/^(\d+)\s*m$/i))) return Number(m[1]) / 60;
  if ((m = s.match(/^(\d+(?:\.\d+)?)\s*h?$/i))) return Number(m[1]);
  return null;
}

export function validHours(raw: string): number | null {
  const h = parseHours(raw);
  return h !== null && h > 0 && h <= 24 ? h : null;
}

export function formatHours(h: number): string {
  return String(Math.round(h * 100) / 100);
}

export function todayLocalIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
