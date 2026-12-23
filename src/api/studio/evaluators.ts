/**
 * Evaluator engine for Studio experiments, the Playground dataset runner, and
 * automation rules. LLM judges call ish-server's /api/decide; code evaluators
 * run in the browser; heuristic rules are pure functions.
 */
import { decide, tryParseJsonFromText } from '../decide';
import { renderTemplate } from '../../lib/template';
import { formatCost, formatMs, formatTokens, truncate } from '../../lib/format';
import type {
  CodeEvaluatorConfig,
  EvalContext,
  EvalResult,
  EvalRunOptions,
  Evaluator,
  EvaluatorType,
  HeuristicConfig,
  LLMJudgeConfig,
  PairwiseConfig,
} from './types';

export const EVALUATOR_TYPE_LABELS: Record<EvaluatorType, string> = {
  llm: 'LLM judge',
  code: 'Code',
  heuristic: 'Heuristic',
  pairwise: 'Pairwise',
};

export function evaluatorTypeLabel(type: string): string {
  return EVALUATOR_TYPE_LABELS[type as EvaluatorType] ?? type;
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function stringify(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/** Map a raw evaluator value onto the normalized 0..1 score. */
export function scoreToNumeric(value: unknown, passed?: boolean): number {
  if (typeof passed === 'boolean') return passed ? 1 : 0;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (value >= 0 && value <= 1) return clamp01(value);
    return clamp01(value / 5);
  }
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    if (['true', 'pass', 'passed', 'yes', 'ok', 'a'].includes(v)) return 1;
    if (['false', 'fail', 'failed', 'no', 'b'].includes(v)) return 0;
    if (v === 'tie') return 0.5;
    const n = Number(v);
    if (v !== '' && Number.isFinite(n)) return n >= 0 && n <= 1 ? clamp01(n) : clamp01(n / 5);
  }
  return 0;
}

/** Normalize the many shapes evaluator code or judges may return. */
export function normalizeRawResult(raw: unknown): EvalResult {
  if (typeof raw === 'boolean') {
    return { value: raw, numeric: raw ? 1 : 0, passed: raw };
  }
  if (typeof raw === 'number') {
    return { value: raw, numeric: scoreToNumeric(raw), raw };
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed === 'true' || trimmed === 'false') {
      const bool = trimmed === 'true';
      return { value: bool, numeric: bool ? 1 : 0, passed: bool, raw };
    }
    if (trimmed !== '' && !Number.isNaN(Number(trimmed))) {
      const num = Number(trimmed);
      return { value: num, numeric: scoreToNumeric(num), raw };
    }
    const parsed = tryParseJsonFromText(trimmed);
    if (parsed && typeof parsed === 'object') return normalizeRawResult(parsed);
    return { value: trimmed, numeric: 0, raw };
  }
  const obj = asRecord(raw);
  if (!obj) {
    return { value: false, numeric: 0, error: 'Evaluator returned an unsupported value', raw };
  }
  const valueCandidate =
    obj.value ?? obj.score ?? obj.passed ?? obj.result ?? obj.label ?? obj.category ?? obj.pass;
  const passed = typeof obj.passed === 'boolean' ? obj.passed : undefined;
  const reasoning =
    typeof obj.reasoning === 'string'
      ? obj.reasoning
      : typeof obj.rationale === 'string'
        ? obj.rationale
        : typeof obj.explanation === 'string'
          ? obj.explanation
          : typeof obj.comment === 'string'
            ? obj.comment
            : undefined;
  const numeric =
    typeof obj.numeric === 'number'
      ? clamp01(obj.numeric)
      : passed !== undefined
        ? passed
          ? 1
          : 0
        : scoreToNumeric(valueCandidate);
  let value: number | boolean | string;
  if (typeof valueCandidate === 'string' || typeof valueCandidate === 'number' || typeof valueCandidate === 'boolean') {
    value = valueCandidate;
  } else if (valueCandidate == null) {
    value = passed ?? false;
  } else {
    value = JSON.stringify(valueCandidate);
  }
  return {
    value,
    numeric,
    passed: passed ?? (typeof value === 'boolean' ? value : undefined),
    reasoning,
    raw,
  };
}

