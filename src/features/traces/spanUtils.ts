import type { SpanNode, TraceDetail, TraceSummary } from '../../api/types';

export interface SpanUsage {
  prompt: number;
  completion: number;
  cached: number;
  reasoning: number;
  tokens: number;
  cost: number;
}

export const EMPTY_USAGE: SpanUsage = { prompt: 0, completion: 0, cached: 0, reasoning: 0, tokens: 0, cost: 0 };

export function addUsage(a: SpanUsage, b: SpanUsage): SpanUsage {
  return {
    prompt: a.prompt + b.prompt,
    completion: a.completion + b.completion,
    cached: a.cached + b.cached,
    reasoning: a.reasoning + b.reasoning,
    tokens: a.tokens + b.tokens,
    cost: a.cost + b.cost,
  };
}

/** Flatten a span tree into depth-first order. */
export function flattenSpans(nodes?: SpanNode[] | null, out: SpanNode[] = []): SpanNode[] {
  for (const node of nodes ?? []) {
    out.push(node);
    if (node.children?.length) flattenSpans(node.children, out);
  }
  return out;
}

/** Prefer the tree shape from the server, then the flat list. */
export function traceSpansOf(trace: TraceSummary | TraceDetail): SpanNode[] {
  const detail = trace as TraceDetail;
  if (detail.span_tree?.length) return detail.span_tree;
  if (detail.spans?.length) return detail.spans;
  return [];
}

function firstPositive(...values: unknown[]): number {
  for (const value of values) {
    if (value === null || value === undefined || value === '') continue;
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 0;
}

/** Token/cost usage for one span, read from common usage shapes. */
export function spanUsage(span: SpanNode): SpanUsage {
  const parsed = (span.output_parsed ?? span.output_json ?? {}) as Record<string, unknown>;
  const usageRaw = (
    parsed && typeof parsed === 'object' && parsed.usage && typeof parsed.usage === 'object' ? parsed.usage : parsed
  ) as Record<string, unknown>;
  const prompt = firstPositive(usageRaw.prompt_tokens, usageRaw.input_tokens);
  const completion = firstPositive(usageRaw.completion_tokens, usageRaw.output_tokens);
  const cached = firstPositive(usageRaw.cached_prompt_tokens, usageRaw.cache_read_input_tokens);
  const reasoning = firstPositive(usageRaw.reasoning_tokens);
  const tokens = firstPositive(span.tokens, usageRaw.total_tokens) || prompt + completion;
  const cost = firstPositive(usageRaw.cost_usd, usageRaw.estimated_cost_usd, span.cost_usd);
  return { prompt, completion, cached, reasoning, tokens, cost };
}

/** Usage for a span plus all of its descendants. */
export function rollupUsage(span: SpanNode): SpanUsage {
  let total = spanUsage(span);
  for (const child of span.children ?? []) total = addUsage(total, rollupUsage(child));
  return total;
}

export function isSpanFailed(span: SpanNode): boolean {
  const status = String(span.status ?? '').toLowerCase();
  if (status === 'error' || status === 'failed') return true;
  if (span.error) return true;
  const parsed = (span.output_parsed ?? span.output_json ?? null) as Record<string, unknown> | null;
  if (parsed && typeof parsed === 'object') {
    const pStatus = String(parsed.status ?? '').toLowerCase();
    if (pStatus === 'error' || pStatus === 'failed') return true;
    if (parsed.error) return true;
  }
  return false;
}

/** Stable key for a span even when servers omit span_id. */
export function spanKey(span: SpanNode): string {
  if (span.span_id) return span.span_id;
  return `${span.name ?? span.entity_type ?? 'span'}:${span.start_offset_ms ?? 0}:${span.duration_ms ?? 0}`;
}

/** Total trace duration in ms, derived from timestamps, duration, or spans. */
export function totalDurationMs(trace: TraceSummary | TraceDetail): number {
  if (typeof trace.duration_ms === 'number' && trace.duration_ms > 0) return trace.duration_ms;
  if (trace.start_time && trace.end_time) {
    const ms = (trace.end_time - trace.start_time) * 1000;
    if (ms > 0) return ms;
  }
  const spans = flattenSpans(traceSpansOf(trace));
  const max = spans.reduce((acc, span) => Math.max(acc, (span.start_offset_ms ?? 0) + (span.duration_ms ?? 0)), 0);
  return Math.max(1, max);
}

/** Nearest-rank style percentile with linear interpolation; input is sorted in place copy. */
export function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!sorted.length) return 0;
  if (sorted.length === 1) return sorted[0];
  const rank = (p / 100) * (sorted.length - 1);
  const low = Math.floor(rank);
  const high = Math.ceil(rank);
  if (low === high) return sorted[low];
  return sorted[low] + (sorted[high] - sorted[low]) * (rank - low);
}

/** Colour token class for a span run type in the waterfall. */
export function spanBarClass(span: SpanNode, failed: boolean): string {
  if (failed) return 'bg-bad';
  const type = String(span.entity_type ?? '').toLowerCase();
  if (type === 'tool') return 'bg-warn';
  if (type === 'retriever') return 'bg-ok';
  if (type === 'subagent') return 'bg-violet';
  if (type === 'model' || type === 'llm' || type === 'generation') return 'bg-info';
  if (type === 'guardrail') return 'bg-bad';
  return 'bg-accent';
}

export function friendlyType(entityType?: string | null): string {
  const type = String(entityType ?? '').toLowerCase();
  if (type === 'agent_run' || type === 'agent') return 'Agent run';
  if (type === 'model' || type === 'llm' || type === 'generation') return 'Model call';
  if (type === 'tool') return 'Tool call';
  if (type === 'retriever') return 'Retriever';
  if (type === 'guardrail') return 'Guardrail';
  if (type === 'subagent') return 'Sub-agent';
  return entityType || 'Span';
}
