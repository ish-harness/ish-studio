import type { TraceSummary } from '../../api/types';
import type { DashboardTemplate, DashboardWidget, FilterChip } from '../../api/studio/types';
import { formatCost, formatMs, formatNumber, formatPercent, formatTokens, rangeToStartAfter } from '../../lib/format';
import { uid } from '../../lib/id';
import {
  isErrorTrace,
  matchesTrace,
  traceCostUsd,
  traceFeedbackScore,
  traceLatencyMs,
  traceModel,
  traceTokens,
  type TraceQuery,
} from '../../lib/queryChips';

export const DASH_RANGES = ['1h', '24h', '7d', '30d', 'all'] as const;
export type DashRange = (typeof DASH_RANGES)[number];

export const RANGE_LABELS: Record<DashRange, string> = {
  '1h': 'Last hour',
  '24h': 'Last 24 hours',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  all: 'All time',
};

export const SERIES_COLORS = [
  'rgb(var(--c-accent))',
  'rgb(var(--c-info))',
  'rgb(var(--c-ok))',
  'rgb(var(--c-warn))',
  'rgb(var(--c-violet))',
  'rgb(var(--c-bad))',
  'rgb(var(--c-fg-3))',
];

export type WidgetValueKind = 'percent' | 'ms' | 'tokens' | 'cost' | 'number';

export interface WidgetViewSeries {
  key: string;
  label: string;
  color: string;
  type: 'area' | 'bar' | 'line';
}

export type WidgetView =
  | {
      kind: 'timeseries';
      points: Record<string, string | number | null>[];
      series: WidgetViewSeries[];
      headline: string;
      valueKind: WidgetValueKind;
      ariaLabel: string;
    }
  | {
      kind: 'bar';
      points: { label: string; value: number }[];
      headline: string;
      valueKind: WidgetValueKind;
      vertical?: boolean;
      ariaLabel: string;
    }
  | {
      kind: 'quantiles';
      stats: { label: string; value: number }[];
      headline: string;
      valueKind: 'ms';
      ariaLabel: string;
    }
  | { kind: 'empty'; headline: string; message: string; ariaLabel: string };

export interface TemplateMeta {
  label: string;
  description: string;
  metric: DashboardWidget['metric'];
  span: DashboardWidget['span'];
  groupBy?: DashboardWidget['groupBy'];
  defaultTitle: string;
}

export const TEMPLATE_META: Record<DashboardTemplate, TemplateMeta> = {
  error_rate: {
    label: 'Error rate over time',
    description: 'Share of failed traces per time bucket.',
    metric: 'avg',
    span: 2,
    defaultTitle: 'Error rate over time',
  },
  trace_volume: {
    label: 'Trace volume',
    description: 'Trace count per time bucket, optionally split by status, model, or agent.',
    metric: 'count',
    span: 2,
    defaultTitle: 'Trace volume',
  },
  latency_by_model: {
    label: 'Latency by model',
    description: 'Average, P50, or P95 latency for each model.',
    metric: 'p95',
    span: 2,
    groupBy: 'model',
    defaultTitle: 'Latency by model',
  },
  token_spend: {
    label: 'Token spend',
    description: 'Tokens per time bucket (sum) or average tokens per trace.',
    metric: 'sum',
    span: 2,
    defaultTitle: 'Token spend',
  },
  feedback_trends: {
    label: 'Feedback score trend',
    description: 'Average feedback score over time (booleans count as 0/1).',
    metric: 'avg',
    span: 2,
    defaultTitle: 'Feedback score trend',
  },
  cost_by_agent: {
    label: 'Cost by agent',
    description: 'Estimated cost in USD for each agent.',
    metric: 'sum',
    span: 2,
    groupBy: 'agent',
    defaultTitle: 'Cost by agent',
  },
  latency_quantiles: {
    label: 'Latency quantiles',
    description: 'P50, P95, and P99 latency for the filtered traces.',
    metric: 'p95',
    span: 4,
    defaultTitle: 'Latency quantiles',
  },
  custom: {
    label: 'Custom metric',
    description: 'Count, sum, average, or percentile over time or grouped by a dimension.',
    metric: 'count',
    span: 2,
    defaultTitle: 'Custom metric',
  },
};

