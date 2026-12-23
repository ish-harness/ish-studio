/**
 * Client-side execution of automation rules against recent traces. Rules are
 * stored in IndexedDB; each run records an execution entry on the rule.
 */
import { api } from '../client';
import type { TraceSummary } from '../types';
import { truncate } from '../../lib/format';
import { uid } from '../../lib/id';
import { matchesTrace, traceCostUsd, traceLatencyMs, traceTokens, type TraceQuery } from '../../lib/queryChips';
import { runEvaluator } from './evaluators';
import { addTraceToQueue } from './queues';
import { automationsRepo, datasetsRepo, evaluatorsRepo, examplesRepo } from './repos';
import type { AutomationExecution, AutomationRule, Example } from './types';

export interface RuleRunResult {
  execution: AutomationExecution;
  matched: number;
  selected: number;
  applied: number;
  failed: number;
}

/** Stable 32-bit hash so sampling picks the same traces on every run. */
export function hashTraceId(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Build the chip query for a rule and test one trace. */
export function traceMatchesRule(rule: Pick<AutomationRule, 'filters'>, trace: TraceSummary): boolean {
  const query: TraceQuery = { scope: 'any', chips: rule.filters, freeText: '', raw: '' };
  return matchesTrace(trace, query);
}

/** Deterministic sampling: keep a trace when hash(id) falls under the rate. */
export function sampledByRule(rule: Pick<AutomationRule, 'samplingRate'>, traceId: string): boolean {
  const rate = Math.min(1, Math.max(0, Number(rule.samplingRate)));
  if (rate >= 1) return true;
  if (rate <= 0) return false;
  return (hashTraceId(traceId) % 10_000) / 10_000 < rate;
}

/**
 * Execute one automation rule. Pass `traces` to reuse an already-fetched list
 * (for "Run enabled rules"); otherwise the latest 100 traces are loaded.
 */
export async function runAutomationRule(rule: AutomationRule, traces?: TraceSummary[]): Promise<RuleRunResult> {
  const source = traces ?? ((await api.traces.list({ limit: 100, sort: 'start_time' })).traces ?? []);
  const matched = source.filter((trace) => traceMatchesRule(rule, trace));
  const selected = matched.filter((trace) => sampledByRule(rule, trace.trace_id));

  let applied = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const trace of selected) {
    try {
      switch (rule.action.type) {
        case 'add_to_queue': {
          const queueId = rule.action.queueId;
          if (!queueId) throw new Error('No annotation queue is selected');
          const item = await addTraceToQueue(queueId, trace);
          if (!item) throw new Error('The selected annotation queue no longer exists');
          applied++;
          break;
        }
        case 'add_to_dataset': {
          const datasetId = rule.action.datasetId;
          if (!datasetId) throw new Error('No dataset is selected');
          const dataset = await datasetsRepo.get(datasetId);
          if (!dataset) throw new Error('The selected dataset no longer exists');
          const split = dataset.splits.includes('test') ? 'test' : (dataset.splits[0] ?? 'test');
          const example: Example = {
            id: uid('ex'),
            datasetId,
            split,
            inputs: { input: trace.input_prompt ?? '', trace_id: trace.trace_id },
            outputs: { output: trace.final_output ?? trace.output_preview ?? '' },
            metadata: { automation_id: rule.id, automation: rule.name },
            createdAt: Date.now(),
          };
          await examplesRepo.put(example);
          applied++;
          break;
        }
        case 'run_evaluator': {
          const evaluatorId = rule.action.evaluatorId;
          if (!evaluatorId) throw new Error('No evaluator is selected');
          const evaluator = await evaluatorsRepo.get(evaluatorId);
          if (!evaluator) throw new Error('The selected evaluator no longer exists');
          let detail: Awaited<ReturnType<typeof api.traces.get>> | undefined;
          try {
            detail = await api.traces.get(trace.trace_id);
          } catch {
            detail = undefined;
          }
          const context = {
            input: String(detail?.input_prompt ?? trace.input_prompt ?? ''),
            output: String(detail?.final_output ?? trace.final_output ?? trace.output_preview ?? ''),
            latencyMs: traceLatencyMs(trace),
            tokens: traceTokens(trace),
            costUsd: traceCostUsd(trace),
          };
          const result = await runEvaluator(evaluator, context);
          try {
            await api.traces.addScore(trace.trace_id, {
              name: evaluator.name,
              value: result.value,
              comment: result.reasoning,
            });
          } catch {
            // The evaluation still ran; the score could not be posted.
          }
          applied++;
          break;
        }
        case 'webhook': {
          const url = rule.action.webhookUrl;
          if (!url) throw new Error('No webhook URL is configured');
          const response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              rule: rule.name,
              rule_id: rule.id,
              trace_id: trace.trace_id,
              agent: trace.agent_name ?? null,
              status: trace.status ?? null,
              input: truncate(trace.input_prompt ?? '', 500),
              latency_ms: traceLatencyMs(trace),
              tokens: traceTokens(trace),
              cost_usd: traceCostUsd(trace),
              fired_at: new Date().toISOString(),
            }),
          });
          if (!response.ok) throw new Error(`Webhook returned HTTP ${response.status}`);
          applied++;
          break;
        }
        default:
          throw new Error('Unknown automation action');
      }
    } catch (err) {
      failed++;
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  const status: AutomationExecution['status'] =
    selected.length === 0 ? 'skipped' : failed === selected.length ? 'failed' : 'success';
  let message: string;
  if (selected.length === 0) {
    message = matched.length ? `Sampling skipped all ${matched.length} matching trace(s)` : 'No traces matched the filters';
  } else {
    message = `${applied} of ${selected.length} trace${selected.length === 1 ? '' : 's'} handled${
      failed ? ` · ${failed} failed: ${truncate(errors[0] ?? 'unknown error', 120)}` : ''
    }`;
  }

  const execution: AutomationExecution = {
    id: uid('exec'),
    at: Date.now(),
    traceIds: selected.slice(0, 50).map((trace) => trace.trace_id),
    status,
    message,
  };
  const updated: AutomationRule = {
    ...rule,
    executions: [execution, ...(rule.executions ?? [])].slice(0, 20),
  };
  await automationsRepo.put(updated);
  return { execution, matched: matched.length, selected: selected.length, applied, failed };
}
