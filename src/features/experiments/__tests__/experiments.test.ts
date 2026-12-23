import { describe, expect, it } from 'vitest';
import type { Experiment, ExperimentExampleResult, Prompt } from '../../../api/studio/types';
import {
  aggregateExperiment,
  buildComparisonRows,
  buildExperimentMessages,
  exampleInputText,
  formatDeltaCost,
  formatDeltaMs,
  formatDeltaPct,
  percentile,
  rowAverageScore,
} from '../utils';

const scores = (numeric: number, value: number | boolean = numeric) => ({
  value,
  numeric,
  reasoning: 'test',
});

function makeRow(exampleId: string, output: string, latencyMs: number, score: number): ExperimentExampleResult {
  return {
    exampleId,
    input: `Input ${exampleId}`,
    referenceOutput: `Ref ${exampleId}`,
    outputs: { v1: { output, latencyMs, tokens: 100, costUsd: 0.01 } },
    scores: { v1: { ev1: scores(score), ev2: scores(score >= 0.5 ? 1 : 0) } },
  };
}

function makeExperiment(id: string, results: ExperimentExampleResult[]): Experiment {
  return {
    id,
    name: id,
    datasetId: 'ds',
    split: 'test',
    variants: [{ id: 'v1', name: 'v1', provider: 'mock', model: 'mock' }],
    evaluatorIds: ['ev1', 'ev2'],
    status: 'completed',
    createdAt: 0,
    source: 'studio',
    results,
  };
}

describe('experiment aggregates', () => {
  const experiment = makeExperiment('a', [makeRow('ex1', 'out one', 1000, 1), makeRow('ex2', 'out two', 3000, 0)]);

  it('computes average score, pass rate, latency, and cost', () => {
    const agg = aggregateExperiment(experiment);
    expect(agg.rows).toBe(2);
    expect(agg.avgScore).toBeCloseTo(0.5); // scores: 1, 1, 0, 0
    expect(agg.passRate).toBeCloseTo(0.5);
    expect(agg.meanLatencyMs).toBe(2000);
    expect(agg.p95LatencyMs).toBeCloseTo(2900);
    expect(agg.totalCostUsd).toBeCloseTo(0.02);
    expect(agg.meanCostUsd).toBeCloseTo(0.01);
  });

  it('computes per-row average and percentiles', () => {
    expect(rowAverageScore(experiment.results[0])).toBe(1);
    expect(rowAverageScore(experiment.results[1])).toBe(0);
    expect(percentile([10, 20, 30, 40], 0.5)).toBe(25);
    expect(percentile([], 0.5)).toBeNull();
  });

  it('aligns rows across experiments for comparison', () => {
    const a = makeExperiment('a', [makeRow('ex1', 'hello world', 1000, 0.5), makeRow('ex2', 'only a', 1000, 1)]);
    const b = makeExperiment('b', [makeRow('ex1', 'hello brave world', 800, 1), makeRow('ex3', 'only b', 900, 0.25)]);
    const rows = buildComparisonRows([a, b]);
    expect(rows.map((row) => row.exampleId)).toEqual(['ex1', 'ex2', 'ex3']);
    expect(rows[0].cells.a.output).toBe('hello world');
    expect(rows[0].cells.b.output).toBe('hello brave world');
    expect(rows[1].cells.b.present).toBe(false);
    expect(rows[2].cells.a.present).toBe(false);
    expect(rows[0].cells.b.avgScore).toBe(1);
  });
});

describe('experiment message building', () => {
  it('renders chat prompts with example values', () => {
    const prompt: Prompt = {
      id: 'p',
      name: 'support',
      description: '',
      type: 'chat',
      messages: [
        { role: 'system', content: 'Be helpful.' },
        { role: 'user', content: 'Question: {input} (ref: {reference_output})' },
      ],
      template: '',
      variables: [],
      tags: [],
      createdAt: 0,
      updatedAt: 0,
    };
    const example = {
      id: 'ex',
      datasetId: 'ds',
      split: 'test',
      inputs: { input: 'Why was I charged?' },
      outputs: { output: 'Monthly renewal.' },
      createdAt: 0,
    };
    const messages = buildExperimentMessages(prompt, example);
    expect(messages).toHaveLength(2);
    expect(messages[0]).toEqual({ role: 'system', content: 'Be helpful.' });
    expect(messages[1].content).toBe('Question: Why was I charged? (ref: Monthly renewal.)');
    expect(exampleInputText(example)).toBe('Why was I charged?');
  });

  it('falls back to the raw input without a prompt and fills missing input from first string', () => {
    const example = {
      id: 'ex',
      datasetId: 'ds',
      split: 'test',
      inputs: { question: 'Count orders' },
      createdAt: 0,
    };
    expect(buildExperimentMessages(undefined, example)).toEqual([{ role: 'user', content: 'Count orders' }]);
  });
});

describe('delta formatting', () => {
  it('formats score, latency, and cost deltas with signs', () => {
    expect(formatDeltaPct(0.042)).toBe('+4.2 pts');
    expect(formatDeltaPct(-0.12)).toBe('−12 pts');
    expect(formatDeltaMs(-120)).toBe('−120 ms');
    expect(formatDeltaMs(1500)).toBe('+1.50 s');
    expect(formatDeltaCost(-0.002)).toBe('−$0.0020');
  });
});
