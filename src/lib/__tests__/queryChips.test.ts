import { describe, expect, it } from 'vitest';
import {
  chipsToApiParams,
  hasActiveQuery,
  matchesChip,
  matchesTrace,
  normalizeChipKey,
  normalizeChipValue,
  parseTraceQuery,
  serializeTraceQuery,
  tokenizeQuery,
  traceCostUsd,
  traceFeedbackScore,
  traceLatencyMs,
  traceModel,
  traceTokens,
  isErrorTrace,
  TRACE_SHORTCUTS,
  type TraceQuery,
} from '../queryChips';
import type { TraceSummary } from '../../api/types';

const baseTrace: TraceSummary = {
  trace_id: 'trace-1',
  agent_name: 'support-agent',
  status: 'completed',
  duration_ms: 2400,
  total_tokens: 1200,
  cost_usd: 0.012,
  model: 'gpt-4o',
  input_prompt: 'My order #58231 arrived with a cracked screen',
  tags: ['production', 'billing'],
  session_id: 'sess_1',
  scores: [{ name: 'quality', value: 0.25 }],
};

describe('tokenizeQuery', () => {
  it('keeps quoted phrases together', () => {
    expect(tokenizeQuery('status:error "refund request" latency:>2s')).toEqual([
      'status:error',
      '"refund request"',
      'latency:>2s',
    ]);
  });

  it('returns an empty list for blank input', () => {
    expect(tokenizeQuery('   ')).toEqual([]);
  });
});

describe('parseTraceQuery', () => {
  it('parses chips and free text', () => {
    const q = parseTraceQuery('status:error latency:>2s tokens:>5k "refund request"');
    expect(q.chips).toEqual([
      { key: 'status', op: '=', value: 'error' },
      { key: 'latency', op: '>', value: '2000' },
      { key: 'tokens', op: '>', value: '5000' },
    ]);
    expect(q.freeText).toBe('refund request');
    expect(q.scope).toBe('any');
  });

  it('normalizes aliases and comparison operators', () => {
    const q = parseTraceQuery('agent_name:support cost_usd:<=0.05 latency_ms:>=1500 feedback:<0.5');
    expect(q.chips).toEqual([
      { key: 'agent', op: '=', value: 'support' },
      { key: 'cost', op: '<=', value: '0.05' },
      { key: 'latency', op: '>=', value: '1500' },
      { key: 'feedback', op: '<', value: '0.5' },
    ]);
  });

  it('keeps unknown keys as plain free text', () => {
    const q = parseTraceQuery('hello:world status:error');
    expect(q.freeText).toBe('hello:world');
    expect(q.chips).toEqual([{ key: 'status', op: '=', value: 'error' }]);
  });

  it('strips quotes from chip values and keeps spaces', () => {
    const q = parseTraceQuery('model:"gpt-4o mini"');
    expect(q.chips).toEqual([{ key: 'model', op: '=', value: 'gpt-4o mini' }]);
  });

  it('reports whether a query is active', () => {
    expect(hasActiveQuery(parseTraceQuery(''))).toBe(false);
    expect(hasActiveQuery(parseTraceQuery('something'))).toBe(true);
    expect(hasActiveQuery(parseTraceQuery('status:error'))).toBe(true);
  });
});

describe('normalizeChipKey / normalizeChipValue', () => {
  it('normalizes keys', () => {
    expect(normalizeChipKey('Agent_Name')).toBe('agent');
    expect(normalizeChipKey('DURATION')).toBe('latency');
    expect(normalizeChipKey('total_tokens')).toBe('tokens');
    expect(normalizeChipKey('unknown')).toBe('unknown');
  });

  it('normalizes latency, cost and token values', () => {
    expect(normalizeChipValue('latency', '2s')).toBe('2000');
    expect(normalizeChipValue('latency', '250ms')).toBe('250');
    expect(normalizeChipValue('latency', '1.5s')).toBe('1500');
    expect(normalizeChipValue('cost', '$0.05')).toBe('0.05');
    expect(normalizeChipValue('tokens', '10k')).toBe('10000');
    expect(normalizeChipValue('tokens', '2m')).toBe('2000000');
    expect(normalizeChipValue('status', '"error"')).toBe('error');
  });
});

describe('serializeTraceQuery', () => {
  it('round-trips chips and free text', () => {
    const original = parseTraceQuery('status:error latency:>2s agent:"support agent" refund request');
    const text = serializeTraceQuery(original);
    const again = parseTraceQuery(text);
    expect(again.chips).toEqual(original.chips);
    expect(again.freeText).toBe(original.freeText);
  });

  it('quotes values that contain spaces', () => {
    const query: Pick<TraceQuery, 'chips' | 'freeText'> = {
      chips: [{ key: 'model', op: '=', value: 'gpt-4o mini' }],
      freeText: '',
    };
    expect(serializeTraceQuery(query)).toBe('model:"gpt-4o mini"');
  });
});

