import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { api } from '../../api/client';
import type { EvaluationAgentMetric, EvaluationRunSummary } from '../../api/types';
import { formatCost, formatDateTime, formatMs, formatPercent, formatTokens, truncate } from '../../lib/format';
import { Badge, StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, SectionHeader } from '../../components/ui/Card';
import { CopyButton } from '../../components/ui/CopyButton';
import { Dialog, DialogContent } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { JsonView } from '../../components/ui/JsonView';
import { Spinner } from '../../components/ui/Spinner';

function passRate(run: EvaluationRunSummary): string {
  const total = run.total ?? 0;
  if (!total && !run.passed) return '—';
  return formatPercent((run.passed ?? 0) / Math.max(1, total));
}

function RunDetailDialog({
  runId,
  summary,
  agentMetrics,
  onClose,
}: {
  runId: string;
  summary?: EvaluationRunSummary;
  agentMetrics: EvaluationAgentMetric[];
  onClose: () => void;
}) {
  const detail = useQuery({
    queryKey: ['evaluation', runId],
    queryFn: () => api.evaluations.get(runId),
    retry: 1,
  });

  const data = detail.data;
  let artifact: unknown = data?.artifact;
  if (typeof artifact === 'string') {
    try {
      artifact = JSON.parse(artifact);
    } catch {
      // keep raw string
    }
  }
  const total = data?.total ?? summary?.total ?? 0;
  const passed = data?.passed ?? summary?.passed ?? 0;

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        title={`Evaluation run · ${runId}`}
        description={summary?.dataset ? `Dataset: ${summary.dataset}` : 'Imported ish-eval benchmark result'}
        size="xl"
        footer={
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        }
      >
        {detail.isLoading ? (
          <Spinner label="Loading evaluation run…" />
        ) : detail.isError ? (
          <div className="rounded-lg border border-bad/30 bg-bad-soft px-3 py-2 text-xs text-bad" role="alert">
            Could not load this run: {detail.error instanceof Error ? detail.error.message : String(detail.error)}{' '}
            <button type="button" className="underline" onClick={() => void detail.refetch()}>
              Retry
            </button>
          </div>
        ) : (
          <div className="grid gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={(data?.failed ?? 0) > 0 ? 'failed' : 'passed'} />
              <Badge tone="outline">
                {passed}/{total} passed
              </Badge>
              <Badge tone="accent">{total ? formatPercent(passed / total) : '—'} pass rate</Badge>
              {data?.created_at ? <span className="text-[11px] text-fg-3">{formatDateTime(data.created_at)}</span> : null}
            </div>

            {(data?.input_sha256 || data?.report_sha256) && (
              <div className="grid gap-2 sm:grid-cols-2">
                {data?.input_sha256 && (
                  <div className="rounded-lg border border-line bg-surface-2/60 p-2.5">
                    <p className="text-[10.5px] font-semibold uppercase tracking-wide text-fg-3">Input SHA-256</p>
                    <div className="mt-1 flex items-center gap-1.5">
                      <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-fg-2" title={data.input_sha256}>
                        {data.input_sha256}
                      </code>
                      <CopyButton text={data.input_sha256} iconOnly label="Copy input hash" />
                    </div>
                  </div>
                )}
                {data?.report_sha256 && (
                  <div className="rounded-lg border border-line bg-surface-2/60 p-2.5">
                    <p className="text-[10.5px] font-semibold uppercase tracking-wide text-fg-3">Report SHA-256</p>
                    <div className="mt-1 flex items-center gap-1.5">
                      <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-fg-2" title={data.report_sha256}>
                        {data.report_sha256}
                      </code>
                      <CopyButton text={data.report_sha256} iconOnly label="Copy report hash" />
                    </div>
                  </div>
                )}
              </div>
            )}

            <div>
              <h3 className="mb-1.5 text-xs font-semibold text-fg-2">Artifact</h3>
              {artifact === undefined || artifact === null || artifact === '' ? (
                <p className="text-xs text-fg-3">No artifact was recorded for this run.</p>
              ) : typeof artifact === 'string' ? (
                <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-surface-2 p-3 font-mono text-[11.5px] text-fg-2">
                  {artifact}
                </pre>
              ) : (
                <JsonView value={artifact} maxHeight="360px" />
              )}
            </div>

            {agentMetrics.length > 0 && (
              <div>
                <h3 className="mb-1.5 text-xs font-semibold text-fg-2">Agent performance from scored traces</h3>
                <div className="overflow-x-auto rounded-xl border border-line">
                  <table className="table-base min-w-[620px]">
                    <thead>
                      <tr>
                        <th>Agent</th>
                        <th>Runs</th>
                        <th>Mean latency</th>
                        <th>P50</th>
                        <th>P95</th>
                        <th>Mean tokens</th>
                        <th>Mean cost</th>
                      </tr>
                    </thead>
                    <tbody>
                      {agentMetrics.map((metric) => (
                        <tr key={metric.agent_name}>
                          <td className="font-medium text-fg">{metric.agent_name}</td>
                          <td>{metric.traces ?? '—'}</td>
                          <td className="whitespace-nowrap">{formatMs(metric.mean_latency_ms)}</td>
                          <td className="whitespace-nowrap">{formatMs(metric.p50_latency_ms)}</td>
                          <td className="whitespace-nowrap">{formatMs(metric.p95_latency_ms)}</td>
                          <td>{formatTokens(metric.mean_tokens)}</td>
                          <td className="whitespace-nowrap">{formatCost(metric.mean_cost_usd)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Imported ish-eval evaluation runs listed next to Studio experiments. */
export function ImportedRuns() {
  const [runId, setRunId] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ['evaluations'],
    queryFn: () => api.evaluations.list(),
    retry: 1,
  });

  const runs = query.data?.runs ?? [];
  const agentMetrics = query.data?.agent_metrics ?? [];
  const activeRun = runs.find((run) => run.run_id === runId);

  return (
    <Card className="mt-4 p-4">
      <SectionHeader
        title="Imported ish-eval runs"
        description="Benchmark results imported into ish-server. Studio experiments above run locally in your browser."
        actions={
          <span className="flex items-center gap-1.5">
            <Badge tone="neutral">{runs.length} run{runs.length === 1 ? '' : 's'}</Badge>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Refresh imported runs"
              title="Refresh imported runs"
              onClick={() => void query.refetch()}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${query.isFetching ? 'animate-spin' : ''}`} />
            </Button>
          </span>
        }
      />

      {query.isLoading ? (
        <div className="mt-3">
          <Spinner label="Loading evaluation runs…" />
        </div>
      ) : query.isError ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-bad/30 bg-bad-soft px-3 py-2 text-xs text-bad" role="alert">
          <span>Could not load evaluation runs: {query.error instanceof Error ? query.error.message : String(query.error)}</span>
          <Button variant="secondary" size="xs" onClick={() => void query.refetch()}>
            Retry
          </Button>
        </div>
      ) : !runs.length ? (
        <EmptyState
          compact
          className="mt-3"
          title="No evaluation runs imported"
          description="Import benchmark results into ish-server (or run /api/evaluations) and they will appear here."
        />
      ) : (
        <div className="mt-3 overflow-x-auto rounded-xl border border-line">
          <table className="table-base min-w-[560px]">
            <thead>
              <tr>
                <th>Run</th>
                <th>Status</th>
                <th>Passed</th>
                <th>Pass rate</th>
                <th>Created</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {runs.map((run) => {
                const failed = run.failed ?? 0;
                return (
                  <tr
                    key={run.run_id}
                    tabIndex={0}
                    onClick={() => setRunId(run.run_id)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        setRunId(run.run_id);
                      }
                    }}
                    className="cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50"
                  >
                    <td>
                      <span className="block truncate font-mono text-[11.5px] font-medium text-fg" title={run.run_id}>
                        {truncate(run.run_id, 44)}
                      </span>
                      {run.dataset && <span className="block truncate text-[11px] text-fg-3">{run.dataset}</span>}
                    </td>
                    <td>
                      <StatusBadge status={failed > 0 ? 'failed' : 'passed'} />
                    </td>
                    <td className="whitespace-nowrap">
                      {run.passed ?? 0}/{run.total ?? 0}
                    </td>
                    <td>{passRate(run)}</td>
                    <td className="whitespace-nowrap text-[11.5px] text-fg-3">
                      {run.created_at ? formatDateTime(run.created_at) : '—'}
                    </td>
                    <td className="text-right">
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={(event) => {
                          event.stopPropagation();
                          setRunId(run.run_id);
                        }}
                      >
                        Inspect
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {runId && <RunDetailDialog runId={runId} summary={activeRun} agentMetrics={agentMetrics} onClose={() => setRunId(null)} />}
    </Card>
  );
}