/* ------------------------------ Heuristics ------------------------------ */

/** Pure, synchronous heuristic evaluation. */
export function heuristicEvaluate(config: HeuristicConfig, ctx: EvalContext): EvalResult {
  try {
    const target = config.target ?? 'output';
    const source =
      config.rule === 'latency_max' || config.rule === 'tokens_max' || config.rule === 'cost_max'
        ? ''
        : target === 'reference_output'
          ? stringify(ctx.referenceOutput ?? '')
          : target === 'input'
            ? stringify(ctx.input ?? '')
            : stringify(ctx.output ?? '');
    const expected = config.value == null ? '' : String(config.value);
    const caseSensitive = config.caseSensitive ?? true;
    const haystack = caseSensitive ? source : source.toLowerCase();
    const needle = caseSensitive ? expected : expected.toLowerCase();
    const bool = (ok: boolean, reasoning: string): EvalResult => ({
      value: ok,
      numeric: ok ? 1 : 0,
      passed: ok,
      reasoning,
    });

    switch (config.rule) {
      case 'exact_match': {
        if (expected === '') return { value: false, numeric: 0, passed: false, error: 'No expected value configured' };
        const ok = haystack.trim() === needle.trim();
        return bool(ok, ok ? 'Matches the expected value' : `Expected ${truncate(expected, 60)}`);
      }
      case 'contains': {
        if (expected === '') return { value: false, numeric: 0, passed: false, error: 'No search value configured' };
        const ok = haystack.includes(needle);
        return bool(ok, ok ? `Contains "${truncate(expected, 40)}"` : `Does not contain "${truncate(expected, 40)}"`);
      }
      case 'not_contains': {
        if (expected === '') return { value: false, numeric: 0, passed: false, error: 'No search value configured' };
        const ok = !haystack.includes(needle);
        return bool(ok, ok ? `Does not contain "${truncate(expected, 40)}"` : `Contains "${truncate(expected, 40)}"`);
      }
      case 'regex': {
        if (expected === '') return { value: false, numeric: 0, passed: false, error: 'No pattern configured' };
        let re: RegExp;
        try {
          re = new RegExp(expected, caseSensitive ? '' : 'i');
        } catch (err) {
          return { value: false, numeric: 0, passed: false, error: `Invalid regular expression: ${errorMessage(err)}` };
        }
        const ok = re.test(source);
        return bool(ok, ok ? 'Pattern matched' : 'Pattern did not match');
      }
      case 'valid_json': {
        const text = source.trim();
        if (!text) return { value: false, numeric: 0, passed: false, reasoning: 'Output is empty' };
        try {
          const parsed: unknown = JSON.parse(text);
          return { value: true, numeric: 1, passed: true, reasoning: 'Output is valid JSON', raw: parsed };
        } catch {
          const fenced = tryParseJsonFromText(text);
          if (fenced && typeof fenced === 'object') {
            return { value: true, numeric: 1, passed: true, reasoning: 'Output contains a valid JSON block', raw: fenced };
          }
          return { value: false, numeric: 0, passed: false, reasoning: 'Output is not valid JSON' };
        }
      }
      case 'latency_max': {
        const limit = Number(config.value ?? 0);
        const actual = Number(ctx.latencyMs ?? 0);
        const ok = actual <= limit;
        return {
          value: actual,
          numeric: ok ? 1 : 0,
          passed: ok,
          reasoning: `${formatMs(actual)} ${ok ? 'is within' : 'exceeds'} the ${formatMs(limit)} budget`,
        };
      }
      case 'tokens_max': {
        const limit = Number(config.value ?? 0);
        const actual = Number(ctx.tokens ?? 0);
        const ok = actual <= limit;
        return {
          value: actual,
          numeric: ok ? 1 : 0,
          passed: ok,
          reasoning: `${formatTokens(actual)} tokens ${ok ? 'is within' : 'exceeds'} the ${formatTokens(limit)} budget`,
        };
      }
      case 'cost_max': {
        const limit = Number(config.value ?? 0);
        const actual = Number(ctx.costUsd ?? 0);
        const ok = actual <= limit;
        return {
          value: actual,
          numeric: ok ? 1 : 0,
          passed: ok,
          reasoning: `${formatCost(actual)} ${ok ? 'is within' : 'exceeds'} the ${formatCost(limit)} budget`,
        };
      }
      default:
        return { value: false, numeric: 0, passed: false, error: `Unknown heuristic rule: ${String(config.rule)}` };
    }
  } catch (err) {
    return { value: false, numeric: 0, error: errorMessage(err) };
  }
}

