import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { ArrowUpRight, ExternalLink, Lightbulb, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../api/client';
import { decide, tryParseJsonFromText } from '../../api/decide';
import { useRepoList } from '../../api/studio/hooks';
import { insightsRepo } from '../../api/studio/repos';
import type { InsightReport } from '../../api/studio/types';
import type { TraceSummary } from '../../api/types';
import { toast, useWorkspace } from '../../app/store';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { Field, Select } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { Spinner } from '../../components/ui/Spinner';
import { cn } from '../../lib/cn';
import { formatDate, formatDateTime, formatNumber, formatPercent } from '../../lib/format';
import { uid } from '../../lib/id';
import { rangeToStartAfter } from '../../lib/format';
import {
  buildTracePrompt,
  clustersToReport,
  heuristicRawClusters,
  normalizeRawClusters,
  type RawInsightCluster,
} from './clusterUtils';

const RANGE_OPTIONS: { value: InsightReport['range']; label: string }[] = [
  { value: '24h', label: 'Last 24 hours' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: 'all', label: 'All time' },
];

function failureTone(rate: number): 'ok' | 'warn' | 'bad' {
  if (rate >= 0.25) return 'bad';
  if (rate >= 0.05) return 'warn';
  return 'ok';
}

export function InsightsPage() {
  const navigate = useNavigate();
  const workspace = useWorkspace();
  const { items: reports, loading: reportsLoading } = useRepoList(insightsRepo);

  const [range, setRange] = useState<InsightReport['range']>('7d');
  const [agent, setAgent] = useState(() => (workspace.project !== 'all' ? workspace.project : ''));
  const [reportId, setReportId] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<InsightReport | null>(null);

  // Follow the workspace project selector when it changes.
  useEffect(() => {
    setAgent(workspace.project !== 'all' ? workspace.project : '');
  }, [workspace.project]);

  // Agent names come from the latest traces so the filter stays in sync with the server.
  const metaQuery = useQuery({
    queryKey: ['insights', 'agent-names'],
    queryFn: () => api.traces.list({ limit: 100, sort: 'start_time' }),
    staleTime: 60000,
  });
  const agentNames = useMemo(() => {
    const names = new Set<string>();
    for (const trace of metaQuery.data?.traces ?? []) if (trace.agent_name) names.add(trace.agent_name);
    for (const name of metaQuery.data?.agents ?? []) names.add(name);
    if (agent) names.add(agent);
    return [...names].sort();
  }, [metaQuery.data, agent]);

  const sortedReports = useMemo(() => [...reports].sort((a, b) => b.createdAt - a.createdAt), [reports]);
  const selected = sortedReports.find((report) => report.id === reportId) ?? sortedReports[0];

  const runAnalysis = async () => {
    if (running) return;
    setRunning(true);
    setError('');
    try {
      const startAfter = rangeToStartAfter(range);
      const response = await api.traces.list({
        limit: 100,
        sort: 'start_time',
        ...(startAfter ? { start_after: startAfter } : {}),
      });
      const all: TraceSummary[] = response.traces ?? [];
      const traces = agent ? all.filter((trace) => trace.agent_name === agent) : all;
      if (!traces.length) {
        setError(
          agent
            ? `No traces found for “${agent}” in this time range. Widen the range or pick another agent.`
            : 'No traces found in this time range. Run the agent or widen the range.',
        );
        return;
      }

      let parsed: { summary?: string; clusters: RawInsightCluster[] } | null = null;
      let usedHeuristic = false;

      try {
        const prompt = buildTracePrompt(traces, agent || undefined);
        const result = await decide({ prompt, response_format: 'json', temperature: 0.1 });
        const json = tryParseJsonFromText(result.text);
        const clusters = json ? normalizeRawClusters(json) : [];
        if (clusters.length) {
          const summary =
            json && typeof json === 'object' && !Array.isArray(json) && typeof (json as Record<string, unknown>).summary === 'string'
              ? String((json as Record<string, unknown>).summary)
              : undefined;
          parsed = { summary, clusters };
        }
      } catch {
        parsed = null;
      }

      if (!parsed) {
        usedHeuristic = true;
        parsed = { clusters: heuristicRawClusters(traces) };
      }

      const { summary, clusters } = clustersToReport(parsed, traces);
      const stamp = new Date().toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      const report: InsightReport = {
        id: uid('insight'),
        name: `${agent || 'All agents'} · ${range.toUpperCase()} · ${stamp}`,
        createdAt: Date.now(),
        range,
        agent: agent || undefined,
        totalTraces: traces.length,
        clusters,
        summary,
        model: usedHeuristic ? 'local heuristic' : 'ish-server /api/decide',
      };
      await insightsRepo.put(report);
      setReportId(report.id);
      toast(usedHeuristic ? 'Report created with local clustering' : 'Insight report created', {
        description: usedHeuristic
          ? 'The model reply could not be parsed, so traces were grouped locally.'
          : `${traces.length} traces grouped into ${clusters.length} clusters.`,
        tone: 'success',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Analysis failed.';
      setError(message);
      toast('Analysis failed', { description: message, tone: 'error' });
    } finally {
      setRunning(false);
    }
  };

  const openTraces = (search: Record<string, unknown>) => {
    navigate({ to: '/traces', search } as never);
  };

  const deleteReport = async () => {
    if (!deleteTarget) return;
    try {
      await insightsRepo.remove(deleteTarget.id);
      if (reportId === deleteTarget.id) setReportId('');
      toast('Report deleted');
      setDeleteTarget(null);
    } catch (err) {
      toast('Could not delete the report', {
        description: err instanceof Error ? err.message : undefined,
        tone: 'error',
      });
    }
  };

  const heuristic = selected?.model === 'local heuristic';

  return (
    <div>
      <PageHeader
        title="Insights"
        description="Cluster recent traces into topics and failure modes. Studio sends compact trace summaries to ish-server's model endpoint and falls back to local keyword clustering when the reply cannot be parsed."
      />

      {/* Controls */}
      <Card className="mb-4 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Time range" className="w-[170px]">
            <Select value={range} onChange={(event) => setRange(event.target.value as InsightReport['range'])} className="w-full">
              {RANGE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Agent" className="w-[210px]">
            <Select value={agent} onChange={(event) => setAgent(event.target.value)} className="w-full">
              <option value="">All agents</option>
              {agentNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </Select>
          </Field>
          <Button variant="primary" size="md" onClick={() => void runAnalysis()} disabled={running}>
            {running ? <Spinner className="text-accent-fg" /> : <Sparkles className="h-4 w-4" />}
            {running ? 'Analyzing traces…' : 'Analyze traces'}
          </Button>
          <p className="max-w-md basis-full text-[11px] leading-snug text-fg-3 sm:basis-auto sm:flex-1">
            Reads up to 100 traces from ish-server for the selected window. Model calls use the provider configured on the
            server (or the local mock).
          </p>
        </div>
        {error && (
          <p className="mt-3 rounded-lg border border-bad/30 bg-bad-soft px-3 py-2 text-xs text-bad" role="alert">
            {error}
          </p>
        )}
      </Card>

      {reportsLoading ? (
        <div className="py-16 text-center">
          <Spinner label="Loading reports…" />
        </div>
      ) : sortedReports.length === 0 ? (
        <EmptyState
          icon={<Lightbulb className="h-5 w-5" />}
          title="No insight reports yet"
          description="Pick a time range and agent, then choose Analyze traces. Studio groups the traces into categories with failure rates and example runs you can open."
          action={
            <Button variant="primary" onClick={() => void runAnalysis()} disabled={running}>
              <Sparkles className="h-4 w-4" /> {running ? 'Analyzing…' : 'Analyze traces'}
            </Button>
          }
        />
      ) : (
        <div className="grid items-start gap-4 xl:grid-cols-[270px_minmax(0,1fr)]">
          {/* History */}
          <Card className="order-2 p-3 xl:sticky xl:top-[72px] xl:order-1">
            <div className="mb-2 flex items-center justify-between gap-2 px-1">
              <h2 className="text-[13px] font-semibold text-fg">Reports</h2>
              <span className="text-[11px] text-fg-3">{sortedReports.length}</span>
            </div>
            <div className="flex max-h-[60vh] flex-col gap-1.5 overflow-y-auto pr-0.5">
              {sortedReports.map((report) => {
                const active = selected?.id === report.id;
                return (
                  <div
                    key={report.id}
                    className={cn(
                      'group flex items-start gap-1 rounded-xl border p-2.5 transition-colors',
                      active ? 'border-accent/60 bg-accent-soft/60' : 'border-line bg-surface hover:border-line-strong hover:bg-surface-2',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => setReportId(report.id)}
                      className="min-w-0 flex-1 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                    >
                      <span className={cn('block truncate text-xs font-semibold', active ? 'text-accent' : 'text-fg')}>
                        {report.agent || 'All agents'}
                      </span>
                      <span className="mt-0.5 block text-[11px] text-fg-3">
                        {report.range.toUpperCase()} · {formatDate(report.createdAt / 1000)}
                      </span>
                      <span className="mt-1 block text-[11px] text-fg-3">
                        {formatNumber(report.totalTraces)} traces · {report.clusters.length} clusters
                      </span>
                    </button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Delete report ${report.name}`}
                      onClick={() => setDeleteTarget(report)}
                      className="shrink-0 text-fg-3 hover:text-bad"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                );
              })}
            </div>
          </Card>

          {/* Report */}
          <div className="order-1 min-w-0 space-y-4 xl:order-2">
            {selected && (
              <>
                <Card className="p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="eyebrow">Insight report</span>
                        <Badge tone={heuristic ? 'neutral' : 'violet'} dot>
                          {heuristic ? 'Local heuristic' : 'Model analysis'}
                        </Badge>
                        {selected.agent && <Badge tone="accent">{selected.agent}</Badge>}
                        <Badge tone="neutral">{selected.range.toUpperCase()}</Badge>
                      </div>
                      <h2 className="mt-1 text-[16px] font-semibold tracking-tight text-fg">
                        {selected.agent || 'All agents'}: topics and failure modes
                      </h2>
                      <p className="mt-1.5 max-w-3xl text-[12.5px] leading-relaxed text-fg-2">
                        {selected.summary || 'No summary was saved for this report.'}
                      </p>
                      <p className="mt-2 text-[11px] text-fg-3">
                        {formatNumber(selected.totalTraces)} traces · created {formatDateTime(selected.createdAt / 1000)} ·{' '}
                        {selected.clusters.length} clusters
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button variant="secondary" onClick={() => void runAnalysis()} disabled={running}>
                        <RefreshCw className={cn('h-3.5 w-3.5', running && 'animate-spin')} /> Run again
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => openTraces(selected.agent ? { view: 'traces', q: `agent:${selected.agent}` } : { view: 'traces' })}
                      >
                        <ExternalLink className="h-3.5 w-3.5" /> Open traces
                      </Button>
                    </div>
                  </div>
                </Card>

                {selected.clusters.length === 0 ? (
                  <EmptyState
                    icon={<Lightbulb className="h-5 w-5" />}
                    title="No clusters in this report"
                    description="Run the analysis again to regroup the traces."
                  />
                ) : (
                  <div className="grid gap-4 md:grid-cols-2">
                    {selected.clusters.map((cluster) => {
                      const tone = failureTone(cluster.failureRate);
                      return (
                        <Card key={cluster.id} className="flex min-w-0 flex-col p-4">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <h3 className="text-[13.5px] font-semibold leading-snug text-fg">{cluster.title}</h3>
                              <p className="mt-0.5 text-[11px] text-fg-3">
                                {formatNumber(cluster.count)} trace{cluster.count === 1 ? '' : 's'} · {formatPercent(cluster.share, 0)} of window
                              </p>
                            </div>
                            <div className="flex shrink-0 flex-col items-end gap-1">
                              <Badge tone="accent">{formatNumber(cluster.count)}</Badge>
                              <Badge tone={tone} dot>
                                {formatPercent(cluster.failureRate, 0)} failure
                              </Badge>
                            </div>
                          </div>

                          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
                            <div
                              className="h-full rounded-full bg-accent"
                              style={{ width: `${Math.max(2, Math.round(cluster.share * 100))}%` }}
                            />
                          </div>

                          <p className="mt-2.5 text-[12px] leading-relaxed text-fg-2">{cluster.description}</p>

                          {cluster.subcategories.length > 0 && (
                            <div className="mt-3 flex flex-wrap gap-1.5">
                              {cluster.subcategories.map((sub) => (
                                <Badge key={sub.title} tone="neutral">
                                  {sub.title}
                                  {sub.count > 0 ? ` · ${sub.count}` : ''}
                                </Badge>
                              ))}
                            </div>
                          )}

                          <div className="mt-3.5 border-t border-line pt-3">
                            <p className="eyebrow mb-1.5">Example traces</p>
                            {cluster.exampleTraceIds.length === 0 ? (
                              <p className="text-[11.5px] text-fg-3">No example traces were recorded for this cluster.</p>
                            ) : (
                              <div className="flex flex-wrap gap-1.5">
                                {cluster.exampleTraceIds.map((traceId) => (
                                  <button
                                    key={traceId}
                                    type="button"
                                    onClick={() => openTraces({ view: 'traces', trace: traceId })}
                                    className="inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-2 py-1 font-mono text-[10.5px] text-fg-2 transition-colors hover:border-accent/50 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                                    title={`Open trace ${traceId}`}
                                  >
                                    {traceId.length > 14 ? `${traceId.slice(0, 8)}…${traceId.slice(-4)}` : traceId}
                                    <ArrowUpRight className="h-3 w-3" />
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>

                          {cluster.failureRate > 0 && (
                            <div className="mt-3">
                              <Button
                                variant="ghost"
                                size="xs"
                                onClick={() =>
                                  openTraces({
                                    view: 'traces',
                                    q: `status:error${selected.agent ? ` agent:${selected.agent}` : ''}`,
                                  })
                                }
                              >
                                View failed traces
                              </Button>
                            </div>
                          )}
                        </Card>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete insight report"
        description={deleteTarget ? `Delete “${deleteTarget.name}”? This only removes the saved report from this browser.` : undefined}
        confirmLabel="Delete report"
        tone="danger"
        onConfirm={() => void deleteReport()}
      />
    </div>
  );
}
