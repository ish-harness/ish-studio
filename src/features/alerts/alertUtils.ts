import type { AlertMetric, AlertRule } from '../../api/studio/types';
import type { AnalyticsResponse, TraceSummary } from '../../api/types';
import { formatCost, formatMs, formatPercent } from '../../lib/format';
import { traceCostUsd, traceFeedbackScore, traceLatencyMs } from '../../lib/queryChips';

export const ALERT_WINDOWS = ['1h', '24h', '7d'] as const;
export type AlertWindow = (typeof ALERT_WINDOWS)[number];

export const METRIC_LABELS: Record<AlertMetric, string> = {
  error_rate: 'Error rate',
  p95_latency_ms: 'P95 latency',
  total_cost_usd: 'Total cost',
  avg_feedback: 'Average feedback score',
};

export const METRIC_OPTIONS: { value: AlertMetric; label: string }[] = [
  { value: 'error_rate', label: 'Error rate (0–1)' },
  { value: 'p95_latency_ms', label: 'P95 latency (ms)' },
  { value: 'total_cost_usd', label: 'Total cost (USD)' },
  { value: 'avg_feedback', label: 'Average feedback score' },
];

export const COMPARATORS: AlertRule['comparator'][] = ['>', '>=', '<', '<='];

export function thresholdHint(metric: AlertMetric): string {
  switch (metric) {
    case 'error_rate':
      return 'Ratio from 0 to 1. For example 0.08 means 8%.';
    case 'p95_latency_ms':
      return 'Milliseconds. For example 6000 means 6 seconds.';
    case 'total_cost_usd':
      return 'US dollars. For example 25 means $25.';
    default:
      return 'Numeric average feedback score. For example 3.5.';
  }
}

export function formatMetricValue(metric: AlertMetric, value: number): string {
  switch (metric) {
    case 'error_rate':
      return formatPercent(value, 2);
    case 'p95_latency_ms':
      return formatMs(value);
    case 'total_cost_usd':
      return formatCost(value);
    default:
      return `${value.toFixed(2)}`;
  }
}

export function compareValue(value: number, comparator: AlertRule['comparator'], threshold: number): boolean {
  switch (comparator) {
    case '>':
      return value > threshold;
    case '>=':
      return value >= threshold;
    case '<':
      return value < threshold;
    case '<=':
      return value <= threshold;
    default:
      return false;
  }
}

export function conditionSentence(rule: Pick<AlertRule, 'metric' | 'comparator' | 'threshold' | 'window'>): string {
  return `${METRIC_LABELS[rule.metric]} ${rule.comparator} ${formatMetricValue(rule.metric, rule.threshold)} over ${rule.window}`;
}

/** Linear-interpolated percentile over a list of numbers. */
export function percentile(values: number[], p: number): number | null {
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  if (sorted.length === 1) return sorted[0];
  const rank = (p / 100) * (sorted.length - 1);
  const lower = Math.floor(rank);
  const upper = Math.ceil(rank);
  const weight = rank - lower;
  return sorted[lower] * (1 - weight) + sorted[upper] * weight;
}

/**
 * Compute an alert metric from the analytics aggregate, falling back to the
 * recent trace list when the aggregate does not include the field.
 */
export function extractMetric(
  metric: AlertMetric,
  analytics: AnalyticsResponse | null | undefined,
  traces: TraceSummary[] | undefined,
): number | null {
  switch (metric) {
    case 'error_rate': {
      if (typeof analytics?.error_rate === 'number' && Number.isFinite(analytics.error_rate)) return analytics.error_rate;
      if (traces?.length) {
        const failed = traces.filter((trace) => ['error', 'failed'].includes(String(trace.status ?? '').toLowerCase())).length;
        return failed / traces.length;
      }
      return null;
    }
    case 'total_cost_usd': {
      if (typeof analytics?.total_cost_usd === 'number' && Number.isFinite(analytics.total_cost_usd)) return analytics.total_cost_usd;
      if (traces) return traces.reduce((sum, trace) => sum + traceCostUsd(trace), 0);
      return null;
    }
    case 'p95_latency_ms': {
      const reported = analytics?.latency?.p95_ms;
      if (typeof reported === 'number' && Number.isFinite(reported)) return reported;
      if (traces?.length) return percentile(traces.map((trace) => traceLatencyMs(trace)), 95);
      return null;
    }
    case 'avg_feedback': {
      if (!traces?.length) return null;
      const scores = traces.map((trace) => traceFeedbackScore(trace)).filter((score): score is number => score != null && Number.isFinite(score));
      if (!scores.length) return null;
      return scores.reduce((sum, score) => sum + score, 0) / scores.length;
    }
    default:
      return null;
  }
}

/** JSON payload posted to generic webhooks. */
export function buildAlertPayload(rule: AlertRule, value: number | null): Record<string, unknown> {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return {
    event: 'alert.fired',
    rule_id: rule.id,
    rule: rule.name,
    metric: rule.metric,
    comparator: rule.comparator,
    threshold: rule.threshold,
    window: rule.window,
    value,
    display_value: value == null ? null : formatMetricValue(rule.metric, value),
    condition: conditionSentence(rule),
    fired_at: new Date().toISOString(),
    dashboard_url: origin ? `${origin}/dashboards` : '/dashboards',
  };
}

/** Simplified Slack incoming-webhook body. */
export function buildSlackPayload(rule: AlertRule, value: number | null): Record<string, unknown> {
  const payload = buildAlertPayload(rule, value);
  return {
    text: `Alert “${rule.name}” is firing: ${conditionSentence(rule)}${value == null ? '' : ` (current ${formatMetricValue(rule.metric, value)})`}. Dashboard: ${payload.dashboard_url}`,
  };
}

export function alertChannelLabels(rule: AlertRule): string[] {
  const labels: string[] = [];
  if (rule.channels?.webhookUrl) labels.push('Webhook');
  if (rule.channels?.slackWebhookUrl) labels.push('Slack');
  return labels;
}

export function alertDirectionHint(rule: Pick<AlertRule, 'metric' | 'comparator' | 'threshold'>): string {
  return `${formatMetricValue(rule.metric, rule.threshold)} ${rule.comparator === '>' || rule.comparator === '>=' ? 'limit' : 'floor'}`;
}