export const TEMPLATE_ORDER: DashboardTemplate[] = [
  'error_rate',
  'trace_volume',
  'latency_by_model',
  'token_spend',
  'feedback_trends',
  'cost_by_agent',
  'latency_quantiles',
  'custom',
];

export const METRIC_LABELS: Record<DashboardWidget['metric'], string> = {
  count: 'Count',
  sum: 'Sum',
  avg: 'Average',
  p50: 'P50',
  p95: 'P95',
};

export const SPAN_LABELS: Record<1 | 2 | 3 | 4, string> = {
  1: 'Small',
  2: 'Medium',
  3: 'Large',
  4: 'Full width',
};

export const GROUP_BY_LABELS: Record<NonNullable<DashboardWidget['groupBy']>, string> = {
  model: 'model',
  agent: 'agent',
  status: 'status',
  '': '',
};

export const FILTER_KEY_OPTIONS: {
  value: string;
  label: string;
  op: FilterChip['op'];
  placeholder: string;
}[] = [
  { value: 'status', label: 'Status', op: '=', placeholder: 'error, completed, running' },
  { value: 'model', label: 'Model', op: '=', placeholder: 'gpt-4o' },
  { value: 'agent', label: 'Agent', op: '=', placeholder: 'support-agent' },
  { value: 'tag', label: 'Tag', op: '=', placeholder: 'production' },
  { value: 'latency', label: 'Latency (ms)', op: '>', placeholder: '2000' },
  { value: 'tokens', label: 'Tokens', op: '>', placeholder: '5000' },
  { value: 'cost', label: 'Cost (USD)', op: '>', placeholder: '0.05' },
  { value: 'feedback', label: 'Feedback score', op: '<', placeholder: '0.5' },
  { value: 'error', label: 'Has error', op: '=', placeholder: 'true' },
];

export const FILTER_OPS: FilterChip['op'][] = ['=', '>', '>=', '<', '<=', 'contains'];

/** Fixed grouping for templates that chart one dimension by definition. */
export function forcedGroupBy(template: DashboardTemplate): DashboardWidget['groupBy'] | undefined {
  if (template === 'latency_by_model') return 'model';
  if (template === 'cost_by_agent') return 'agent';
  return undefined;
}

export function makeWidget(template: DashboardTemplate, overrides: Partial<DashboardWidget> = {}): DashboardWidget {
  const meta = TEMPLATE_META[template];
  const base: DashboardWidget = {
    id: uid('w'),
    title: meta.defaultTitle,
    template,
    metric: meta.metric,
    filters: [],
    groupBy: meta.groupBy ?? '',
    span: meta.span,
  };
  return { ...base, ...overrides };
}

export type DashboardTemplateId = 'blank' | 'support' | 'latency' | 'cost';

export const DASHBOARD_TEMPLATE_OPTIONS: { id: DashboardTemplateId; label: string; description: string }[] = [
  { id: 'blank', label: 'Blank', description: 'Start with an empty canvas.' },
  { id: 'support', label: 'Operations overview', description: 'Error rate, volume, latency, tokens, cost, feedback.' },
  { id: 'latency', label: 'Latency focus', description: 'Latency quantiles and per-model latency.' },
  { id: 'cost', label: 'Cost focus', description: 'Token spend, cost by agent, volume, errors.' },
];

