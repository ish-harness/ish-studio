import type {
  EvalResult,
  Example,
  Experiment,
  ExperimentExampleResult,
  ExperimentOutput,
  Prompt,
} from '../../api/studio/types';
import { formatCost, formatMs, formatPercent, truncate } from '../../lib/format';
import { renderTemplate } from '../../lib/template';

export const PROVIDER_OPTIONS = [
  { value: 'mock', label: 'Local mock' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'gemini', label: 'Gemini' },
  { value: 'custom', label: 'OpenAI-compatible' },
];

export interface ExperimentInput {
  name: string;
  description?: string;
  datasetId: string;
  split: string;
  provider: string;
  model: string;
  temperature?: number;
  promptId?: string | null;
  evaluatorIds: string[];
  presetName?: string;
}

export interface Aggregate {
  rows: number;
  outputs: number;
  errors: number;
  avgScore: number | null;
  passRate: number | null;
  meanLatencyMs: number | null;
  p95LatencyMs: number | null;
  meanTokens: number | null;
  meanCostUsd: number | null;
  totalCostUsd: number | null;
}

export function mean(values: number[]): number | null {
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** Linear-interpolated percentile (p in 0..1). */
export function percentile(values: number[], p: number): number | null {
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const clamped = Math.max(0, Math.min(1, p));
  const index = (sorted.length - 1) * clamped;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) return sorted[lower];
  const weight = index - lower;
  return sorted[lower] * (1 - weight) + sorted[upper] * weight;
}

/** Merge evaluator scores from every variant in a result row. */
export function rowScores(row: ExperimentExampleResult): Record<string, EvalResult> {
  const out: Record<string, EvalResult> = {};
  for (const variantScores of Object.values(row.scores ?? {})) {
    if (variantScores && typeof variantScores === 'object') Object.assign(out, variantScores);
  }
  return out;
}

export function rowOutput(row: ExperimentExampleResult, variantId?: string): ExperimentOutput | undefined {
  if (variantId && row.outputs?.[variantId]) return row.outputs[variantId];
  return Object.values(row.outputs ?? {})[0];
}

/** Mean numeric score (excluding errored evaluations) for a single result row. */
export function rowAverageScore(row: ExperimentExampleResult): number | null {
  const scores = Object.values(rowScores(row))
    .filter((result) => !result.error)
    .map((result) => result.numeric);
  return mean(scores);
}

function aggregateCore(
  rows: ExperimentExampleResult[],
  variantIds: string[],
  includeAllVariantsForScores: boolean,
): Aggregate {
  const scores: number[] = [];
  const latencies: number[] = [];
  const tokens: number[] = [];
  const costs: number[] = [];
  let outputs = 0;
  let errors = 0;

  for (const row of rows) {
    for (const variantId of variantIds) {
      const output = row.outputs?.[variantId];
      if (output) {
        if (output.error) errors++;
        else outputs++;
        if (typeof output.latencyMs === 'number') latencies.push(output.latencyMs);
        if (typeof output.tokens === 'number') tokens.push(output.tokens);
        if (typeof output.costUsd === 'number') costs.push(output.costUsd);
      }
      if (!includeAllVariantsForScores) {
        const variantScores = row.scores?.[variantId];
        if (variantScores) {
          for (const result of Object.values(variantScores)) {
            if (result && !result.error) scores.push(result.numeric);
          }
        }
      }
    }
    if (includeAllVariantsForScores) {
      for (const variantScores of Object.values(row.scores ?? {})) {
        if (!variantScores) continue;
        for (const result of Object.values(variantScores)) {
          if (result && !result.error) scores.push(result.numeric);
        }
      }
    }
  }

  return {
    rows: rows.length,
    outputs,
    errors,
    avgScore: mean(scores),
    passRate: scores.length ? scores.filter((value) => value >= 0.5).length / scores.length : null,
    meanLatencyMs: mean(latencies),
    p95LatencyMs: percentile(latencies, 0.95),
    meanTokens: mean(tokens),
    meanCostUsd: mean(costs),
    totalCostUsd: costs.length ? costs.reduce((sum, value) => sum + value, 0) : null,
  };
}

export function aggregateExperiment(experiment: Experiment): Aggregate {
  const variantIds = experiment.variants.map((variant) => variant.id);
  return aggregateCore(experiment.results, variantIds, true);
}

export function aggregateVariant(experiment: Experiment, variantId: string): Aggregate {
  return aggregateCore(experiment.results, [variantId], false);
}

/** Template values from example inputs; falls back to a text `input`. */
export function exampleValues(inputs: Record<string, unknown> | null | undefined): Record<string, unknown> {
  const values: Record<string, unknown> = { ...(inputs ?? {}) };
  if (!('input' in values)) {
    const firstString = Object.values(values).find((value) => typeof value === 'string');
    values.input = typeof firstString === 'string' ? firstString : JSON.stringify(values);
  }
  return values;
}

