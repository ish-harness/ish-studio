/** Formatting helpers shared by all Studio views. */

export function formatMs(ms?: number | null): string {
  if (ms == null || Number.isNaN(Number(ms))) return '—';
  const v = Number(ms);
  if (v < 0) return '—';
  if (v < 10) return `${v.toFixed(1)} ms`;
  if (v < 1000) return `${Math.round(v)} ms`;
  if (v < 60_000) return `${(v / 1000).toFixed(v < 10_000 ? 2 : 1)} s`;
  const mins = Math.floor(v / 60_000);
  const secs = ((v % 60_000) / 1000).toFixed(0);
  if (mins < 60) return `${mins}m ${secs}s`;
  const hours = Math.floor(mins / 60);
  return `${hours}h ${mins % 60}m`;
}

export function formatTokens(n?: number | null): string {
  if (n == null || Number.isNaN(Number(n))) return '—';
  const v = Number(n);
  if (Math.abs(v) < 1000) return String(Math.round(v));
  if (Math.abs(v) < 1_000_000) return `${(v / 1000).toFixed(v < 10_000 ? 1 : 0)}k`;
  return `${(v / 1_000_000).toFixed(2)}M`;
}

export function formatCost(usd?: number | null): string {
  if (usd == null || Number.isNaN(Number(usd))) return '—';
  const v = Number(usd);
  if (v === 0) return '$0.00';
  if (Math.abs(v) < 0.01) return `$${v.toFixed(4)}`;
  if (Math.abs(v) < 1) return `$${v.toFixed(3)}`;
  return `$${v.toFixed(2)}`;
}

export function formatNumber(n?: number | null): string {
  if (n == null || Number.isNaN(Number(n))) return '—';
  return Number(n).toLocaleString('en-US');
}

export function formatPercent(ratio?: number | null, digits = 1): string {
  if (ratio == null || Number.isNaN(Number(ratio))) return '—';
  return `${(Number(ratio) * 100).toFixed(digits)}%`;
}

function toDate(seconds?: number | null): Date | null {
  if (seconds == null || Number.isNaN(Number(seconds))) return null;
  const n = Number(seconds);
  if (n <= 0) return null;
  // Server timestamps are unix seconds. Guard against millisecond inputs.
  return new Date(n > 1e12 ? n : n * 1000);
}

export function formatDateTime(seconds?: number | null): string {
  const d = toDate(seconds);
  if (!d) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDate(seconds?: number | null): string {
  const d = toDate(seconds);
  if (!d) return '—';
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatTime(seconds?: number | null): string {
  const d = toDate(seconds);
  if (!d) return '—';
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function timeAgo(seconds?: number | null): string {
  const d = toDate(seconds);
  if (!d) return '—';
  const diff = Date.now() - d.getTime();
  if (diff < 0) return 'just now';
  const s = Math.floor(diff / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 2_592_000) return `${Math.floor(s / 86_400)}d ago`;
  return formatDate(seconds);
}

export function truncate(text: string | null | undefined, max = 80): string {
  if (!text) return '';
  const clean = String(text).replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export function prettyJson(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') {
    try {
      return JSON.stringify(JSON.parse(value), null, 2);
    } catch {
      return value;
    }
  }
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function parseMaybeJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

/** Normalize text content from a message, object or unknown payload. */
export function extractText(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    if (value.every((part) => typeof part === 'string')) return value.join('');
    return value
      .map((part) => {
        if (typeof part === 'object' && part && 'text' in (part as Record<string, unknown>)) {
          return String((part as Record<string, unknown>).text ?? '');
        }
        return extractText(part);
      })
      .join('');
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    for (const key of ['content', 'text', 'output_text', 'delta', 'message']) {
      if (key in obj && typeof obj[key] !== 'object') return String(obj[key]);
      if (key in obj && typeof obj[key] === 'object') {
        const inner = extractText(obj[key]);
        if (inner) return inner;
      }
    }
    return prettyJson(obj);
  }
  return String(value);
}

/** Unix seconds for "now", as the server expects. */
export function nowSeconds(): number {
  return Date.now() / 1000;
}

export function rangeToStartAfter(range: string, now = Date.now()): number | undefined {
  const map: Record<string, number> = { '1h': 3600, '24h': 86400, '7d': 604800, '30d': 2592000 };
  const seconds = map[range];
  return seconds ? Math.floor(now / 1000 - seconds) : undefined;
}
