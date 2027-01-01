export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes)) return '—';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  if (bytes < 1024 * 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + ' MB';
  return (bytes / 1024 / 1024 / 1024).toFixed(2) + ' GB';
}

/** 云空间容量统一按 1024 进制整数 MB / GB 展示 */
export function formatStorageSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes)) return '—';
  const mb = Math.max(0, bytes) / (1024 * 1024);
  if (mb >= 1024) {
    const gb = mb / 1024;
    if (Math.abs(gb - Math.round(gb)) < 1e-9) return Math.round(gb) + ' GB';
  }
  return Math.round(mb) + ' MB';
}

/** 套餐容量统一换算为整数 MB 展示 */
export function formatStorageMb(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes)) return '—';
  return Math.round(Math.max(0, bytes) / (1024 * 1024)) + ' MB';
}

export function formatTime(ms: number | null | undefined): string {
  if (!ms) return '—';
  const date = new Date(ms);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (sameDay) {
    return String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0');
  }
  if (date.toDateString() === yesterday.toDateString()) {
    return '昨天 ' + String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0');
  }
  if (date.getFullYear() === now.getFullYear()) {
    return String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
  }
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
}

export function formatDateTime(ms: number | null | undefined): string {
  if (!ms) return '—';
  const date = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
}

export type TimeGroup = '今天' | '昨天' | '近 7 天' | '更早';

export function timeGroup(ms: number | null | undefined): TimeGroup {
  const value = ms ?? 0;
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startYesterday = startToday - 86400000;
  if (value >= startToday) return '今天';
  if (value >= startYesterday) return '昨天';
  if (value >= startToday - 6 * 86400000) return '近 7 天';
  return '更早';
}

export function fileExtension(name: string): string {
  const match = /\.([A-Za-z0-9]{1,8})$/.exec(name.trim());
  return match ? match[1].toLowerCase() : '';
}

export function stripExtension(name: string): string {
  return name.replace(/\.[A-Za-z0-9]{1,8}$/, '');
}

export function downloadBytes(bytes: Uint8Array, filename: string, mime = 'application/octet-stream') {
  const blob = new Blob([bytes as unknown as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function clampPercent(used: number, quota: number): number {
  if (!quota || quota <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((used / quota) * 100)));
}
