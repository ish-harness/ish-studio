/**
 * Trace query-language parser and matcher.
 *
 * Example: `status:error latency:>2000ms tokens:>5000 "refund request"`
 */
import type { FilterChip } from '../api/studio/types';
import type { SpanNode, TraceDetail, TraceSummary } from '../api/types';

export type TraceScope = 'thread' | 'root' | 'any' | 'single';

export interface TraceQuery {
  scope: TraceScope;
  chips: FilterChip[];
  freeText: string;
  raw: string;
}

export const SCOPE_LABELS: Record<TraceScope, string> = {
  thread: 'In Thread',
  root: 'In Root Run',
  any: 'In Any Run',
  single: 'In Single Run',
};

export const TRACE_VIEW_MODES = ['threads', 'traces', 'runs'] as const;
export type TraceViewMode = (typeof TRACE_VIEW_MODES)[number];

const KEY_ALIASES: Record<string, string> = {
  agent_name: 'agent',
  duration: 'latency',
  score: 'feedback',
  'feedback.score': 'feedback',
  'feedback_score': 'feedback',
  latency_ms: 'latency',
  total_tokens: 'tokens',
  cost_usd: 'cost',
};

const KNOWN_KEYS = new Set([
  'status',
  'latency',
  'tokens',
  'cost',
  'model',
  'agent',
  'tag',
  'feedback',
  'error',
  'name',
  'session',
  'run_type',
]);

const OPERATORS: FilterChip['op'][] = ['>=', '<=', '>', '<', '='];

export function normalizeChipKey(key: string): string {
  const k = key.toLowerCase();
  return KEY_ALIASES[k] ?? k;
}

export function isKnownKey(key: string): boolean {
  return KNOWN_KEYS.has(normalizeChipKey(key));
}

