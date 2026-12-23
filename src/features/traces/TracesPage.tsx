import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Activity, ArrowUpRight, Columns3, Database, Download, Layers, ListChecks, MessageSquare, RefreshCw, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { api } from '../../api/client';
import type { SavedView } from '../../api/studio/types';
import type { TraceSummary } from '../../api/types';
import { useWorkspace } from '../../app/store';
import { toast } from '../../app/store';
import { Badge, StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Checkbox } from '../../components/ui/Checkbox';
import { DataTable } from '../../components/ui/DataTable';
import { DropdownContent, DropdownItem, DropdownMenu, DropdownTrigger } from '../../components/ui/Dropdown';
import { EmptyState } from '../../components/ui/EmptyState';
import { Select } from '../../components/ui/Input';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/ui/Overlay';
import { PageHeader } from '../../components/ui/PageHeader';
import { Segmented } from '../../components/ui/Segmented';
import { Spinner } from '../../components/ui/Spinner';
import { cn } from '../../lib/cn';
import { downloadText, toCsv, toJsonl } from '../../lib/csv';
import { formatCost, formatDateTime, formatMs, formatTokens, rangeToStartAfter, timeAgo, truncate } from '../../lib/format';
import {
  chipsToApiParams,
  matchesTrace,
  parseTraceQuery,
  traceCostUsd,
  traceFeedbackScore,
  traceLatencyMs,
  traceModel,
  traceTokens,
  type TraceScope,
  type TraceViewMode,
} from '../../lib/queryChips';
import { useQueryState } from '../../lib/useQueryState';
import { QueryBar } from './QueryBar';
import { RunsView } from './RunsView';
import { ThreadsView } from './ThreadsView';
import { AddTracesToDatasetDialog, AddTracesToQueueDialog } from './TracesDialogs';
import { TraceInspector, scoreTone } from './TraceInspector';

const HIDDEN_KEY = 'ish.traces.hiddenColumns';

function readHiddenColumns(): Set<string> {
  try {
    const raw = localStorage.getItem(HIDDEN_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === 'string') : []);
  } catch {
    return new Set();
  }
}

const COLUMN_LABELS: Record<string, string> = {
  agent: 'Agent / trace',
  input: 'Input preview',
  status: 'Status',
  latency: 'Latency',
  ttft: 'TTFT',
  tokens: 'Tokens',
  cost: 'Cost',
  feedback: 'Feedback',
  time: 'Time',
};

function FeedbackCell({ trace }: { trace: TraceSummary }) {
  const scores = trace.scores ?? [];
  const average = traceFeedbackScore(trace);
  if (!scores.length && average == null) return <span className="text-fg-3">—</span>;
  return (
    <div className="flex min-w-0 items-center gap-1">
      {scores.slice(0, 2).map((score, index) => (
        <Badge key={score.score_id ?? index} tone={scoreTone(score.value)}>
          {score.name.length > 14 ? `${score.name.slice(0, 13)}…` : score.name}: {String(score.value)}
        </Badge>
      ))}
      {scores.length > 2 && <span className="shrink-0 text-[10.5px] text-fg-3">+{scores.length - 2}</span>}
      {!scores.length && average != null && (
        <Badge tone={average < 0.5 ? 'bad' : 'ok'}>{average.toFixed(2)}</Badge>
      )}
    </div>
  );
}

function formatJsonlRows(traces: TraceSummary[]) {
  return traces.map((trace) => ({
    trace_id: trace.trace_id,
    agent_name: trace.agent_name ?? '',
    status: trace.status ?? '',
    start_time: trace.start_time ?? null,
    duration_ms: traceLatencyMs(trace),
    total_tokens: traceTokens(trace),
    cost_usd: traceCostUsd(trace),
    model: traceModel(trace),
    input: trace.input_prompt ?? '',
    output: trace.final_output ?? trace.output_preview ?? '',
    tags: trace.tags ?? [],
  }));
}