/* ---------------------------- Code evaluators --------------------------- */

/** Run a JavaScript evaluator in the browser against a sample context. */
export async function codeEvaluate(code: string, ctx: EvalContext): Promise<EvalResult> {
  try {
    // Compile the function expression and invoke it with a plain context object.
    const factory = new Function(
      'ctx',
      `"use strict"; return (async () => { const fn = (\n${code}\n); return typeof fn === "function" ? await fn(ctx) : undefined; })();`,
    ) as (context: EvalContext) => Promise<unknown>;
    const raw = await factory({
      input: ctx.input ?? '',
      output: ctx.output ?? '',
      referenceOutput: ctx.referenceOutput ?? '',
      latencyMs: ctx.latencyMs,
      tokens: ctx.tokens,
      costUsd: ctx.costUsd,
    });
    if (raw === undefined) {
      return { value: false, numeric: 0, error: 'Evaluator code did not return a value' };
    }
    return normalizeRawResult(raw);
  } catch (err) {
    return { value: false, numeric: 0, error: errorMessage(err) };
  }
}

/* ------------------------------ LLM judges ------------------------------ */

function judgeValues(ctx: EvalContext): Record<string, unknown> {
  return {
    input: ctx.input ?? '',
    output: ctx.output ?? '',
    reference_output: ctx.referenceOutput ?? '',
    reference: ctx.referenceOutput ?? '',
    latency_ms: ctx.latencyMs ?? '',
    tokens: ctx.tokens ?? '',
    cost_usd: ctx.costUsd ?? '',
  };
}

function extractJudgeFields(parsed: unknown): { score: unknown; reasoning?: string; error?: string } {
  if (parsed == null) return { score: undefined, error: 'Could not parse judge response' };
  if (typeof parsed === 'boolean' || typeof parsed === 'number') return { score: parsed };
  if (typeof parsed === 'string') return { score: parsed };
  const obj = asRecord(parsed);
  if (!obj) return { score: undefined, error: 'Judge response is not a JSON object' };
  const score =
    obj.score ?? obj.value ?? obj.passed ?? obj.pass ?? obj.result ?? obj.winner ?? obj.label ?? obj.category;
  const reasoningRaw = obj.reasoning ?? obj.rationale ?? obj.explanation ?? obj.justification ?? obj.comment;
  const reasoning = typeof reasoningRaw === 'string' ? reasoningRaw : reasoningRaw != null ? stringify(reasoningRaw) : undefined;
  if (score === undefined) return { score: undefined, reasoning, error: 'Judge response has no score field' };
  return { score, reasoning };
}

function scoreToBoolean(score: unknown): boolean | null {
  if (typeof score === 'boolean') return score;
  if (typeof score === 'number' && Number.isFinite(score)) return score >= 0.5;
  if (typeof score === 'string') {
    const v = score.trim().toLowerCase();
    if (['true', 'pass', 'passed', 'yes', 'ok', '1'].includes(v)) return true;
    if (['false', 'fail', 'failed', 'no', '0'].includes(v)) return false;
  }
  return null;
}