describe('trace helpers', () => {
  it('derives latency, tokens, cost and model', () => {
    expect(traceLatencyMs(baseTrace)).toBe(2400);
    expect(traceLatencyMs({ trace_id: 't', start_time: 100, end_time: 102.5 })).toBe(2500);
    expect(traceTokens(baseTrace)).toBe(1200);
    expect(traceTokens({ trace_id: 't', prompt_tokens: 10, completion_tokens: 5 })).toBe(15);
    expect(traceCostUsd(baseTrace)).toBe(0.012);
    expect(traceCostUsd({ trace_id: 't' })).toBe(0);
    expect(traceModel({ ...baseTrace, model: null, span_tree: [{ name: 'gen', model: 'claude-3' }] })).toBe('claude-3');
  });

  it('computes an average feedback score', () => {
    expect(traceFeedbackScore(baseTrace)).toBe(0.25);
    expect(traceFeedbackScore({ trace_id: 't', scores: [{ name: 'a', value: true }, { name: 'b', value: 0 }] })).toBe(0.5);
    expect(traceFeedbackScore({ trace_id: 't', feedback: { positive: true } })).toBe(1);
    expect(traceFeedbackScore({ trace_id: 't' })).toBeNull();
  });

  it('detects errors on the trace or any span', () => {
    expect(isErrorTrace(baseTrace)).toBe(false);
    expect(isErrorTrace({ ...baseTrace, status: 'failed' })).toBe(true);
    expect(isErrorTrace({ ...baseTrace, spans: [{ name: 'tool', status: 'error' }], status: 'completed' })).toBe(true);
  });
});

describe('matchesChip', () => {
  it('matches status, agent, model, tag and session', () => {
    expect(matchesChip(baseTrace, { key: 'status', op: '=', value: 'completed' })).toBe(true);
    expect(matchesChip(baseTrace, { key: 'status', op: '=', value: 'error' })).toBe(false);
    expect(matchesChip({ ...baseTrace, status: 'failed' }, { key: 'status', op: '=', value: 'error' })).toBe(true);
    expect(matchesChip(baseTrace, { key: 'agent', op: '=', value: 'SUPPORT' })).toBe(true);
    expect(matchesChip(baseTrace, { key: 'model', op: '=', value: 'gpt' })).toBe(true);
    expect(matchesChip(baseTrace, { key: 'tag', op: '=', value: 'billing' })).toBe(true);
    expect(matchesChip(baseTrace, { key: 'session', op: '=', value: 'sess_1' })).toBe(true);
  });

  it('matches numeric comparisons', () => {
    expect(matchesChip(baseTrace, { key: 'latency', op: '>', value: '2000' })).toBe(true);
    expect(matchesChip(baseTrace, { key: 'latency', op: '<', value: '2000' })).toBe(false);
    expect(matchesChip(baseTrace, { key: 'tokens', op: '>=', value: '1200' })).toBe(true);
    expect(matchesChip(baseTrace, { key: 'cost', op: '>', value: '0.01' })).toBe(true);
    expect(matchesChip(baseTrace, { key: 'feedback', op: '<', value: '0.5' })).toBe(true);
  });

  it('matches error:false and error:true', () => {
    expect(matchesChip(baseTrace, { key: 'error', op: '=', value: 'false' })).toBe(true);
    expect(matchesChip(baseTrace, { key: 'error', op: '=', value: 'true' })).toBe(false);
    expect(matchesChip({ ...baseTrace, status: 'error' }, { key: 'error', op: '=', value: 'true' })).toBe(true);
  });
});

describe('matchesTrace', () => {
  it('requires all chips and all free-text terms', () => {
    const query = parseTraceQuery('status:completed "cracked screen"');
    expect(matchesTrace(baseTrace, query)).toBe(true);
    expect(matchesTrace(baseTrace, parseTraceQuery('status:error "cracked screen"'))).toBe(false);
    expect(matchesTrace(baseTrace, parseTraceQuery('"cracked screen" billing'))).toBe(true);
    expect(matchesTrace(baseTrace, parseTraceQuery('refund'))).toBe(false);
  });
});

describe('chipsToApiParams', () => {
  it('maps supported chips to server parameters', () => {
    const params = chipsToApiParams(parseTraceQuery('status:error agent:support-agent latency:>2s tokens:>5k refund'));
    expect(params).toEqual({
      status: 'error',
      agent_name: 'support-agent',
      min_duration_ms: 2000,
      min_tokens: 5000,
      search: 'refund',
    });
  });

  it('drops chips the server cannot filter', () => {
    expect(chipsToApiParams(parseTraceQuery('latency:<1000 cost:>0.1'))).toEqual({});
  });
});

describe('TRACE_SHORTCUTS', () => {
  it('are all valid queries', () => {
    for (const shortcut of TRACE_SHORTCUTS) {
      const query = parseTraceQuery(shortcut.query);
      expect(query.chips.length).toBeGreaterThan(0);
      expect(query.freeText).toBe('');
    }
  });
});