export function templateWidgets(template: DashboardTemplateId): DashboardWidget[] {
  if (template === 'support') {
    return [
      makeWidget('error_rate'),
      makeWidget('trace_volume', { groupBy: 'status', title: 'Trace volume by status' }),
      makeWidget('latency_by_model'),
      makeWidget('token_spend'),
      makeWidget('cost_by_agent'),
      makeWidget('feedback_trends'),
    ];
  }
  if (template === 'latency') {
    return [
      makeWidget('latency_quantiles'),
      makeWidget('latency_by_model', { metric: 'p95' }),
      makeWidget('trace_volume', { title: 'Trace volume' }),
    ];
  }
  if (template === 'cost') {
    return [
      makeWidget('token_spend'),
      makeWidget('cost_by_agent'),
      makeWidget('trace_volume', { groupBy: 'model', title: 'Trace volume by model' }),
      makeWidget('error_rate'),
    ];
  }
  return [];
}

/** Short description of how a widget is configured, shown next to its headline. */
export function widgetSubtitle(widget: DashboardWidget): string {
  const meta = TEMPLATE_META[widget.template];
  const parts: string[] = [meta.label];
  if (widget.template === 'trace_volume' || widget.template === 'custom') {
    parts.push(GROUP_BY_LABELS[widget.groupBy ?? ''] ? `by ${GROUP_BY_LABELS[widget.groupBy ?? '']}` : `${METRIC_LABELS[widget.metric].toLowerCase()}`);
  } else if (widget.template === 'latency_by_model' || widget.template === 'cost_by_agent' || widget.template === 'token_spend') {
    parts.push(METRIC_LABELS[widget.metric].toLowerCase());
  }
  if (widget.filters.length) parts.push(`${widget.filters.length} filter${widget.filters.length === 1 ? '' : 's'}`);
  return parts.join(' · ');
}

export function filterChipSummary(chip: FilterChip): string {
  return `${chip.key} ${chip.op} ${chip.value}`;
}

/* ------------------------------ computation ----------------------------- */

export function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];
  const index = (sorted.length - 1) * p;
  const lo = Math.floor(index);
  const hi = Math.ceil(index);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (index - lo);
}

