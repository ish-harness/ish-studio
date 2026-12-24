import { useQuery } from '@tanstack/react-query';
import { Activity, Coins, Gauge, Hash, RefreshCw, TrendingUp } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../../api/client';
import type { AnalyticsAgentRow } from '../../api/types';
import { useWorkspace } from '../../app/store';
import { Button } from '../../components/ui/Button';
import { Card, SectionHeader } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { Select } from '../../components/ui/Input';
import { MetricCard } from '../../components/ui/MetricCard';
import { PageHeader } from '../../components/ui/PageHeader';
import { Spinner } from '../../components/ui/Spinner';
import { cn } from '../../lib/cn';
import { formatCost, formatMs, formatNumber, formatPercent, formatTokens, rangeToStartAfter } from '../../lib/format';
import {
  isErrorTrace,
  traceCostUsd,
  traceFeedbackScore,
  traceLatencyMs,
  traceModel,
  traceTokens,
} from '../../lib/queryChips';
import { useQueryState } from '../../lib/useQueryState';
import { flattenSpans, isSpanFailed, percentile, traceSpansOf } from '../traces/spanUtils';

const COLORS = {
  accent: 'rgb(var(--c-accent))',
  ok: 'rgb(var(--c-ok))',
  bad: 'rgb(var(--c-bad))',
  warn: 'rgb(var(--c-warn))',
  info: 'rgb(var(--c-info))',
  violet: 'rgb(var(--c-violet))',
  grid: 'rgb(var(--c-line))',
  tick: 'rgb(var(--c-fg-3))',
};

const TOOLTIP_STYLE = {
  background: 'rgb(var(--c-surface))',
  border: '1px solid rgb(var(--c-line))',
  borderRadius: 8,
  fontSize: 11,
  color: 'rgb(var(--c-fg))',
  boxShadow: '0 8px 20px rgb(16 24 40 / 0.12)',
};

const LATENCY_BUCKETS: { label: string; max: number }[] = [
  { label: '<0.5s', max: 500 },
  { label: '0.5–1s', max: 1000 },
  { label: '1–2s', max: 2000 },
  { label: '2–5s', max: 5000 },
  { label: '5–10s', max: 10000 },
  { label: '10–30s', max: 30000 },
  { label: '>30s', max: Infinity },
];

