import { useQuery } from '@tanstack/react-query';
import { Columns3, RefreshCw } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { api } from '../../api/client';
import type { SpanNode, TraceDetail, TraceSummary } from '../../api/types';
import { Badge, RunTypeBadge, StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { DataTable } from '../../components/ui/DataTable';
import { EmptyState } from '../../components/ui/EmptyState';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/ui/Overlay';
import { Checkbox } from '../../components/ui/Checkbox';
import { cn } from '../../lib/cn';
import { formatCost, formatMs, formatTokens, rangeToStartAfter, timeAgo, extractText } from '../../lib/format';
import { matchesTrace, type TraceQuery } from '../../lib/queryChips';
import { flattenSpans, isSpanFailed, spanKey, spanUsage, traceSpansOf } from './spanUtils';

interface RunRow {
  key: string;
  traceId: string;
  agent: string;
  trace: TraceSummary;
  span: SpanNode;
}

function syntheticRootSpan(trace: TraceSummary): SpanNode {
  return {
    span_id: `${trace.trace_id}:root`,
    name: trace.agent_name || 'agent_run',
    entity_type: 'agent_run',
    status: trace.status,
    duration_ms: trace.duration_ms ?? 0,
    tokens: trace.total_tokens,
    cost_usd: trace.cost_usd,
    start_offset_ms: 0,
  };
}

/** Present a flattened span as a trace-like row so the query matcher can be reused. */
function pseudoTrace(row: RunRow): TraceSummary {
  const own = spanUsage(row.span);
  const failed = isSpanFailed(row.span) || ['error', 'failed'].includes(String(row.trace.status ?? '').toLowerCase());
  return {
    trace_id: row.traceId,
    agent_name: row.agent,
    name: row.span.name || row.span.entity_type,
    status: row.span.status ?? (failed ? 'error' : 'completed'),
    start_time: row.trace.start_time,
    end_time: row.trace.end_time,
    duration_ms: row.span.duration_ms ?? 0,
    total_tokens: own.tokens,
    cost_usd: own.cost,
    input_prompt: extractText(row.span.input),
    final_output: extractText(row.span.output),
    model: row.span.model ?? row.trace.model,
    tags: row.trace.tags,
    scores: row.trace.scores,
    session_id: row.trace.session_id,
  };
}

export function RunsView({
  query,
  range,
  project,
  onInspect,
}: {
  query: TraceQuery;
  range: string;
  project: string;
  onInspect: (traceId: string) => void;
}) {
  const [hidden, setHidden] = useState<Set<string>>(new Set());

  const runsQuery = useQuery({
    queryKey: ['traces', 'runs', range, project],
    queryFn: async () => {
      const res = await api.traces.list({
        limit: 30,
        sort: 'start_time',
        start_after: rangeToStartAfter(range),
        agent_name: project !== 'all' ? project : undefined,
      });
      const details = await Promise.allSettled(res.traces.map((trace) => api.traces.get(trace.trace_id)));
      const rows: RunRow[] = [];
      res.traces.forEach((trace, index) => {
        const settled = details[index];
        const detail: TraceDetail | null = settled && settled.status === 'fulfilled' ? settled.value : null;
        const spans = detail ? flattenSpans(traceSpansOf(detail)) : [];
        if (spans.length) {
          spans.forEach((span, spanIndex) => {
            rows.push({
              key: `${trace.trace_id}:${spanKey(span)}:${spanIndex}`,
              traceId: trace.trace_id,
              agent: trace.agent_name ?? detail?.agent_name ?? '',
              trace,
              span,
            });
          });
        } else {
          rows.push({
            key: `${trace.trace_id}:root`,
            traceId: trace.trace_id,
            agent: trace.agent_name ?? '',
            trace,
            span: syntheticRootSpan(trace),
          });
        }
      });
      return rows;
    },
    placeholderData: (previous) => previous,
  });

  const rows = runsQuery.data ?? [];
  const filtered = useMemo(() => rows.filter((row) => matchesTrace(pseudoTrace(row), query)), [rows, query]);

  const columns = useMemo<ColumnDef<RunRow, any>[]>(
    () => [
      {
        id: 'run',
        header: 'Run',
        size: 240,
        enableSorting: false,
        cell: ({ row }) => {
          const span = row.original.span;
          const failed = isSpanFailed(span);
          return (
            <div className="flex min-w-0 items-center gap-2">
              <RunTypeBadge type={span.entity_type} />
              <span className={cn('truncate text-[12.5px] font-medium', failed ? 'text-bad' : 'text-fg')}>
                {span.name || span.entity_type || 'span'}
              </span>
            </div>
          );
        },
      },
      {
        id: 'agent',
        header: 'Agent / trace',
        size: 200,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-fg-2">{row.original.agent || 'agent'}</p>
            <p className="truncate font-mono text-[10.5px] text-fg-3">{row.original.traceId}</p>
          </div>
        ),
      },
      {
        id: 'status',
        header: 'Status',
        size: 110,
        enableSorting: false,
        cell: ({ row }) => {
          const span = row.original.span;
          const failed =
            isSpanFailed(span) || ['error', 'failed'].includes(String(row.original.trace.status ?? '').toLowerCase());
          return <StatusBadge status={span.status ?? (failed ? 'error' : 'completed')} />;
        },
      },
      {
        id: 'duration',
        header: 'Duration',
        size: 96,
        enableSorting: false,
        cell: ({ row }) => <span className="font-mono text-[11.5px] tabular-nums">{formatMs(row.original.span.duration_ms)}</span>,
      },
      {
        id: 'tokens',
        header: 'Tokens',
        size: 84,
        enableSorting: false,
        cell: ({ row }) => {
          const u = spanUsage(row.original.span);
          return <span className="font-mono text-[11.5px] tabular-nums">{formatTokens(u.tokens)}</span>;
        },
      },
      {
        id: 'cost',
        header: 'Cost',
        size: 84,
        enableSorting: false,
        cell: ({ row }) => {
          const u = spanUsage(row.original.span);
          return <span className="font-mono text-[11.5px] tabular-nums">{formatCost(u.cost)}</span>;
        },
      },
      {
        id: 'time',
        header: 'Time',
        size: 96,
        enableSorting: false,
        cell: ({ row }) => <span className="text-[11.5px] text-fg-3">{timeAgo(row.original.trace.start_time)}</span>,
      },
    ],
    [],
  );

  const visibleColumns = columns.filter((column) => !hidden.has(String(column.id)));
  const allColumnIds = columns.map((column) => String(column.id));
  const columnLabels: Record<string, string> = {
    run: 'Run name',
    agent: 'Agent / trace',
    status: 'Status',
    duration: 'Duration',
    tokens: 'Tokens',
    cost: 'Cost',
    time: 'Time',
  };

  const toggleColumn = (id: string) => {
    setHidden((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  if (runsQuery.isLoading) {
    return (
      <div className="flex justify-center py-16">
        <RefreshCw className="h-4 w-4 animate-spin text-fg-3" />
      </div>
    );
  }

  if (runsQuery.isError) {
    return (
      <EmptyState
        icon={<RefreshCw className="h-4 w-4" />}
        title="Could not load runs"
        description={runsQuery.error instanceof Error ? runsQuery.error.message : undefined}
        action={
          <Button variant="secondary" size="sm" onClick={() => void runsQuery.refetch()}>
            Retry
          </Button>
        }
      />
    );
  }

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-fg-3">
          <Badge tone="neutral">{filtered.length} runs</Badge>
          <span>
            Flattened spans from the latest 30 traces. Use Traces for paginated search across all traces.
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="secondary" size="sm">
                <Columns3 className="h-3.5 w-3.5" /> Columns
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-56">
              <p className="mb-2 text-xs font-semibold text-fg">Visible columns</p>
              <div className="space-y-1.5">
                {allColumnIds.map((id) => (
                  <label key={id} className="flex cursor-pointer items-center gap-2 text-xs text-fg-2">
                    <Checkbox
                      checked={!hidden.has(id)}
                      onCheckedChange={() => toggleColumn(id)}
                      aria-label={`Toggle ${columnLabels[id] ?? id} column`}
                    />
                    {columnLabels[id] ?? id}
                  </label>
                ))}
              </div>
            </PopoverContent>
          </Popover>
          <Button variant="ghost" size="icon-sm" onClick={() => void runsQuery.refetch()} aria-label="Refresh runs" title="Refresh runs">
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
      <DataTable
        data={filtered}
        columns={visibleColumns}
        getRowId={(row) => row.key}
        onRowClick={(row) => onInspect(row.traceId)}
        estimateRowHeight={44}
        maxHeight="calc(100vh - 330px)"
        ariaLabel="All runs"
        empty={
          <div className="py-6">
            <EmptyState
              compact
              title="No runs match these filters"
              description="Clear the query or widen the time range to see more spans."
            />
          </div>
        }
      />
    </div>
  );
}