export function exampleInputText(example: Example): string {
  const values = exampleValues(example.inputs);
  const value = values.input;
  return typeof value === 'string' ? value : JSON.stringify(value ?? '');
}

export function exampleReferenceText(example: Example | undefined): string {
  if (!example?.outputs) return '';
  for (const key of ['output', 'answer', 'reference_output', 'expected', 'sql', 'completion']) {
    const value = example.outputs[key];
    if (typeof value === 'string' && value.trim()) return value;
  }
  const firstString = Object.values(example.outputs).find((value) => typeof value === 'string');
  if (typeof firstString === 'string') return firstString;
  return JSON.stringify(example.outputs);
}

/** Build chat messages for an example using a prompt (or raw input when no prompt). */
export function buildExperimentMessages(
  prompt: Prompt | undefined,
  example: Example,
): { role: string; content: string }[] {
  const values = exampleValues(example.inputs);
  const reference = exampleReferenceText(example);
  values.reference_output = reference;
  if (prompt) {
    if (prompt.type === 'chat' && prompt.messages?.length) {
      const rendered = prompt.messages
        .filter((message) => message.role !== 'placeholder' && message.content.trim().length > 0)
        .map((message) => ({
          role: message.role === 'tool' ? 'user' : message.role,
          content: renderTemplate(message.content, values),
        }))
        .filter((message) => message.content.trim().length > 0);
      if (rendered.length) return rendered;
    }
    const template = prompt.template?.trim() || '{input}';
    return [{ role: 'user', content: renderTemplate(template, values) }];
  }
  return [{ role: 'user', content: String(values.input ?? '') }];
}

export function formatScoreValue(result: EvalResult): string {
  if (result.error) return 'error';
  if (typeof result.value === 'boolean') return result.value ? 'pass' : 'fail';
  if (typeof result.value === 'number') {
    return Number.isInteger(result.value) ? String(result.value) : result.value.toFixed(2);
  }
  return truncate(result.value, 36);
}

export function scoreTone(result: EvalResult): 'ok' | 'warn' | 'bad' | 'neutral' {
  if (result.error) return 'neutral';
  if (result.numeric >= 0.75) return 'ok';
  if (result.numeric >= 0.5) return 'warn';
  return 'bad';
}

export interface ComparisonCell {
  output: string;
  error?: string;
  latencyMs?: number;
  avgScore: number | null;
  scores: Record<string, EvalResult>;
  present: boolean;
}

export interface ComparisonRow {
  exampleId: string;
  input: string;
  referenceOutput?: string;
  cells: Record<string, ComparisonCell>;
}

/** Align experiment results by example id across two or more experiments. */
export function buildComparisonRows(experiments: Experiment[]): ComparisonRow[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const experiment of experiments) {
    for (const row of experiment.results ?? []) {
      if (!seen.has(row.exampleId)) {
        seen.add(row.exampleId);
        ids.push(row.exampleId);
      }
    }
  }
  return ids.map((exampleId) => {
    const cells: Record<string, ComparisonCell> = {};
    let input = '';
    let referenceOutput: string | undefined;
    for (const experiment of experiments) {
      const row = experiment.results.find((entry) => entry.exampleId === exampleId);
      if (!row) {
        cells[experiment.id] = { output: '', avgScore: null, scores: {}, present: false };
        continue;
      }
      if (!input) input = row.input;
      if (!referenceOutput && row.referenceOutput) referenceOutput = row.referenceOutput;
      const variantId = experiment.variants[0]?.id;
      const out = rowOutput(row, variantId);
      cells[experiment.id] = {
        output: out?.output ?? '',
        error: out?.error,
        latencyMs: out?.latencyMs,
        avgScore: rowAverageScore(row),
        scores: rowScores(row),
        present: true,
      };
    }
    return { exampleId, input, referenceOutput, cells };
  });
}

export function formatDeltaPct(diff: number): string {
  const points = diff * 100;
  const rounded = Math.abs(points) >= 10 ? points.toFixed(0) : points.toFixed(1);
  return `${points > 0 ? '+' : points < 0 ? '−' : ''}${rounded.replace('-', '')} pts`;
}

export function formatDeltaMs(diff: number): string {
  return `${diff > 0 ? '+' : diff < 0 ? '−' : ''}${formatMs(Math.abs(diff))}`;
}

export function formatDeltaCost(diff: number): string {
  return `${diff > 0 ? '+' : diff < 0 ? '−' : ''}${formatCost(Math.abs(diff))}`;
}

export function aggregateSummary(aggregate: Aggregate): string {
  const parts: string[] = [];
  if (aggregate.avgScore != null) parts.push(`score ${formatPercent(aggregate.avgScore)}`);
  if (aggregate.meanLatencyMs != null) parts.push(formatMs(aggregate.meanLatencyMs));
  if (aggregate.meanCostUsd != null) parts.push(formatCost(aggregate.meanCostUsd));
  return parts.join(' · ');
}