function bucketLabel(seconds: number, range: string): string {
  const date = new Date(seconds * 1000);
  if (range === '1h' || range === '24h') {
    return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function bucketKeyMs(seconds: number, range: string): number {
  const date = new Date(seconds * 1000);
  if (range === '1h' || range === '24h') date.setMinutes(0, 0, 0);
  else date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function ChartCard({
  title,
  description,
  action,
  children,
  className,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn('min-w-0 p-4', className)}>
      <SectionHeader title={title} description={description} actions={action} />
      <div className="mt-3 min-w-0">{children}</div>
    </Card>
  );
}

function NoData({ label }: { label: string }) {
  return (
    <div className="flex h-[200px] items-center justify-center rounded-lg border border-dashed border-line-strong/70 bg-surface-2/40 px-4 text-center text-xs text-fg-3">
      {label}
    </div>
  );
}

function TableScroll({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-line" tabIndex={0} role="region" aria-label={label}>
      {children}
    </div>
  );
}

interface AgentRow {
  agent_name: string;
  traces: number;
  passed: number;
  failed: number;
  mean_latency_ms: number;
  tokens: number;
  cost_usd: number;
}

export function AnalyticsPage() {
  const { project } = useWorkspace();
  const [range, setRange] = useQueryState<string>('range', '7d');
  const [group, setGroup] = useQueryState<string>('group', 'agent');

  const analyticsQuery = useQuery({
    queryKey: ['analytics', range],
    queryFn: () => api.analytics.get({ start_after: rangeToStartAfter(range) }),
  });
  const tracesQuery = useQuery({
    queryKey: ['analytics', 'traces', range, project],
    queryFn: () =>
      api.traces.list({
        limit: 200,
        sort: 'start_time',
        start_after: rangeToStartAfter(range),
        agent_name: project !== 'all' ? project : undefined,
      }),
  });

  const analytics = analyticsQuery.data;
  const traces = useMemo(() => tracesQuery.data?.traces ?? [], [tracesQuery.data]);

  const toolTraceIds = useMemo(() => traces.slice(0, 12).map((trace) => trace.trace_id), [traces]);
  const toolsQuery = useQuery({
    queryKey: ['analytics', 'tools', range, project, toolTraceIds.join(',')],
    queryFn: async () => {
      const settled = await Promise.allSettled(toolTraceIds.map((id) => api.traces.get(id)));
      const map = new Map<string, { tool: string; calls: number; errors: number; totalMs: number }>();
      for (const result of settled) {
        if (result.status !== 'fulfilled') continue;
        for (const span of flattenSpans(traceSpansOf(result.value))) {
          const type = String(span.entity_type ?? '').toLowerCase();
          if (!['tool', 'retriever'].includes(type)) continue;
          const name = span.name || type;
          const entry = map.get(name) ?? { tool: name, calls: 0, errors: 0, totalMs: 0 };
          entry.calls += 1;
          if (isSpanFailed(span)) entry.errors += 1;
          entry.totalMs += span.duration_ms ?? 0;
          map.set(name, entry);
        }
      }
      return [...map.values()]
        .map((entry) => ({
          ...entry,
          errorRate: entry.calls ? entry.errors / entry.calls : 0,
          avgMs: entry.calls ? entry.totalMs / entry.calls : 0,
        }))
        .sort((a, b) => b.calls - a.calls);
    },
    enabled: toolTraceIds.length > 0,
    staleTime: 30000,
  });
  const toolRows = toolsQuery.data ?? [];

  /* ------------------------------- KPIs -------------------------------- */

  const totalTraces = analytics?.total_traces ?? tracesQuery.data?.total_count ?? traces.length;
  const failedTraces = analytics?.failed_traces ?? traces.filter(isErrorTrace).length;
  const errorRate = analytics?.error_rate ?? (totalTraces ? failedTraces / totalTraces : 0);
  const tokens = analytics?.tokens_processed ?? analytics?.total_tokens ?? traces.reduce((sum, trace) => sum + traceTokens(trace), 0);
  const cost = analytics?.total_cost_usd ?? traces.reduce((sum, trace) => sum + traceCostUsd(trace), 0);
  const cacheRatio = analytics?.prompt_cache_hit_ratio ?? null;

  /* ------------------------------ Latency ------------------------------- */

  const latencies = useMemo(() => traces.map(traceLatencyMs).filter((value) => value > 0), [traces]);
  const p50 = latencies.length ? percentile(latencies, 50) : analytics?.latency?.p50_ms ?? 0;
  const p95 = latencies.length ? percentile(latencies, 95) : analytics?.latency?.p95_ms ?? 0;
  const p99 = latencies.length ? percentile(latencies, 99) : analytics?.latency?.p99_ms ?? 0;
  const hasLatency = latencies.length > 0 || analytics?.latency?.p95_ms != null;

  const histogramData = useMemo(
    () =>
      LATENCY_BUCKETS.map((bucket) => ({
        label: bucket.label,
        count: latencies.filter((value) => (bucket.max === Infinity ? value >= 30000 : value < bucket.max && value >= (LATENCY_BUCKETS[LATENCY_BUCKETS.indexOf(bucket) - 1]?.max ?? 0))).length,
      })),
    [latencies],
  );

  /* ------------------------------ Volume -------------------------------- */

  const volumeData = useMemo(
    () =>
      [...(analytics?.volume ?? [])]
        .sort((a, b) => a.bucket_start - b.bucket_start)
        .map((bucket) => ({
          label: bucketLabel(bucket.bucket_start, range),
          traces: Number(bucket.traces ?? 0),
          tokens: Number(bucket.tokens ?? 0),
        })),
    [analytics, range],
  );

  /* ---------------------------- Cost by model --------------------------- */

  const modelRows = useMemo(
    () => [...(analytics?.models ?? [])].sort((a, b) => Number(b.cost_usd ?? 0) - Number(a.cost_usd ?? 0)),
    [analytics],
  );
  const modelChart = modelRows.map((model) => ({
    label: model.model,
    cost: Number(model.cost_usd ?? 0),
    tokens: Number(model.tokens ?? 0),
  }));

  /* --------------------------- Feedback trend --------------------------- */

  const feedbackData = useMemo(() => {
    const buckets = new Map<number, { sum: number; count: number }>();
    for (const trace of traces) {
      const score = traceFeedbackScore(trace);
      if (score == null || !trace.start_time) continue;
      const key = bucketKeyMs(trace.start_time, range);
      const entry = buckets.get(key) ?? { sum: 0, count: 0 };
      entry.sum += score;
      entry.count += 1;
      buckets.set(key, entry);
    }
    return [...buckets.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([key, entry]) => ({
        label: bucketLabel(key / 1000, range),
        score: Number((entry.sum / entry.count).toFixed(2)),
      }));
  }, [traces, range]);

  /* ------------------------------ Groups -------------------------------- */

  const groupData = useMemo(() => {
    const map = new Map<string, { group: string; traces: number; errors: number; totalMs: number; tokens: number; cost: number }>();
    for (const trace of traces) {
      const key =
        group === 'model' ? traceModel(trace) || 'unknown' : group === 'status' ? trace.status || 'unknown' : trace.agent_name || 'unknown';
      const entry = map.get(key) ?? { group: key, traces: 0, errors: 0, totalMs: 0, tokens: 0, cost: 0 };
      entry.traces += 1;
      if (isErrorTrace(trace)) entry.errors += 1;
      entry.totalMs += traceLatencyMs(trace);
      entry.tokens += traceTokens(trace);
      entry.cost += traceCostUsd(trace);
      map.set(key, entry);
    }
    return [...map.values()]
      .map((entry) => ({
        ...entry,
        errorRate: entry.traces ? entry.errors / entry.traces : 0,
        avgMs: entry.traces ? entry.totalMs / entry.traces : 0,
      }))
      .sort((a, b) => b.traces - a.traces);
  }, [traces, group]);

  const agentRows = useMemo<AgentRow[]>(() => {
    if (project === 'all' && analytics?.agents?.length) {
      return [...analytics.agents]
        .map((agent: AnalyticsAgentRow) => ({
          agent_name: agent.agent_name,
          traces: Number(agent.traces ?? 0),
          passed: Number(agent.passed ?? 0),
          failed: Number(agent.failed ?? 0),
          mean_latency_ms: Number(agent.mean_latency_ms ?? 0),
          tokens: Number(agent.tokens ?? 0),
          cost_usd: Number(agent.cost_usd ?? 0),
        }))
        .sort((a, b) => b.traces - a.traces);
    }
    return groupData
      .map((entry) => ({
        agent_name: entry.group,
        traces: entry.traces,
        passed: Math.max(0, entry.traces - entry.errors),
        failed: entry.errors,
        mean_latency_ms: entry.avgMs,
        tokens: entry.tokens,
        cost_usd: entry.cost,
      }))
      .sort((a, b) => b.traces - a.traces);
  }, [analytics, project, groupData]);

  const bothFailed = analyticsQuery.isError && tracesQuery.isError;
  const initialLoading = analyticsQuery.isLoading && tracesQuery.isLoading;
  const groupLabels: Record<string, string> = { agent: 'agent', model: 'model', status: 'status' };

  return (
    <div>
      <PageHeader
        title="Analytics"
        description="Monitor trace volume, latency, spend, and feedback across your agents and models."
        actions={
          <>
            <Select aria-label="Group breakdown by" value={group} onChange={(event) => setGroup(event.target.value)} className="w-[128px]">
              <option value="agent">By agent</option>
              <option value="model">By model</option>
              <option value="status">By status</option>
            </Select>
            <Select aria-label="Time range" value={range} onChange={(event) => setRange(event.target.value)} className="w-[124px]">
              <option value="1h">Last hour</option>
              <option value="24h">Last 24 h</option>
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
              <option value="all">All time</option>
            </Select>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void analyticsQuery.refetch();
                void tracesQuery.refetch();
              }}
            >
              <RefreshCw className={cn('h-3.5 w-3.5', (analyticsQuery.isFetching || tracesQuery.isFetching) && 'animate-spin')} /> Refresh
            </Button>
          </>
        }
      />

      {project !== 'all' && (
        <p className="mb-3 inline-flex rounded-lg border border-line bg-surface-2 px-2.5 py-1 text-[11.5px] text-fg-3">
          Project filter: <span className="ml-1 font-medium text-fg">{project}</span>
        </p>
      )}

      {bothFailed ? (
        <Card className="p-5">
          <EmptyState
            icon={<RefreshCw className="h-4 w-4" />}
            title="Could not load analytics"
            description={
              analyticsQuery.error instanceof Error ? analyticsQuery.error.message : 'ish-server did not return analytics data.'
            }
            action={
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  void analyticsQuery.refetch();
                  void tracesQuery.refetch();
                }}
              >
                Retry
              </Button>
            }
          />
        </Card>
      ) : initialLoading ? (
        <Card className="flex justify-center py-16">
          <Spinner label="Loading analytics…" />
        </Card>
      ) : (
        <div className="space-y-3">
          {(analyticsQuery.isError || tracesQuery.isError) && (
            <p className="rounded-lg border border-warn/30 bg-warn-soft px-3 py-2 text-[11.5px] text-warn">
              Some analytics data could not be loaded. Showing the data that is available.
            </p>
          )}

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
            <MetricCard label="Total traces" value={formatNumber(totalTraces)} icon={<Activity className="h-4 w-4" />} hint="Runs recorded in range" />
            <MetricCard label="Failed traces" value={formatNumber(failedTraces)} icon={<Hash className="h-4 w-4" />} hint="Error or failed status" />
            <MetricCard
              label="Error rate"
              value={formatPercent(errorRate)}
              icon={<Gauge className="h-4 w-4" />}
              hint="Failed traces / total"
            />
            <MetricCard label="Total tokens" value={formatTokens(tokens)} icon={<TrendingUp className="h-4 w-4" />} hint="Prompt + completion" />
            <MetricCard label="Total cost" value={formatCost(cost)} icon={<Coins className="h-4 w-4" />} hint="Estimated model spend" />
            <MetricCard
              label="Prompt cache hit"
              value={cacheRatio == null ? '—' : formatPercent(cacheRatio)}
              icon={<Activity className="h-4 w-4" />}
              hint="Cached prompt tokens"
            />
          </div>

          <ChartCard
            title="Trace and token volume"
            description="Time-bucketed activity from the analytics endpoint."
          >
            {volumeData.length ? (
              <div className="h-[250px] w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={volumeData} margin={{ top: 6, right: 6, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={COLORS.grid} vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 10, fill: COLORS.tick }} tickLine={false} axisLine={{ stroke: COLORS.grid }} minTickGap={20} />
                    <YAxis yAxisId="traces" allowDecimals={false} tick={{ fontSize: 10, fill: COLORS.tick }} tickLine={false} axisLine={false} width={34} />
                    <YAxis
                      yAxisId="tokens"
                      orientation="right"
                      tick={{ fontSize: 10, fill: COLORS.tick }}
                      tickLine={false}
                      axisLine={false}
                      width={46}
                      tickFormatter={(value) => formatTokens(Number(value))}
                    />
                    <RechartsTooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: 'rgb(var(--c-surface-3) / 0.6)' }} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar yAxisId="traces" dataKey="traces" name="Traces" fill={COLORS.info} radius={[3, 3, 0, 0]} maxBarSize={18} />
                    <Area yAxisId="tokens" type="monotone" dataKey="tokens" name="Tokens" stroke={COLORS.accent} fill={COLORS.accent} fillOpacity={0.14} strokeWidth={2} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <NoData label="No trace volume recorded in this time range." />
            )}
          </ChartCard>

          <div className="grid gap-3 lg:grid-cols-2">
            <ChartCard
              title="Latency distribution"
              description="Durations of traces in the selected range."
              action={
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['P50', p50],
                      ['P95', p95],
                      ['P99', p99],
                    ] as [string, number][]
                  ).map(([label, value]) => (
                    <span key={label} className="inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-1.5 py-0.5 text-[10.5px]">
                      <span className="font-semibold uppercase tracking-wide text-fg-3">{label}</span>
                      <span className="font-mono tabular-nums text-fg">{hasLatency ? formatMs(value) : '—'}</span>
                    </span>
                  ))}
                </div>
              }
            >
              {hasLatency ? (
                <div className="h-[220px] w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={histogramData} margin={{ top: 6, right: 6, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke={COLORS.grid} vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 10, fill: COLORS.tick }} tickLine={false} axisLine={{ stroke: COLORS.grid }} interval={0} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: COLORS.tick }} tickLine={false} axisLine={false} width={30} />
                      <RechartsTooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: 'rgb(var(--c-surface-3) / 0.6)' }} />
                      <Bar dataKey="count" name="Traces" fill={COLORS.violet} radius={[3, 3, 0, 0]} maxBarSize={40} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <NoData label="No latency data recorded in this time range." />
              )}
            </ChartCard>

            <ChartCard title="Cost by model" description="Estimated spend per model in the selected range.">
              {modelChart.length ? (
                <>
                  <div style={{ height: Math.max(180, modelChart.length * 36 + 30) }} className="w-full min-w-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={modelChart} layout="vertical" margin={{ top: 4, right: 18, left: 8, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={COLORS.grid} horizontal={false} />
                        <XAxis
                          type="number"
                          tick={{ fontSize: 10, fill: COLORS.tick }}
                          tickLine={false}
                          axisLine={{ stroke: COLORS.grid }}
                          tickFormatter={(value) => formatCost(Number(value))}
                        />
                        <YAxis type="category" dataKey="label" width={110} tick={{ fontSize: 10, fill: COLORS.tick }} tickLine={false} axisLine={false} />
                        <RechartsTooltip
                          contentStyle={TOOLTIP_STYLE}
                          cursor={{ fill: 'rgb(var(--c-surface-3) / 0.6)' }}
                          formatter={(value: unknown) => formatCost(Number(value))}
                        />
                        <Bar dataKey="cost" name="Cost" fill={COLORS.ok} radius={[0, 3, 3, 0]} maxBarSize={16} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="mt-2 overflow-x-auto">
                    <table className="table-base">
                      <thead>
                        <tr>
                          <th>Model</th>
                          <th>Tokens</th>
                          <th>Cost</th>
                        </tr>
                      </thead>
                      <tbody>
                        {modelRows.map((model) => (
                          <tr key={model.model}>
                            <td className="font-medium text-fg">{model.model}</td>
                            <td>{formatTokens(model.tokens)}</td>
                            <td>{formatCost(model.cost_usd)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <NoData label="No model usage recorded in this time range." />
              )}
            </ChartCard>
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <ChartCard title="Feedback score trend" description="Average trace feedback over time.">
              {feedbackData.length ? (
                <div className="h-[220px] w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={feedbackData} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke={COLORS.grid} vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 10, fill: COLORS.tick }} tickLine={false} axisLine={{ stroke: COLORS.grid }} minTickGap={18} />
                      <YAxis tick={{ fontSize: 10, fill: COLORS.tick }} tickLine={false} axisLine={false} width={30} />
                      <RechartsTooltip contentStyle={TOOLTIP_STYLE} />
                      <Line type="monotone" dataKey="score" name="Avg feedback" stroke={COLORS.warn} strokeWidth={2} dot={{ r: 3 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <NoData label="No feedback recorded yet. Add scores from the trace inspector." />
              )}
            </ChartCard>

            <ChartCard
              title="Top tools"
              description={
                toolRows.length
                  ? `Calls from the latest ${Math.min(12, traces.length)} traces in range.`
                  : 'Tool and retriever spans from recent traces.'
              }
            >
              {toolsQuery.isLoading ? (
                <div className="flex h-[200px] items-center justify-center">
                  <Spinner label="Scanning spans…" />
                </div>
              ) : toolRows.length ? (
                <TableScroll label="Top tools">
                  <table className="table-base">
                    <thead>
                      <tr>
                        <th>Tool</th>
                        <th>Calls</th>
                        <th>Errors</th>
                        <th>Error rate</th>
                        <th>Avg latency</th>
                      </tr>
                    </thead>
                    <tbody>
                      {toolRows.slice(0, 8).map((tool) => (
                        <tr key={tool.tool}>
                          <td className="font-medium text-fg">{tool.tool}</td>
                          <td>{formatNumber(tool.calls)}</td>
                          <td>{formatNumber(tool.errors)}</td>
                          <td>{formatPercent(tool.errorRate)}</td>
                          <td>{formatMs(tool.avgMs)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableScroll>
              ) : (
                <div className="flex h-[200px] items-center justify-center rounded-lg border border-dashed border-line-strong/70 bg-surface-2/40 px-4 text-center text-xs text-fg-3">
                  No tool spans found in the latest traces for this range.
                </div>
              )}
            </ChartCard>
          </div>

          <ChartCard
            title="Top agents"
            description={
              project === 'all' && analytics?.agents?.length
                ? 'Pass, error, and cost totals from the analytics endpoint.'
                : 'Aggregated from traces in this range.'
            }
          >
            {agentRows.length ? (
              <TableScroll label="Top agents">
                <table className="table-base">
                  <thead>
                    <tr>
                      <th>Agent</th>
                      <th>Runs</th>
                      <th>Passed</th>
                      <th>Errors</th>
                      <th>Mean latency</th>
                      <th>Tokens</th>
                      <th>Cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {agentRows.map((agent) => (
                      <tr key={agent.agent_name}>
                        <td className="font-medium text-fg">{agent.agent_name}</td>
                        <td>{formatNumber(agent.traces)}</td>
                        <td>{formatNumber(agent.passed)}</td>
                        <td className={agent.failed > 0 ? 'text-bad' : undefined}>{formatNumber(agent.failed)}</td>
                        <td>{formatMs(agent.mean_latency_ms)}</td>
                        <td>{formatTokens(agent.tokens)}</td>
                        <td>{formatCost(agent.cost_usd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            ) : (
              <NoData label="No agent activity in this time range." />
            )}
          </ChartCard>

          <ChartCard
            title={`Breakdown by ${groupLabels[group] ?? group}`}
            description="Grouped from up to 200 recent traces in the selected range."
            action={
              <Select aria-label="Group breakdown by" value={group} onChange={(event) => setGroup(event.target.value)} className="w-[128px]">
                <option value="agent">By agent</option>
                <option value="model">By model</option>
                <option value="status">By status</option>
              </Select>
            }
          >
            {groupData.length ? (
              <TableScroll label={`Breakdown by ${groupLabels[group] ?? group}`}>
                <table className="table-base">
                  <thead>
                    <tr>
                      <th>{groupLabels[group] ?? group}</th>
                      <th>Traces</th>
                      <th>Errors</th>
                      <th>Error rate</th>
                      <th>Avg latency</th>
                      <th>Tokens</th>
                      <th>Cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {groupData.map((entry) => (
                      <tr key={entry.group}>
                        <td className="font-medium text-fg">{entry.group}</td>
                        <td>{formatNumber(entry.traces)}</td>
                        <td className={entry.errors > 0 ? 'text-bad' : undefined}>{formatNumber(entry.errors)}</td>
                        <td>{formatPercent(entry.errorRate)}</td>
                        <td>{formatMs(entry.avgMs)}</td>
                        <td>{formatTokens(entry.tokens)}</td>
                        <td>{formatCost(entry.cost)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            ) : (
              <NoData label="No traces available for a breakdown in this range." />
            )}
          </ChartCard>
        </div>
      )}
    </div>
  );
}