function mean(values: number[]): number {
  if (!values.length) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function formatWidgetValue(kind: WidgetValueKind, value: number): string {
  if (!Number.isFinite(value)) return '—';
  switch (kind) {
    case 'percent':
      return `${value.toFixed(1)}%`;
    case 'ms':
      return formatMs(value);
    case 'tokens':
      return formatTokens(value);
    case 'cost':
      return formatCost(value);
    default:
      return formatNumber(Math.round(value * 100) / 100);
  }
}

/** Axis-friendly compact numbers. */
export function formatAxisValue(kind: WidgetValueKind, value: number): string {
  if (!Number.isFinite(value)) return '';
  if (kind === 'percent') return `${Math.round(value)}%`;
  if (kind === 'ms') return formatMs(value);
  if (kind === 'tokens') return formatTokens(value);
  if (kind === 'cost') return value === 0 ? '$0' : `$${value < 1 ? value.toFixed(2) : value.toFixed(1)}`;
  return formatNumber(value);
}

function traceStartMs(trace: TraceSummary): number {
  const seconds = Number(trace.start_time ?? 0);
  return seconds > 0 ? seconds * 1000 : 0;
}

function windowFor(range: string, traces: TraceSummary[], now = Date.now()): { start: number; end: number } {
  const startAfter = rangeToStartAfter(range);
  if (startAfter) return { start: startAfter * 1000, end: now };
  const times = traces.map(traceStartMs).filter((value) => value > 0);
  if (!times.length) return { start: now - 7 * 86_400_000, end: now };
  return { start: Math.min(...times), end: now };
}

function bucketStep(range: string, spanMs: number): number {
  let step =
    range === '1h'
      ? 5 * 60_000
      : range === '24h'
        ? 3_600_000
        : range === '7d'
          ? 6 * 3_600_000
          : 86_400_000;
  const count = Math.max(1, Math.ceil(spanMs / step));
  if (count > 48) {
    const factor = Math.ceil(count / 48);
    if (step >= 86_400_000) step *= factor;
    else {
      step *= factor;
      if (step > 86_400_000) step = 86_400_000;
    }
  }
  return step;
}

function bucketStart(ms: number, step: number): number {
  if (step >= 86_400_000) {
    const date = new Date(ms);
    date.setHours(0, 0, 0, 0);
    const days = Math.max(1, Math.round(step / 86_400_000));
    if (days > 1) {
      const epochDay = Math.floor(date.getTime() / 86_400_000);
      return (epochDay - (epochDay % days)) * 86_400_000;
    }
    return date.getTime();
  }
  return Math.floor(ms / step) * step;
}

function bucketLabel(ms: number, step: number, spanMs: number): string {
  const date = new Date(ms);
  if (step >= 86_400_000) return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  if (spanMs > 36 * 3_600_000) {
    return `${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${date.toLocaleTimeString(undefined, { hour: '2-digit' })}`;
  }
  return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

interface Bucket {
  start: number;
  label: string;
}

export function buildBuckets(start: number, end: number, step: number, spanMs: number): Bucket[] {
  const out: Bucket[] = [];
  let cursor = bucketStart(Math.min(start, end), step);
  const limit = Math.max(end, cursor);
  let guard = 0;
  while (cursor <= limit && guard < 80) {
    out.push({ start: cursor, label: bucketLabel(cursor, step, spanMs) });
    cursor += step;
    guard++;
  }
  if (!out.length) out.push({ start: bucketStart(end, step), label: bucketLabel(bucketStart(end, step), step, spanMs) });
  return out;
}

export function tracesForWidget(widget: DashboardWidget, traces: TraceSummary[]): TraceSummary[] {
  if (!widget.filters.length) return traces;
  const query: TraceQuery = { scope: 'any', chips: widget.filters, freeText: '', raw: '' };
  return traces.filter((trace) => matchesTrace(trace, query));
}

type GroupBy = NonNullable<DashboardWidget['groupBy']>;

function dimensionValue(trace: TraceSummary, groupBy: GroupBy): string {
  if (groupBy === 'model') return traceModel(trace) || 'unknown';
  if (groupBy === 'agent') return trace.agent_name || 'unknown';
  if (groupBy === 'status') return trace.status || 'unknown';
  return 'unknown';
}

function groupedKeys(traces: TraceSummary[], groupBy: GroupBy): { keys: string[]; valueOf: (trace: TraceSummary) => string } {
  const counts = new Map<string, number>();
  for (const trace of traces) {
    const value = dimensionValue(trace, groupBy);
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([key]) => key);
  if (sorted.length <= 6) return { keys: sorted, valueOf: (trace) => dimensionValue(trace, groupBy) };
  const top = sorted.slice(0, 5);
  const topSet = new Set(top);
  return {
    keys: [...top, 'other'],
    valueOf: (trace) => {
      const value = dimensionValue(trace, groupBy);
      return topSet.has(value) ? value : 'other';
    },
  };
}

function metricOf(values: number[], metric: DashboardWidget['metric']): number {
  if (!values.length) return 0;
  switch (metric) {
    case 'count':
      return values.length;
    case 'sum':
      return values.reduce((sum, value) => sum + value, 0);
    case 'avg':
      return mean(values);
    case 'p50':
      return percentile(values, 0.5);
    case 'p95':
      return percentile(values, 0.95);
    default:
      return mean(values);
  }
}

/**
 * Compute everything a widget chart needs from the traces in the selected range.
 * Pure and deterministic, so it is easy to test and reuse.
 */
export function buildWidgetView(widget: DashboardWidget, allTraces: TraceSummary[], range: string): WidgetView {
  const win = windowFor(range, allTraces);
  const spanMs = Math.max(1, win.end - win.start);
  const step = bucketStep(range, spanMs);
  const buckets = buildBuckets(win.start, win.end, step, spanMs);
  const firstBucket = buckets[0]?.start ?? win.start;
  const lastBucketEnd = (buckets[buckets.length - 1]?.start ?? win.end) + step;

  const filtered = tracesForWidget(widget, allTraces).filter((trace) => {
    const ms = traceStartMs(trace);
    return ms === 0 ? range === 'all' : ms >= firstBucket && ms < lastBucketEnd;
  });

  const meta = TEMPLATE_META[widget.template];
  const baseLabel = widget.title || meta.defaultTitle;

  if (!filtered.length) {
    return {
      kind: 'empty',
      headline: '0 traces',
      message: widget.filters.length
        ? 'No traces match this widget filters in the selected range.'
        : 'No traces in the selected range.',
      ariaLabel: `${baseLabel}: no data`,
    };
  }

  const byBucket = new Map<number, TraceSummary[]>();
  for (const bucket of buckets) byBucket.set(bucket.start, []);
  for (const trace of filtered) {
    const key = bucketStart(traceStartMs(trace) || win.end, step);
    const list = byBucket.get(key);
    if (list) list.push(trace);
    else byBucket.set(key, [trace]);
  }
  const bucketTraces = buckets.map((bucket) => byBucket.get(bucket.start) ?? []);

  switch (widget.template) {
    case 'error_rate': {
      const failed = filtered.filter(isErrorTrace).length;
      const overall = (failed / filtered.length) * 100;
      const points = buckets.map((bucket, index) => {
        const list = bucketTraces[index];
        const bad = list.filter(isErrorTrace).length;
        return { label: bucket.label, errorRate: list.length ? Math.round((bad / list.length) * 1000) / 10 : 0 };
      });
      return {
        kind: 'timeseries',
        points,
        series: [{ key: 'errorRate', label: 'Error rate %', color: 'rgb(var(--c-bad))', type: 'area' }],
        headline: `${formatPercent(failed / filtered.length)} errors · ${formatCategoryCount(filtered.length, 'trace')}`,
        valueKind: 'percent',
        ariaLabel: `${baseLabel}: error rate ${overall.toFixed(1)} percent across ${filtered.length} traces`,
      };
    }

    case 'trace_volume': {
      const groupBy = widget.groupBy || '';
      if (groupBy) {
        const { keys, valueOf } = groupedKeys(filtered, groupBy);
        const points = buckets.map((bucket, index) => {
          const row: Record<string, string | number | null> = { label: bucket.label };
          const list = bucketTraces[index];
          for (const key of keys) row[key] = 0;
          for (const trace of list) {
            const key = valueOf(trace);
            row[key] = Number(row[key] ?? 0) + 1;
          }
          return row;
        });
        return {
          kind: 'timeseries',
          points,
          series: keys.map((key, index) => ({
            key,
            label: key,
            color: SERIES_COLORS[index % SERIES_COLORS.length],
            type: 'bar',
          })),
          headline: `${formatCategoryCount(filtered.length, 'trace')} by ${groupBy}`,
          valueKind: 'number',
          ariaLabel: `${baseLabel}: ${filtered.length} traces grouped by ${groupBy}`,
        };
      }
      const points = buckets.map((bucket, index) => ({ label: bucket.label, traces: bucketTraces[index].length }));
      return {
        kind: 'timeseries',
        points,
        series: [{ key: 'traces', label: 'Traces', color: 'rgb(var(--c-accent))', type: 'bar' }],
        headline: `${formatCategoryCount(filtered.length, 'trace')}`,
        valueKind: 'number',
        ariaLabel: `${baseLabel}: ${filtered.length} traces over time`,
      };
    }

    case 'latency_by_model': {
      const groups = new Map<string, TraceSummary[]>();
      for (const trace of filtered) {
        const key = traceModel(trace) || 'unknown';
        const list = groups.get(key);
        if (list) list.push(trace);
        else groups.set(key, [trace]);
      }
      const points = [...groups.entries()]
        .map(([label, list]) => ({
          label,
          value: metricOf(
            list.map((trace) => traceLatencyMs(trace)),
            widget.metric,
          ),
        }))
        .sort((a, b) => b.value - a.value)
        .slice(0, 9);
      const durations = filtered.map(traceLatencyMs);
      const metricLabel = METRIC_LABELS[widget.metric].toLowerCase();
      const isCount = widget.metric === 'count';
      return {
        kind: 'bar',
        points,
        headline: isCount
          ? `${formatCategoryCount(filtered.length, 'trace')} across ${points.length} model${points.length === 1 ? '' : 's'}`
          : `${metricLabel} ${formatMs(metricOf(durations, widget.metric))} · ${formatCategoryCount(filtered.length, 'trace')}`,
        valueKind: isCount ? 'number' : 'ms',
        ariaLabel: isCount
          ? `${baseLabel}: trace count for ${points.length} models`
          : `${baseLabel}: ${metricLabel} latency for ${points.length} models`,
      };
    }

    case 'token_spend': {
      const valueKind: WidgetValueKind = 'tokens';
      const points = buckets.map((bucket, index) => {
        const list = bucketTraces[index];
        let value = 0;
        if (list.length) {
          value = metricOf(
            list.map(traceTokens),
            widget.metric === 'avg' || widget.metric === 'p50' || widget.metric === 'p95' ? widget.metric : 'sum',
          );
        }
        return { label: bucket.label, tokens: Math.round(value) };
      });
      const allTokens = filtered.map(traceTokens);
      const headline =
        widget.metric === 'avg'
          ? `avg ${formatTokens(mean(allTokens))} / trace`
          : widget.metric === 'p95'
            ? `P95 ${formatTokens(percentile(allTokens, 0.95))} tokens`
            : `${formatTokens(allTokens.reduce((sum, value) => sum + value, 0))} tokens`;
      return {
        kind: 'timeseries',
        points,
        series: [{ key: 'tokens', label: 'Tokens', color: 'rgb(var(--c-accent))', type: 'area' }],
        headline,
        valueKind,
        ariaLabel: `${baseLabel}: ${headline}`,
      };
    }

    case 'feedback_trends': {
      const scores = filtered
        .map((trace) => traceFeedbackScore(trace))
        .filter((value): value is number => value != null && Number.isFinite(value));
      if (!scores.length) {
        return {
          kind: 'empty',
          headline: 'No scores',
          message: 'No feedback scores in this range. Add scores from a trace inspector or an annotation queue.',
          ariaLabel: `${baseLabel}: no feedback scores`,
        };
      }
      const points = buckets.map((bucket, index) => {
        const list = bucketTraces[index]
          .map((trace) => traceFeedbackScore(trace))
          .filter((value): value is number => value != null && Number.isFinite(value));
        return { label: bucket.label, score: list.length ? Math.round(mean(list) * 1000) / 1000 : null };
      });
      const average = mean(scores);
      return {
        kind: 'timeseries',
        points,
        series: [{ key: 'score', label: 'Avg feedback', color: 'rgb(var(--c-violet))', type: 'line' }],
        headline: `avg ${average.toFixed(2)} · ${scores.length} scored`,
        valueKind: 'number',
        ariaLabel: `${baseLabel}: average feedback ${average.toFixed(2)} from ${scores.length} scored traces`,
      };
    }

    case 'cost_by_agent': {
      const groups = new Map<string, TraceSummary[]>();
      for (const trace of filtered) {
        const key = trace.agent_name || 'unknown';
        const list = groups.get(key);
        if (list) list.push(trace);
        else groups.set(key, [trace]);
      }
      const points = [...groups.entries()]
        .map(([label, list]) => ({
          label,
          value: metricOf(
            list.map(traceCostUsd),
            widget.metric === 'avg' ? 'avg' : widget.metric === 'p50' || widget.metric === 'p95' ? widget.metric : 'sum',
          ),
        }))
        .sort((a, b) => b.value - a.value)
        .slice(0, 8);
      const total = filtered.reduce((sum, trace) => sum + traceCostUsd(trace), 0);
      return {
        kind: 'bar',
        points,
        headline: `${formatCost(total)} total · ${formatCategoryCount(filtered.length, 'trace')}`,
        valueKind: 'cost',
        vertical: true,
        ariaLabel: `${baseLabel}: cost by agent, ${formatCost(total)} total`,
      };
    }

    case 'latency_quantiles': {
      const durations = filtered.map(traceLatencyMs);
      const stats = [
        { label: 'P50', value: percentile(durations, 0.5) },
        { label: 'P95', value: percentile(durations, 0.95) },
        { label: 'P99', value: percentile(durations, 0.99) },
      ];
      return {
        kind: 'quantiles',
        stats,
        headline: `${formatCategoryCount(filtered.length, 'trace')} · avg ${formatMs(mean(durations))}`,
        valueKind: 'ms',
        ariaLabel: `${baseLabel}: P50 ${formatMs(stats[0].value)}, P95 ${formatMs(stats[1].value)}, P99 ${formatMs(stats[2].value)}`,
      };
    }

    case 'custom':
    default: {
      const groupBy = widget.groupBy || '';
      if (groupBy) {
        const { keys, valueOf } = groupedKeys(filtered, groupBy);
        const byKey = new Map<string, TraceSummary[]>();
        for (const key of keys) byKey.set(key, []);
        for (const trace of filtered) byKey.get(valueOf(trace))?.push(trace);
        const useLatency = widget.metric !== 'count';
        const points = keys.map((key) => {
          const list = byKey.get(key) ?? [];
          const value = useLatency
            ? metricOf(
                list.map(traceLatencyMs),
                widget.metric,
              )
            : list.length;
          return { label: key, value };
        });
        return {
          kind: 'bar',
          points,
          headline: useLatency
            ? `${METRIC_LABELS[widget.metric]} latency by ${groupBy} · ${formatCategoryCount(filtered.length, 'trace')}`
            : `${formatCategoryCount(filtered.length, 'trace')} by ${groupBy}`,
          valueKind: useLatency ? 'ms' : 'number',
          ariaLabel: `${baseLabel}: ${useLatency ? 'latency' : 'trace count'} by ${groupBy}`,
        };
      }
      if (widget.metric === 'count') {
        const points = buckets.map((bucket, index) => ({ label: bucket.label, value: bucketTraces[index].length }));
        return {
          kind: 'timeseries',
          points,
          series: [{ key: 'value', label: 'Traces', color: 'rgb(var(--c-accent))', type: 'bar' }],
          headline: formatCategoryCount(filtered.length, 'trace'),
          valueKind: 'number',
          ariaLabel: `${baseLabel}: ${filtered.length} traces over time`,
        };
      }
      const points = buckets.map((bucket, index) => ({
        label: bucket.label,
        value: Math.round(metricOf(bucketTraces[index].map(traceLatencyMs), widget.metric)),
      }));
      const durations = filtered.map(traceLatencyMs);
      const headline = `${METRIC_LABELS[widget.metric]} latency ${formatMs(metricOf(durations, widget.metric))}`;
      return {
        kind: 'timeseries',
        points,
        series: [{ key: 'value', label: `${METRIC_LABELS[widget.metric]} latency`, color: 'rgb(var(--c-info))', type: 'area' }],
        headline,
        valueKind: 'ms',
        ariaLabel: `${baseLabel}: ${headline}`,
      };
    }
  }
}

function formatCategoryCount(count: number, noun: string): string {
  return `${formatNumber(count)} ${noun}${count === 1 ? '' : 's'}`;
}
