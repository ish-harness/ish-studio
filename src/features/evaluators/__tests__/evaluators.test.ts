import { describe, expect, it } from 'vitest';
import {
  codeEvaluate,
  heuristicEvaluate,
  normalizeRawResult,
  scoreToNumeric,
  describeEvaluator,
} from '../../../api/studio/evaluators';
import type { Evaluator } from '../../../api/studio/types';

const ctx = {
  input: 'Where is order #58231?',
  output: 'Order #58231 arrives on 2026-12-22.',
  referenceOutput: 'Order #58231 arrives on 2026-12-22.',
  latencyMs: 1200,
  tokens: 320,
  costUsd: 0.002,
};

describe('heuristicEvaluate', () => {
  it('matches and rejects exact values', () => {
    const ok = heuristicEvaluate({ rule: 'exact_match', value: ctx.referenceOutput }, ctx);
    expect(ok.passed).toBe(true);
    expect(ok.numeric).toBe(1);
    const bad = heuristicEvaluate({ rule: 'exact_match', value: 'Something else' }, ctx);
    expect(bad.passed).toBe(false);
    expect(bad.numeric).toBe(0);
  });

  it('supports case-insensitive contains and not_contains', () => {
    expect(heuristicEvaluate({ rule: 'contains', value: 'ARRIVES', caseSensitive: false }, ctx).passed).toBe(true);
    expect(heuristicEvaluate({ rule: 'contains', value: 'ARRIVES', caseSensitive: true }, ctx).passed).toBe(false);
    expect(heuristicEvaluate({ rule: 'not_contains', value: 'refund', caseSensitive: false }, ctx).passed).toBe(true);
  });

  it('validates regex and reports invalid patterns as errors', () => {
    expect(heuristicEvaluate({ rule: 'regex', value: '2026-\\d\\d-\\d\\d' }, ctx).passed).toBe(true);
    const invalid = heuristicEvaluate({ rule: 'regex', value: '(' }, ctx);
    expect(invalid.passed).toBe(false);
    expect(invalid.error).toBeTruthy();
  });

  it('checks JSON validity', () => {
    expect(heuristicEvaluate({ rule: 'valid_json' }, { ...ctx, output: '{"ok": true}' }).passed).toBe(true);
    expect(heuristicEvaluate({ rule: 'valid_json' }, { ...ctx, output: 'not json' }).passed).toBe(false);
    expect(heuristicEvaluate({ rule: 'valid_json' }, { ...ctx, output: '```json\n{"ok": true}\n```' }).passed).toBe(true);
  });

  it('enforces latency, token, and cost budgets', () => {
    expect(heuristicEvaluate({ rule: 'latency_max', value: 2000 }, ctx).passed).toBe(true);
    expect(heuristicEvaluate({ rule: 'latency_max', value: 1000 }, ctx).passed).toBe(false);
    expect(heuristicEvaluate({ rule: 'tokens_max', value: 320 }, ctx).passed).toBe(true);
    expect(heuristicEvaluate({ rule: 'tokens_max', value: 100 }, ctx).passed).toBe(false);
    expect(heuristicEvaluate({ rule: 'cost_max', value: 0.01 }, ctx).passed).toBe(true);
    expect(heuristicEvaluate({ rule: 'cost_max', value: 0.001 }, ctx).passed).toBe(false);
  });

  it('compares against reference output and input targets', () => {
    expect(
      heuristicEvaluate({ rule: 'contains', target: 'reference_output', value: '2026-12-22' }, ctx).passed,
    ).toBe(true);
    expect(heuristicEvaluate({ rule: 'contains', target: 'input', value: '58231' }, ctx).passed).toBe(true);
  });
});

describe('codeEvaluate', () => {
  it('runs a JavaScript evaluator and normalizes its object result', async () => {
    const result = await codeEvaluate(
      `function evaluate({ output }) { const ok = String(output).includes('2026'); return { value: ok, passed: ok, reasoning: 'checked date' }; }`,
      ctx,
    );
    expect(result.passed).toBe(true);
    expect(result.numeric).toBe(1);
    expect(result.reasoning).toBe('checked date');
  });

  it('normalizes boolean and numeric return values', async () => {
    expect((await codeEvaluate('({ output }) => output.length > 0', ctx)).numeric).toBe(1);
    const numeric = await codeEvaluate('({ output }) => ({ value: 0.25 })', ctx);
    expect(numeric.numeric).toBe(0.25);
  });

  it('returns an error result instead of throwing for broken code', async () => {
    const result = await codeEvaluate('function evaluate( {', ctx);
    expect(result.numeric).toBe(0);
    expect(result.error).toBeTruthy();
  });
});

describe('normalizeRawResult and scoreToNumeric', () => {
  it('maps booleans, strings, and numbers onto 0..1', () => {
    expect(normalizeRawResult(true)).toMatchObject({ value: true, numeric: 1, passed: true });
    expect(normalizeRawResult(false)).toMatchObject({ value: false, numeric: 0, passed: false });
    expect(scoreToNumeric(5)).toBe(1);
    expect(scoreToNumeric(3)).toBeCloseTo(0.6);
    expect(scoreToNumeric('pass')).toBe(1);
    expect(scoreToNumeric('tie')).toBe(0.5);
  });

  it('reads score and reasoning keys from judge objects', () => {
    const result = normalizeRawResult({ score: 4, rationale: 'Mostly correct' });
    expect(result.value).toBe(4);
    expect(result.numeric).toBeCloseTo(0.8);
    expect(result.reasoning).toBe('Mostly correct');
  });
});

describe('describeEvaluator', () => {
  it('summarizes each evaluator type', () => {
    const llm: Evaluator = {
      id: 'e1',
      name: 'Judge',
      type: 'llm',
      description: '',
      createdAt: 0,
      updatedAt: 0,
      config: { prompt: 'x', scoreType: 'numeric', scaleMin: 1, scaleMax: 5, provider: 'mock', model: 'gpt-4o-mini' },
    };
    expect(describeEvaluator(llm)).toContain('LLM judge');
    expect(describeEvaluator(llm)).toContain('1–5');
    expect(describeEvaluator({ ...llm, type: 'heuristic', config: { rule: 'latency_max', value: 4000 } })).toContain('Latency');
    expect(describeEvaluator({ ...llm, type: 'heuristic', config: { rule: 'contains', value: 'refund' } })).toContain('contains');
  });
});
