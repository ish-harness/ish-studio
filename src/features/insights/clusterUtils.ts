/**
 * Helpers for Insights: prompt building, model response normalization,
 * deterministic local clustering, and trace assignment.
 */
import type { InsightCluster } from '../../api/studio/types';
import type { TraceSummary } from '../../api/types';
import { truncate, timeAgo } from '../../lib/format';
import { isErrorTrace, traceLatencyMs, traceTokens } from '../../lib/queryChips';

export interface RawInsightCluster {
  title: string;
  description: string;
  failureMode?: string;
  examples: string[];
  subcategories: { title: string; count: number }[];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** Accept the common shapes a model may return and normalize them. */
export function normalizeRawClusters(raw: unknown): RawInsightCluster[] {
  const obj = asRecord(raw);
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray(obj?.clusters)
      ? (obj?.clusters as unknown[])
      : Array.isArray(obj?.categories)
        ? (obj?.categories as unknown[])
        : Array.isArray(obj?.topics)
          ? (obj?.topics as unknown[])
          : [];
  const clusters: RawInsightCluster[] = [];
  for (const entry of list) {
    const item = asRecord(entry);
    if (!item) continue;
    const title = String(item.title ?? item.name ?? item.category ?? item.topic ?? '').trim();
    if (!title) continue;
    const description = String(item.description ?? item.summary ?? item.detail ?? '').trim();
    const examplesRaw = item.examples ?? item.trace_ids ?? item.traceIds ?? item.ids;
    const examples = Array.isArray(examplesRaw) ? examplesRaw.map((value) => String(value)) : [];
    const subRaw = item.subcategories ?? item.subtopics ?? item.children;
    const subcategories = Array.isArray(subRaw)
      ? subRaw
          .map((sub) => {
            const record = asRecord(sub);
            if (!record) return null;
            const titleText = String(record.title ?? record.name ?? '').trim();
            if (!titleText) return null;
            return { title: titleText, count: Math.max(0, Number(record.count) || 0) };
          })
          .filter((sub): sub is { title: string; count: number } => sub !== null)
      : [];
    clusters.push({
      title: title.slice(0, 80),
      description,
      failureMode: item.failure_mode ? String(item.failure_mode) : undefined,
      examples,
      subcategories,
    });
  }
  return clusters;
}

/** Build the clustering prompt sent to ish-server's /api/decide. */
export function buildTracePrompt(traces: TraceSummary[], agent?: string): string {
  const lines = traces.slice(0, 100).map((trace, index) => {
    const input = truncate(trace.input_prompt ?? trace.output_preview ?? trace.trace_id, 180);
    return `[${index}] id=${trace.trace_id} agent=${trace.agent_name ?? 'unknown'} status=${trace.status ?? 'unknown'} tokens=${traceTokens(trace)} latency_ms=${Math.round(traceLatencyMs(trace))} input="${input.replace(/"/g, "'")}"`;
  });
  return [
    `You are analyzing observed agent traces${agent ? ` for the agent "${agent}"` : ''} to find topics and failure modes.`,
    'Group the traces below into 3 to 6 distinct categories. Call out failure modes (timeouts, tool errors, wrong answers, missing context) where they apply.',
    'Respond with ONLY valid JSON, no markdown, using this shape:',
    '{"summary": "<two sentence overview>", "clusters": [{"title": "<short category>", "description": "<one sentence>", "failure_mode": "<optional failure label>", "examples": ["<trace id from the list>"], "subcategories": [{"title": "<subtopic>", "count": <number>}]}]}',
    '',
    'Traces:',
    ...lines,
  ].join('\n');
}

function keywordBuckets(): { title: string; description: string; keywords: string[] }[] {
  return [
    {
      title: 'Billing & refunds',
      description: 'Questions about charges, invoices, renewals, and refunds.',
      keywords: ['charge', 'refund', 'invoice', 'billing', 'payment', 'price', 'subscription', 'receipt', 'plan', 'bill'],
    },
    {
      title: 'Shipping & delivery',
      description: 'Delivery status, tracking, and address changes.',
      keywords: ['ship', 'deliver', 'package', 'tracking', 'carrier', 'arrive', 'parcel', 'address', 'dhl', 'where is my'],
    },
    {
      title: 'Returns & replacements',
      description: 'Returns, exchanges, and damaged or defective items.',
      keywords: ['return', 'replacement', 'replace', 'exchange', 'swap', 'damaged', 'cracked', 'broken', 'warranty', 'grinder', 'stopped working'],
    },
    {
      title: 'Account & access',
      description: 'Sign-in problems, locked accounts, and verification codes.',
      keywords: ['login', 'log in', 'locked', 'password', 'account', 'access', 'sign in', 'one-time code', 'verification'],
    },
    {
      title: 'Technical failures',
      description: 'Crashes, errors, and broken product behaviour.',
      keywords: ['crash', 'error', 'bug', 'failed', 'timeout', 'exception', 'not working', 'stuck'],
    },
  ];
}

function haystack(trace: TraceSummary): string {
  return [trace.input_prompt, trace.final_output, trace.output_preview, trace.agent_name, ...(trace.tags ?? [])]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

/** Deterministic clustering used when no model reply is available. */
export function heuristicRawClusters(traces: TraceSummary[]): RawInsightCluster[] {
  const clusters: RawInsightCluster[] = [];
  const claimed = new Set<string>();

  const failed = traces.filter((trace) => isErrorTrace(trace));
  if (failed.length >= 2 || (failed.length === 1 && traces.length <= 3)) {
    clusters.push({
      title: 'Failed runs',
      description: `Runs that ended in an error state or raised an error span (${failed.length} of ${traces.length}).`,
      failureMode: 'Run failed',
      examples: failed.slice(0, 12).map((trace) => trace.trace_id),
      subcategories: [],
    });
    failed.forEach((trace) => claimed.add(trace.trace_id));
  }

  for (const bucket of keywordBuckets()) {
    const matched = traces.filter((trace) => {
      if (claimed.has(trace.trace_id)) return false;
      const text = haystack(trace);
      return bucket.keywords.some((keyword) => text.includes(keyword));
    });
    if (!matched.length) continue;
    clusters.push({
      title: bucket.title,
      description: bucket.description,
      examples: matched.slice(0, 12).map((trace) => trace.trace_id),
      subcategories: [],
    });
    matched.forEach((trace) => claimed.add(trace.trace_id));
  }

  const remaining = traces.filter((trace) => !claimed.has(trace.trace_id));
  if (remaining.length) {
    clusters.push({
      title: 'Other requests',
      description: 'General requests that do not match a specific topic or failure pattern.',
      examples: remaining.slice(0, 12).map((trace) => trace.trace_id),
      subcategories: [],
    });
  }

  if (!clusters.length && traces.length) {
    clusters.push({
      title: 'All traces',
      description: 'All traces in the selected window.',
      examples: traces.slice(0, 12).map((trace) => trace.trace_id),
      subcategories: [],
    });
  }
  return clusters;
}

function lexWords(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((word) => word.length > 3),
  );
}

/**
 * Convert raw clusters into scored clusters. Traces named by the model are
 * assigned first; unassigned traces are assigned by keyword overlap so every
 * trace belongs to exactly one cluster and counts add up to the total.
 */
export function clustersToReport(
  raw: { summary?: string; clusters: RawInsightCluster[] },
  traces: TraceSummary[],
): { summary: string; clusters: InsightCluster[] } {
  const source = raw.clusters.length ? raw.clusters : heuristicRawClusters(traces);
  const byId = new Map(traces.map((trace) => [trace.trace_id, trace]));
  const used = new Set<string>();
  const assignments: TraceSummary[][] = source.map(() => []);

  source.forEach((cluster, index) => {
    for (const example of cluster.examples) {
      const direct = byId.get(example);
      let trace = direct;
      if (!trace) {
        const numeric = example.match(/^\s*\[?(\d+)\]?\s*$/);
        if (numeric) {
          const candidate = traces[Number(numeric[1])];
          if (candidate) trace = candidate;
        }
      }
      if (trace && !used.has(trace.trace_id)) {
        used.add(trace.trace_id);
        assignments[index].push(trace);
      }
    }
  });

  const clusterWords = source.map((cluster) =>
    lexWords(`${cluster.title} ${cluster.description} ${cluster.failureMode ?? ''}`),
  );

  for (const trace of traces) {
    if (used.has(trace.trace_id)) continue;
    const traceWords = lexWords(
      `${trace.input_prompt ?? ''} ${trace.agent_name ?? ''} ${(trace.tags ?? []).join(' ')} ${isErrorTrace(trace) ? 'failed error' : ''}`,
    );
    let best = 0;
    let bestScore = -1;
    source.forEach((cluster, index) => {
      let overlap = 0;
      for (const word of traceWords) if (clusterWords[index].has(word)) overlap++;
      const failureBonus = isErrorTrace(trace) && /fail|error/i.test(`${cluster.title} ${cluster.failureMode ?? ''}`) ? 2 : 0;
      const score = overlap + failureBonus;
      const loadPenalty = assignments[index].length * 0.001;
      if (score - loadPenalty > bestScore) {
        bestScore = score - loadPenalty;
        best = index;
      }
    });
    // When nothing overlaps, balance the load across clusters.
    if (bestScore <= 0) {
      best = assignments.reduce((minIndex, bucket, index) => (bucket.length < assignments[minIndex].length ? index : minIndex), 0);
    }
    assignments[best].push(trace);
    used.add(trace.trace_id);
  }

  const total = Math.max(1, traces.length);
  const clusters: InsightCluster[] = source.map((cluster, index) => {
    const assigned = assignments[index];
    const failed = assigned.filter((trace) => isErrorTrace(trace)).length;
    const count = assigned.length;
    const failureRate = count ? failed / count : 0;
    const subcategories = cluster.subcategories.length
      ? cluster.subcategories
      : count
        ? [
            ...(failed ? [{ title: 'Failed runs', count: failed }] : []),
            ...(count - failed ? [{ title: 'Completed runs', count: count - failed }] : []),
          ]
        : [];
    return {
      id: `cluster_${index + 1}`,
      title: cluster.title,
      description: cluster.description || 'No description returned.',
      count,
      share: count / total,
      failureRate,
      exampleTraceIds: assigned.slice(0, 6).map((trace) => trace.trace_id),
      subcategories,
    };
  });

  const failedTotal = traces.filter((trace) => isErrorTrace(trace)).length;
  const summary =
    raw.summary?.trim() ||
    `Grouped ${traces.length} trace${traces.length === 1 ? '' : 's'} into ${clusters.length} cluster${clusters.length === 1 ? '' : 's'}. ${failedTotal} run${failedTotal === 1 ? '' : 's'} failed (${traces.length ? Math.round((failedTotal / traces.length) * 100) : 0}%).`;

  return { summary, clusters: clusters.sort((a, b) => b.count - a.count) };
}

export function describeAgentRun(trace: TraceSummary): string {
  return `${trace.agent_name ?? 'agent'} · ${trace.status ?? 'unknown'} · ${timeAgo(trace.start_time)}`;
}