function judgeResult(
  config: LLMJudgeConfig | PairwiseConfig,
  parsed: unknown,
  rawText: string,
): EvalResult {
  const fields = extractJudgeFields(parsed);
  const raw = parsed ?? rawText;
  if (fields.score === undefined) {
    return {
      value: truncate(rawText, 120),
      numeric: 0,
      error: fields.error ?? 'Could not parse judge response',
      reasoning: fields.reasoning,
      raw,
    };
  }

  if ('scoreType' in config) {
    if (config.scoreType === 'boolean') {
      const bool = scoreToBoolean(fields.score);
      if (bool === null) {
        return { value: stringify(fields.score), numeric: 0, error: 'Expected a boolean score', reasoning: fields.reasoning, raw };
      }
      return { value: bool, numeric: bool ? 1 : 0, passed: bool, reasoning: fields.reasoning, raw };
    }
    if (config.scoreType === 'categorical') {
      const categories = config.categories && config.categories.length ? config.categories : [];
      const rawValue = stringify(fields.score);
      const index = categories.findIndex((category) => category.trim().toLowerCase() === rawValue.trim().toLowerCase());
      // The first listed category is treated as the best outcome.
      const numeric = index === 0 ? 1 : 0;
      return {
        value: index >= 0 ? categories[index] : rawValue,
        numeric,
        passed: index === 0,
        reasoning: index < 0 ? `${fields.reasoning ? `${fields.reasoning} ` : ''}(unlisted category)` : fields.reasoning,
        raw,
      };
    }
    // numeric
    const n = Number(fields.score);
    if (!Number.isFinite(n)) {
      return { value: stringify(fields.score), numeric: 0, error: 'Expected a numeric score', reasoning: fields.reasoning, raw };
    }
    let min: number;
    let max: number;
    if (config.scaleMin === undefined && config.scaleMax === undefined) {
      if (n >= 0 && n <= 1) {
        min = 0;
        max = 1;
      } else {
        min = 1;
        max = 5;
      }
    } else {
      min = config.scaleMin ?? 0;
      max = config.scaleMax ?? 1;
    }
    const numeric = max > min ? clamp01((n - min) / (max - min)) : clamp01(n);
    return { value: n, numeric, passed: numeric >= 0.5, reasoning: fields.reasoning, raw };
  }

  // Pairwise judge: winner may be A, B, or Tie.
  const rawWinner = stringify(fields.score).trim().toLowerCase();
  let winner: 'A' | 'B' | 'Tie' | null = null;
  if (['a', 'answer a', 'output a', 'left', 'first', '1'].includes(rawWinner)) winner = 'A';
  else if (['b', 'answer b', 'output b', 'right', 'second', '2'].includes(rawWinner)) winner = 'B';
  else if (['tie', 'draw', 'equal', '0', 'same'].includes(rawWinner)) winner = 'Tie';
  if (!winner) {
    return {
      value: truncate(rawWinner, 40),
      numeric: 0,
      error: 'Judge did not return A, B, or Tie',
      reasoning: fields.reasoning,
      raw,
    };
  }
  return {
    value: winner,
    numeric: winner === 'A' ? 1 : winner === 'B' ? 0 : 0.5,
    passed: winner === 'A',
    reasoning: fields.reasoning,
    raw,
  };
}

async function runLlmJudge(
  evaluator: Evaluator,
  ctx: EvalContext,
  opts: EvalRunOptions | undefined,
  kind: 'llm' | 'pairwise',
  candidateB?: string,
): Promise<EvalResult> {
  const cfg = evaluator.config as LLMJudgeConfig & PairwiseConfig;
  const promptTemplate = (kind === 'pairwise' ? (evaluator.config as PairwiseConfig).prompt : (evaluator.config as LLMJudgeConfig).prompt) ?? '';
  if (!promptTemplate.trim()) {
    return { value: '', numeric: 0, error: 'Evaluator prompt is empty' };
  }
  const values: Record<string, unknown> = { ...judgeValues(ctx), candidate_b: candidateB ?? '' };
  const prompt = renderTemplate(promptTemplate, values);
  const provider = opts?.provider ?? (kind === 'llm' ? (evaluator.config as LLMJudgeConfig).provider : undefined) ?? 'mock';
  const model = opts?.model ?? (kind === 'llm' ? (evaluator.config as LLMJudgeConfig).model : undefined);
  const result = await decide({
    prompt,
    messages: [{ role: 'user', content: prompt }],
    provider,
    model: model || undefined,
    temperature: 0,
    response_format: 'json',
    api_key: opts?.apiKey,
    base_url: opts?.baseUrl,
  });
  const parsed = tryParseJsonFromText(result.text);
  return judgeResult(kind === 'pairwise' ? { prompt: promptTemplate } : (evaluator.config as LLMJudgeConfig), parsed, result.text);
}