/** Trim units from numeric chip values (ms, s, $, k). */
export function normalizeChipValue(key: string, raw: string): string {
  const value = raw.trim();
  const k = normalizeChipKey(key);
  if (k === 'latency') {
    const m = value.match(/^([\d.]+)\s*(ms|s)?$/i);
    if (!m) return value;
    return String(m[2]?.toLowerCase() === 's' ? Number(m[1]) * 1000 : Number(m[1]));
  }
  if (k === 'cost') {
    const m = value.match(/^\$?([\d.]+)$/);
    return m ? m[1] : value;
  }
  if (k === 'tokens') {
    const m = value.match(/^([\d.]+)\s*(k|m)?$/i);
    if (!m) return value;
    const mult = m[2]?.toLowerCase() === 'm' ? 1_000_000 : m[2]?.toLowerCase() === 'k' ? 1000 : 1;
    return String(Math.round(Number(m[1]) * mult));
  }
  return value.replace(/^["']|["']$/g, '');
}

/** Tokenize keeping quoted phrases together. */
export function tokenizeQuery(raw: string): string[] {
  const tokens: string[] = [];
  const re = /(?:[^\s"]+|"[^"]*")+/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(raw)) !== null) tokens.push(match[0]);
  return tokens;
}

export function parseTraceQuery(raw: string, scope: TraceScope = 'any'): TraceQuery {
  const chips: FilterChip[] = [];
  const freeParts: string[] = [];
  for (const token of tokenizeQuery(raw)) {
    const m = token.match(/^([a-zA-Z_][\w.-]*)(>=|<=|>|<|:|=)(.*)$/);
    if (m) {
      const key = normalizeChipKey(m[1]);
      let rawOp = m[2];
      let value = m[3];
      // Support both `latency:>2s` and `latency>2s` forms.
      if ((rawOp === ':' || rawOp === '=') && value !== '') {
        const cmp = value.match(/^(>=|<=|>|<)(.*)$/);
        if (cmp) {
          rawOp = cmp[1];
          value = cmp[2];
        }
      }
      if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
      if (value !== '' && isKnownKey(key)) {
        chips.push({
          key,
          op: rawOp === ':' ? '=' : (rawOp as FilterChip['op']),
          value: ['latency', 'cost', 'tokens'].includes(key) ? normalizeChipValue(key, value) : value,
        });
        continue;
      }
    }
    freeParts.push(token.replace(/^"|"$/g, ''));
  }
  return { scope, chips, freeText: freeParts.join(' ').trim(), raw };
}

export function chipToString(chip: FilterChip): string {
  const op = chip.op === '=' ? ':' : chip.op;
  const needsQuotes = /\s/.test(chip.value);
  const value = needsQuotes ? `"${chip.value}"` : chip.value;
  return `${chip.key}${op}${value}`;
}

export function serializeTraceQuery(query: Pick<TraceQuery, 'chips' | 'freeText'>): string {
  const parts = query.chips.map(chipToString);
  if (query.freeText.trim()) {
    const text = query.freeText.trim();
    parts.push(/\s/.test(text) && !text.startsWith('"') ? `"${text.replace(/"/g, '')}"` : text);
  }
  return parts.join(' ');
}

export function hasActiveQuery(query: TraceQuery): boolean {
  return query.chips.length > 0 || query.freeText.trim().length > 0;
}

function traceSpans(trace: TraceSummary | TraceDetail): SpanNode[] {
  const t = trace as TraceDetail;
  const out: SpanNode[] = [];
  const walk = (nodes?: SpanNode[] | null) => {
    for (const node of nodes ?? []) {
      out.push(node);
      if (node.children?.length) walk(node.children);
    }
  };
  walk(t.span_tree);
  walk(t.spans);
  return out;
}

export function traceLatencyMs(trace: TraceSummary): number {
  if (typeof trace.duration_ms === 'number') return trace.duration_ms;
  if (trace.start_time && trace.end_time) return Math.max(0, (trace.end_time - trace.start_time) * 1000);
  return 0;
}

export function traceTokens(trace: TraceSummary): number {
  if (typeof trace.total_tokens === 'number') return trace.total_tokens;
  return (trace.prompt_tokens ?? 0) + (trace.completion_tokens ?? 0);
}

export function traceCostUsd(trace: TraceSummary): number {
  if (typeof trace.cost_usd === 'number') return trace.cost_usd;
  return 0;
}

export function traceModel(trace: TraceSummary | TraceDetail): string {
  if (trace.model) return trace.model;
  for (const span of traceSpans(trace)) {
    if (span.model) return span.model;
    const parsed = span.output_parsed ?? span.output_json;
    const m = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>).model : undefined;
    if (typeof m === 'string' && m) return m;
  }
  return '';
}

export function isErrorTrace(trace: TraceSummary | TraceDetail): boolean {
  const status = String(trace.status ?? '').toLowerCase();
  if (status === 'error' || status === 'failed') return true;
  return traceSpans(trace).some((span) => {
    const s = String(span.status ?? '').toLowerCase();
    return s === 'error' || s === 'failed' || Boolean(span.error);
  });
}

export function traceFeedbackScore(trace: TraceSummary): number | null {
  const values: number[] = [];
  for (const score of trace.scores ?? []) {
    if (typeof score.value === 'number') values.push(score.value);
    else if (typeof score.value === 'boolean') values.push(score.value ? 1 : 0);
    else if (typeof score.value === 'string' && score.value !== '' && !Number.isNaN(Number(score.value))) {
      values.push(Number(score.value));
    }
  }
  if (!values.length && trace.feedback) {
    for (const raw of Object.values(trace.feedback)) {
      if (typeof raw === 'number') values.push(raw);
      else if (typeof raw === 'boolean') values.push(raw ? 1 : 0);
    }
  }
  if (!values.length) return null;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function compareNumber(actual: number, op: FilterChip['op'], target: number): boolean {
  switch (op) {
    case '>':
      return actual > target;
    case '>=':
      return actual >= target;
    case '<':
      return actual < target;
    case '<=':
      return actual <= target;
    default:
      return Math.abs(actual - target) < 1e-9;
  }
}

export function matchesChip(trace: TraceSummary | TraceDetail, chip: FilterChip): boolean {
  const key = normalizeChipKey(chip.key);
  const val = chip.value.trim().toLowerCase();
  const status = String(trace.status ?? '').toLowerCase();
  switch (key) {
    case 'status': {
      if (val === 'error' || val === 'failed') return status === 'error' || status === 'failed';
      if (val === 'completed' || val === 'passed' || val === 'success' || val === 'ok') {
        return ['completed', 'passed', 'success', 'ok'].includes(status);
      }
      return chip.op === '=' ? status === val : status.includes(val);
    }
    case 'agent':
      return String(trace.agent_name ?? '').toLowerCase().includes(val);
    case 'model':
      return traceModel(trace).toLowerCase().includes(val);
    case 'name':
      return String(trace.name ?? trace.agent_name ?? '').toLowerCase().includes(val);
    case 'tag':
      return (trace.tags ?? []).some((tag) => String(tag).toLowerCase() === val) ||
        (trace.tags ?? []).some((tag) => String(tag).toLowerCase().includes(val));
    case 'session':
      return String(trace.session_id ?? '') === chip.value;
    case 'run_type':
      return traceSpans(trace).some((span) => String(span.entity_type ?? '').toLowerCase() === val);
    case 'error': {
      const hasError = isErrorTrace(trace);
      return val === 'false' || val === '0' ? !hasError : hasError;
    }
    case 'latency':
      return compareNumber(traceLatencyMs(trace), chip.op, Number(normalizeChipValue('latency', chip.value)));
    case 'tokens':
      return compareNumber(traceTokens(trace), chip.op, Number(normalizeChipValue('tokens', chip.value)));
    case 'cost':
      return compareNumber(traceCostUsd(trace), chip.op, Number(normalizeChipValue('cost', chip.value)));
    case 'feedback': {
      const score = traceFeedbackScore(trace);
      if (score == null) return false;
      const target = Number(chip.value);
      if (Number.isNaN(target)) return String(score).includes(val);
      if (chip.op === '<' || chip.op === '<=') {
        // Negative-feedback filters such as feedback:<0.5 should treat 0–1 and 1–5 scales sensibly.
        return compareNumber(score, chip.op, target);
      }
      return compareNumber(score, chip.op, target);
    }
    default:
      return true;
  }
}

export function matchesTrace(trace: TraceSummary | TraceDetail, query: TraceQuery): boolean {
  if (!query.chips.every((chip) => matchesChip(trace, chip))) return false;
  const text = query.freeText.trim().toLowerCase();
  if (!text) return true;
  const terms = text.split(/\s+/).filter(Boolean);
  const haystack = [
    trace.trace_id,
    trace.agent_name,
    trace.input_prompt,
    trace.final_output,
    trace.output_preview,
    traceModel(trace),
    ...(trace.tags ?? []),
    ...traceSpans(trace).map((span) => span.name ?? ''),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return terms.every((term) => haystack.includes(term));
}

/** Map server-supported chips to `/api/traces` query parameters. */
export function chipsToApiParams(query: TraceQuery): {
  status?: string;
  agent_name?: string;
  min_duration_ms?: number;
  min_tokens?: number;
  search?: string;
} {
  const out: { status?: string; agent_name?: string; min_duration_ms?: number; min_tokens?: number; search?: string } = {};
  for (const chip of query.chips) {
    const key = normalizeChipKey(chip.key);
    if (key === 'status' && chip.op === '=') out.status = chip.value;
    if (key === 'agent' && chip.op === '=') out.agent_name = chip.value;
    if (key === 'latency' && (chip.op === '>' || chip.op === '>=')) out.min_duration_ms = Number(chip.value);
    if (key === 'tokens' && (chip.op === '>' || chip.op === '>=')) out.min_tokens = Number(chip.value);
  }
  if (query.freeText.trim()) out.search = query.freeText.trim();
  return out;
}

export interface TraceShortcut {
  id: string;
  label: string;
  description: string;
  query: string;
}

export const TRACE_SHORTCUTS: TraceShortcut[] = [
  { id: 'errors', label: 'Errors', description: 'Failed traces', query: 'status:error' },
  { id: 'slow', label: 'Slow (>5s)', description: 'Latency above 5 seconds', query: 'latency:>5s' },
  { id: 'high-cost', label: 'High cost', description: 'Cost above $0.05', query: 'cost:>0.05' },
  { id: 'negative', label: 'Negative feedback', description: 'Average feedback below 0.5', query: 'feedback:<0.5' },
];

export const QUERY_SUGGESTIONS: { key: string; hint: string; examples: string[] }[] = [
  { key: 'status', hint: 'completed, error, failed, running', examples: ['status:error', 'status:completed'] },
  { key: 'latency', hint: 'duration in ms or s', examples: ['latency:>2000ms', 'latency:>5s'] },
  { key: 'tokens', hint: 'token count (k suffix allowed)', examples: ['tokens:>5000', 'tokens:>10k'] },
  { key: 'cost', hint: 'USD cost', examples: ['cost:>0.05'] },
  { key: 'model', hint: 'model name', examples: ['model:gpt-4o'] },
  { key: 'agent', hint: 'agent name', examples: ['agent:support-agent'] },
  { key: 'tag', hint: 'trace tag', examples: ['tag:production'] },
  { key: 'feedback', hint: 'average score (0–1, boolean, or 1–5)', examples: ['feedback:<0.5', 'feedback:<3'] },
];

export type { TraceQuery as ParsedTraceQuery };