export function TracesPage() {
  const navigate = useNavigate();
  const { project } = useWorkspace();

  const [viewMode, setViewMode] = useQueryState<TraceViewMode>('view', 'traces');
  const [q, setQ] = useQueryState<string>('q', '');
  const [traceId, setTraceId] = useQueryState<string>('trace', '');
  const [range, setRange] = useQueryState<string>('range', 'all');
  const [scope, setScope] = useState<TraceScope>('any');

  const [sort, setSort] = useState<'start_time' | 'duration' | 'tokens'>('start_time');
  const [limit, setLimit] = useState(100);
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [hidden, setHidden] = useState<Set<string>>(readHiddenColumns);
  const [datasetOpen, setDatasetOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);

  const parsed = useMemo(() => parseTraceQuery(q, scope), [q, scope]);
  const hasFilters = parsed.chips.length > 0 || parsed.freeText.length > 0;

  useEffect(() => {
    setOffset(0);
  }, [q, scope, range, project, sort, limit]);

  // Clear bulk selection when the query changes.
  useEffect(() => {
    setSelected(new Set());
  }, [q, scope, range, project, viewMode]);

  const setQuery = useCallback(
    (next: string) => {
      setQ(next);
      setOffset(0);
    },
    [setQ],
  );

  const tracesQuery = useQuery({
    queryKey: ['traces', { q, scope, range, project, limit, offset, sort }],
    queryFn: () => {
      const apiParams = chipsToApiParams(parsed);
      const agentName = apiParams.agent_name ?? (project !== 'all' ? project : undefined);
      return api.traces.list({
        limit,
        offset,
        sort,
        start_after: rangeToStartAfter(range),
        ...apiParams,
        agent_name: agentName,
      });
    },
    placeholderData: keepPreviousData,
  });

  const list = useMemo(() => tracesQuery.data?.traces ?? [], [tracesQuery.data]);
  const total = tracesQuery.data?.total_count ?? 0;

  const visible = useMemo(
    () =>
      list.filter(
        (trace) => matchesTrace(trace, parsed) && (project === 'all' || !trace.agent_name || trace.agent_name === project),
      ),
    [list, parsed, project],
  );

  const rowsRef = useRef(visible);
  rowsRef.current = visible;

  // j / k navigation between traces in the current table order.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || viewMode !== 'traces') return;
      const target = event.target as HTMLElement | null;
      if (target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)) return;
      if (document.querySelector('[role="dialog"]')) return;
      const key = event.key.toLowerCase();
      if (key !== 'j' && key !== 'k') return;
      const rows = rowsRef.current;
      if (!rows.length) return;
      event.preventDefault();
      const currentIndex = rows.findIndex((row) => row.trace_id === traceId);
      const nextIndex = key === 'j' ? (currentIndex < 0 ? 0 : Math.min(rows.length - 1, currentIndex + 1)) : Math.max(0, currentIndex <= 0 ? 0 : currentIndex - 1);
      setTraceId(rows[nextIndex].trace_id);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [traceId, setTraceId, viewMode]);

  const allColumns = useMemo<ColumnDef<TraceSummary, any>[]>(
    () => [
      {
        id: 'agent',
        header: 'Agent / trace',
        size: 196,
        enableSorting: false,
        cell: ({ row }) => {
          const trace = row.original;
          return (
            <div className="min-w-0">
              <p className="truncate text-[12.5px] font-medium text-fg">{trace.agent_name || 'Agent run'}</p>
              <p className="truncate font-mono text-[10.5px] text-fg-3">{trace.trace_id}</p>
            </div>
          );
        },
      },
      {
        id: 'input',
        header: 'Input preview',
        size: 280,
        enableSorting: false,
        cell: ({ row }) => {
          const text = row.original.input_prompt || row.original.output_preview || '';
          return (
            <span className="text-[12px] text-fg-2" title={text}>
              {text ? truncate(text, 92) : <span className="text-fg-3">No prompt recorded</span>}
            </span>
          );
        },
      },
      {
        id: 'status',
        header: 'Status',
        size: 112,
        enableSorting: false,
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
      },
      {
        id: 'latency',
        header: 'Latency',
        size: 92,
        enableSorting: false,
        cell: ({ row }) => (
          <span className="font-mono text-[11.5px] tabular-nums">{formatMs(traceLatencyMs(row.original))}</span>
        ),
      },
      {
        id: 'ttft',
        header: 'TTFT',
        size: 84,
        enableSorting: false,
        cell: ({ row }) =>
          row.original.ttft_ms != null ? (
            <span className="font-mono text-[11.5px] tabular-nums">{formatMs(row.original.ttft_ms)}</span>
          ) : (
            <span className="text-fg-3">—</span>
          ),
      },
      {
        id: 'tokens',
        header: 'Tokens',
        size: 84,
        enableSorting: false,
        cell: ({ row }) => (
          <span className="font-mono text-[11.5px] tabular-nums">{formatTokens(traceTokens(row.original))}</span>
        ),
      },
      {
        id: 'cost',
        header: 'Cost',
        size: 84,
        enableSorting: false,
        cell: ({ row }) => (
          <span className="font-mono text-[11.5px] tabular-nums">{formatCost(traceCostUsd(row.original))}</span>
        ),
      },
      {
        id: 'feedback',
        header: 'Feedback',
        size: 150,
        enableSorting: false,
        cell: ({ row }) => <FeedbackCell trace={row.original} />,
      },
      {
        id: 'time',
        header: 'Time',
        size: 96,
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-[11.5px] text-fg-3" title={formatDateTime(row.original.start_time)}>
            {timeAgo(row.original.start_time)}
          </span>
        ),
      },
    ],
    [],
  );

  const visibleColumns = allColumns.filter((column) => !hidden.has(String(column.id)));
  const allColumnIds = allColumns.map((column) => String(column.id));

  const toggleColumn = (id: string) => {
    setHidden((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(HIDDEN_KEY, JSON.stringify([...next]));
      } catch {
        // ignore storage failures
      }
      return next;
    });
  };

  const selectedTraces = useMemo(() => visible.filter((trace) => selected.has(trace.trace_id)), [visible, selected]);

  const clearFilters = () => {
    setQuery('');
    setRange('all');
  };

  const applyView = (view: SavedView) => {
    setViewMode(view.viewMode);
    setQuery(view.query ?? '');
  };

  const exportTraces = (traces: TraceSummary[], format: 'jsonl' | 'csv') => {
    if (!traces.length) return;
    const rows = formatJsonlRows(traces);
    if (format === 'jsonl') {
      downloadText(`traces-${Date.now()}.jsonl`, toJsonl(rows), 'application/x-ndjson');
    } else {
      downloadText(
        `traces-${Date.now()}.csv`,
        toCsv(rows, ['trace_id', 'agent_name', 'status', 'start_time', 'duration_ms', 'total_tokens', 'cost_usd', 'model', 'input', 'output', 'tags']),
        'text/csv',
      );
    }
    toast(`Exported ${traces.length} trace${traces.length === 1 ? '' : 's'}`, { tone: 'success' });
  };

  const refresh = () => {
    void tracesQuery.refetch();
  };

  return (
    <div>
      <PageHeader
        title="Traces & Threads"
        description="Search runs and spans, read full transcripts, and follow every agent step from prompt to output."
        actions={
          <Button variant="secondary" size="sm" onClick={refresh}>
            <RefreshCw className={cn('h-3.5 w-3.5', tracesQuery.isFetching && 'animate-spin')} /> Refresh
          </Button>
        }
      />

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <Segmented
          ariaLabel="Trace view mode"
          size="md"
          value={viewMode}
          onChange={(next) => setViewMode(next)}
          options={[
            { value: 'threads', label: 'Threads', icon: <MessageSquare className="h-3.5 w-3.5" /> },
            { value: 'traces', label: 'Traces', icon: <Activity className="h-3.5 w-3.5" /> },
            { value: 'runs', label: 'All Runs', icon: <Layers className="h-3.5 w-3.5" /> },
          ]}
        />
        <p className="text-[11.5px] text-fg-3">
          Press <span className="kbd">j</span> / <span className="kbd">k</span> to move between traces, <span className="kbd">Esc</span> to close the inspector.
        </p>
      </div>

      <QueryBar
        value={q}
        onChange={setQuery}
        scope={scope}
        onScopeChange={setScope}
        viewMode={viewMode}
        onApplyView={applyView}
      />

      {viewMode === 'threads' && <ThreadsView onInspect={(id) => setTraceId(id)} />}
      {viewMode === 'runs' && (
        <RunsView query={parsed} range={range} project={project} onInspect={(id) => setTraceId(id)} />
      )}

      {viewMode === 'traces' && (
        <div>
          {traceId && !visible.some((trace) => trace.trace_id === traceId) && !tracesQuery.isLoading ? (
            <div className="mb-2 rounded-lg border border-line bg-surface-2/60 px-3 py-1.5 text-[11.5px] text-fg-3">
              Inspecting trace <span className="font-mono text-fg-2">{traceId}</span> from a shared link.
            </div>
          ) : null}

          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            <Select
              aria-label="Time range"
              value={range}
              onChange={(event) => setRange(event.target.value)}
              className="w-[116px]"
            >
              <option value="all">All time</option>
              <option value="1h">Last hour</option>
              <option value="24h">Last 24 h</option>
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
            </Select>
            <Select
              aria-label="Sort traces"
              value={sort}
              onChange={(event) => setSort(event.target.value as 'start_time' | 'duration' | 'tokens')}
              className="w-[136px]"
            >
              <option value="start_time">Newest first</option>
              <option value="duration">Longest first</option>
              <option value="tokens">Most tokens</option>
            </Select>
            {project !== 'all' && <Badge tone="outline">Project: {project}</Badge>}
            <span className="text-[11.5px] text-fg-3">
              {tracesQuery.isFetching && !tracesQuery.isLoading ? 'Refreshing… ' : ''}
              {total} trace{total === 1 ? '' : 's'}
              {visible.length !== list.length ? ` · ${visible.length} shown after chip filters` : ''}
            </span>
            <span className="flex-1" />
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="secondary" size="sm" disabled={hidden.size === allColumnIds.length}>
                  <Columns3 className="h-3.5 w-3.5" /> Columns
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-60">
                <p className="mb-2 text-xs font-semibold text-fg">Visible columns</p>
                <div className="space-y-1.5">
                  {allColumnIds.map((id) => (
                    <label key={id} className="flex cursor-pointer items-center gap-2 text-xs text-fg-2">
                      <Checkbox
                        checked={!hidden.has(id)}
                        onCheckedChange={() => toggleColumn(id)}
                        aria-label={`Toggle ${COLUMN_LABELS[id] ?? id} column`}
                      />
                      {COLUMN_LABELS[id] ?? id}
                    </label>
                  ))}
                </div>
                <div className="mt-2 border-t border-line pt-2">
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => {
                      setHidden(new Set());
                      try {
                        localStorage.removeItem(HIDDEN_KEY);
                      } catch {
                        // ignore
                      }
                    }}
                  >
                    Show all columns
                  </Button>
                </div>
              </PopoverContent>
            </Popover>
            <DropdownMenu>
              <DropdownTrigger asChild>
                <Button variant="secondary" size="sm" disabled={!list.length}>
                  <Download className="h-3.5 w-3.5" /> Export
                </Button>
              </DropdownTrigger>
              <DropdownContent align="end">
                <DropdownItem onSelect={() => exportTraces(visible, 'jsonl')}>Export visible as JSONL</DropdownItem>
                <DropdownItem onSelect={() => exportTraces(visible, 'csv')}>Export visible as CSV</DropdownItem>
              </DropdownContent>
            </DropdownMenu>
          </div>

          {selected.size > 0 && (
            <div className="mb-2 flex flex-wrap items-center gap-2 rounded-xl border border-accent/30 bg-accent-soft/50 px-3 py-2">
              <span className="text-xs font-medium text-fg">{selected.size} selected</span>
              <Button variant="secondary" size="sm" onClick={() => setDatasetOpen(true)}>
                <Database className="h-3.5 w-3.5" /> Add to dataset
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setQueueOpen(true)}>
                <ListChecks className="h-3.5 w-3.5" /> Add to queue
              </Button>
              <DropdownMenu>
                <DropdownTrigger asChild>
                  <Button variant="secondary" size="sm">
                    <Download className="h-3.5 w-3.5" /> Export selected
                  </Button>
                </DropdownTrigger>
                <DropdownContent align="start">
                  <DropdownItem onSelect={() => exportTraces(selectedTraces, 'jsonl')}>Selected as JSONL</DropdownItem>
                  <DropdownItem onSelect={() => exportTraces(selectedTraces, 'csv')}>Selected as CSV</DropdownItem>
                </DropdownContent>
              </DropdownMenu>
              <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
                <X className="h-3.5 w-3.5" /> Clear selection
              </Button>
            </div>
          )}

          {tracesQuery.isLoading ? (
            <div className="card flex justify-center py-16">
              <Spinner label="Loading traces…" />
            </div>
          ) : tracesQuery.isError && !tracesQuery.data ? (
            <div className="card p-5">
              <EmptyState
                icon={<RefreshCw className="h-4 w-4" />}
                title="Could not load traces"
                description={tracesQuery.error instanceof Error ? tracesQuery.error.message : 'ish-server did not respond.'}
                action={
                  <Button variant="secondary" size="sm" onClick={refresh}>
                    Retry
                  </Button>
                }
              />
            </div>
          ) : (
            <>
              <div className="space-y-2 md:hidden">
                {visible.length === 0 ? (
                  <div className="card p-4">
                    <EmptyState
                      compact
                      title="No traces match these filters"
                      description="Try removing a chip or widening the time range."
                      action={
                        <Button variant="secondary" size="sm" onClick={clearFilters}>
                          Clear filters
                        </Button>
                      }
                    />
                  </div>
                ) : (
                  visible.map((trace) => {
                    const input = trace.input_prompt || trace.output_preview || '';
                    return (
                      <button
                        key={trace.trace_id}
                        type="button"
                        onClick={() => setTraceId(trace.trace_id)}
                        className={cn(
                          'card block w-full p-3 text-left transition-colors hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                          trace.trace_id === traceId && 'border-accent/50 bg-accent-soft/30',
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="min-w-0 truncate text-[12.5px] font-medium text-fg">{trace.agent_name || 'Agent run'}</span>
                          <StatusBadge status={trace.status} />
                        </div>
                        <p className="mt-1 line-clamp-2 break-words text-[12px] text-fg-2">
                          {input ? truncate(input, 140) : <span className="text-fg-3">No prompt recorded</span>}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-fg-3">
                          <span>{formatMs(traceLatencyMs(trace))}</span>
                          <span>{formatTokens(traceTokens(trace))} tokens</span>
                          {trace.model ? <span className="truncate">{trace.model}</span> : null}
                          <span className="ml-auto font-mono text-[10px] text-fg-3">{trace.trace_id.slice(0, 8)}</span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
              <div className="hidden md:block">
              <DataTable
                data={visible}
                columns={visibleColumns}
                getRowId={(trace) => trace.trace_id}
                onRowClick={(trace) => setTraceId(trace.trace_id)}
                rowClassName={(trace) => (trace.trace_id === traceId ? 'bg-accent-soft/40' : undefined)}
                selectedIds={selected}
                onSelectedIdsChange={setSelected}
                maxHeight="calc(100vh - 380px)"
                estimateRowHeight={46}
                ariaLabel="Traces"
                empty={
                  hasFilters || range !== 'all' || project !== 'all' ? (
                    <EmptyState
                      compact
                      title="No traces match these filters"
                      description="Try removing a chip or widening the time range."
                      action={
                        <Button variant="secondary" size="sm" onClick={clearFilters}>
                          Clear filters
                        </Button>
                      }
                    />
                  ) : (
                    <EmptyState
                      compact
                      icon={<Activity className="h-4 w-4" />}
                      title="No traces yet"
                      description="Record a run from the Playground or send traces to ish-server, then refresh."
                      action={
                        <Button variant="primary" size="sm" onClick={() => navigate({ to: '/playground' } as never)}>
                          Open Playground <ArrowUpRight className="h-3.5 w-3.5" />
                        </Button>
                      }
                    />
                  )
                }
              />
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-fg-3">
                <span>
                  Showing {total ? offset + 1 : 0}–{Math.min(offset + list.length, total)} of {total} traces
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Select
                    aria-label="Rows per page"
                    value={String(limit)}
                    onChange={(event) => setLimit(Number(event.target.value))}
                    className="w-[112px]"
                  >
                    {[50, 100, 250, 500].map((size) => (
                      <option key={size} value={size}>
                        {size} per page
                      </option>
                    ))}
                  </Select>
                  <Button variant="secondary" size="sm" disabled={offset <= 0} onClick={() => setOffset(Math.max(0, offset - limit))}>
                    Previous
                  </Button>
                  <Button variant="secondary" size="sm" disabled={offset + limit >= total} onClick={() => setOffset(offset + limit)}>
                    Next
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      <AddTracesToDatasetDialog
        open={datasetOpen}
        onOpenChange={setDatasetOpen}
        traces={selectedTraces}
        onDone={() => setSelected(new Set())}
      />
      <AddTracesToQueueDialog
        open={queueOpen}
        onOpenChange={setQueueOpen}
        traces={selectedTraces}
        onDone={() => setSelected(new Set())}
      />
      <TraceInspector traceId={traceId || null} onOpenChange={(open) => { if (!open) setTraceId(''); }} />
    </div>
  );
}
