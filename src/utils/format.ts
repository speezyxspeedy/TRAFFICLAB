import { HttpMethod } from '../types';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatLatency(ms: number): string {
  if (!Number.isFinite(ms)) return '0.0 ms';
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`;
  return `${ms.toFixed(1)} ms`;
}

export function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function tryPrettyJson(raw: string): { formatted: string; isJson: boolean } {
  if (!raw || !raw.trim()) return { formatted: '', isJson: false };
  try {
    const parsed = JSON.parse(raw);
    return { formatted: JSON.stringify(parsed, null, 2), isJson: true };
  } catch {
    return { formatted: raw, isJson: false };
  }
}

export function getMethodColorClass(method: HttpMethod | string): string {
  switch (method.toUpperCase()) {
    case 'GET':
      return 'text-emerald-400';
    case 'POST':
      return 'text-cyan-400';
    case 'PUT':
      return 'text-amber-400';
    case 'PATCH':
      return 'text-sky-400';
    case 'DELETE':
      return 'text-rose-400';
    default:
      return 'text-slate-300';
  }
}

export function getStatusColorClass(status: number | null): string {
  if (status === null) return 'text-rose-400';
  if (status >= 200 && status < 300) return 'text-emerald-400';
  if (status >= 300 && status < 400) return 'text-cyan-400';
  if (status >= 400 && status < 500) return 'text-amber-400';
  return 'text-rose-400';
}