/** Run one evaluator against a single context. Never throws. */
export async function runEvaluator(evaluator: Evaluator, ctx: EvalContext, opts?: EvalRunOptions): Promise<EvalResult> {
  try {
    if (evaluator.type === 'heuristic') {
      return heuristicEvaluate(evaluator.config as HeuristicConfig, ctx);
    }
    if (evaluator.type === 'code') {
      return await codeEvaluate((evaluator.config as CodeEvaluatorConfig).code ?? '', ctx);
    }
    if (evaluator.type === 'llm') {
      return await runLlmJudge(evaluator, ctx, opts, 'llm');
    }
    if (evaluator.type === 'pairwise') {
      return await runPairwiseEvaluator(evaluator, ctx, '', opts);
    }
    return { value: false, numeric: 0, error: `Unsupported evaluator type: ${String(evaluator.type)}` };
  } catch (err) {
    return { value: false, numeric: 0, error: errorMessage(err) };
  }
}

/** Run a pairwise evaluator comparing output A (ctx.output) with candidate B. */
export async function runPairwiseEvaluator(
  evaluator: Evaluator,
  ctx: EvalContext,
  candidateB: string,
  opts?: EvalRunOptions,
): Promise<EvalResult> {
  try {
    if (evaluator.type !== 'pairwise' && evaluator.type !== 'llm') {
      return { value: false, numeric: 0, error: 'Evaluator is not a pairwise judge' };
    }
    if (evaluator.type === 'pairwise') {
      return await runLlmJudge(evaluator, ctx, opts, 'pairwise', candidateB);
    }
    return await runEvaluator(evaluator, { ...ctx, output: `${ctx.output}\n\nCandidate B:\n${candidateB}` }, opts);
  } catch (err) {
    return { value: false, numeric: 0, error: errorMessage(err) };
  }
}

/** Short, human-readable description of how an evaluator scores. */
export function describeEvaluator(evaluator: Evaluator): string {
  const cfg = evaluator.config;
  switch (evaluator.type) {
    case 'llm': {
      const c = cfg as LLMJudgeConfig;
      const scale =
        c.scoreType === 'boolean'
          ? 'pass / fail'
          : c.scoreType === 'categorical'
            ? `${c.categories?.length ?? 0} categories`
            : `scale ${c.scaleMin ?? 1}–${c.scaleMax ?? 5}`;
      const model = c.model ? `${c.provider ?? 'server default'} · ${c.model}` : 'server default model';
      return `LLM judge · ${scale} · ${model}`;
    }
    case 'code':
      return 'JavaScript evaluator · runs in browser';
    case 'heuristic': {
      const c = cfg as HeuristicConfig;
      const value = c.value == null || c.value === '' ? '' : ` "${truncate(String(c.value), 28)}"`;
      if (c.rule === 'latency_max') return `Latency ≤ ${formatMs(Number(c.value ?? 0))}`;
      if (c.rule === 'tokens_max') return `Tokens ≤ ${formatTokens(Number(c.value ?? 0))}`;
      if (c.rule === 'cost_max') return `Cost ≤ ${formatCost(Number(c.value ?? 0))}`;
      if (c.rule === 'valid_json') return 'Output must be valid JSON';
      const target = (c.target ?? 'output').replace('_', ' ');
      return `${c.rule.replace(/_/g, ' ')} on ${target}${value}`;
    }
    case 'pairwise':
      return 'Pairwise judge · compares output A with candidate B';
    default:
      return String(evaluator.type);
  }
}
