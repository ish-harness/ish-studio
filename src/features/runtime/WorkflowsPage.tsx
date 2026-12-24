import { useQuery } from '@tanstack/react-query';
import {
  ChevronDown,
  Clock,
  RefreshCw,
  RotateCcw,
  Workflow,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { api } from '../../api/client';
import type { WorkflowClaim, WorkflowStep } from '../../api/types';
import { Badge, StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { JsonView } from '../../components/ui/JsonView';
import { MetricCard } from '../../components/ui/MetricCard';
import { PageHeader } from '../../components/ui/PageHeader';
import { cn } from '../../lib/cn';
import { formatDateTime, formatMs, timeAgo } from '../../lib/format';
import { useQueryState } from '../../lib/useQueryState';
import { LoadingBlock, QueryError, errorMessage } from './shared';

interface WorkflowGroup {
  id: string;
  steps: WorkflowStep[];
}

function isFailure(status?: string | null): boolean {
  return /fail|error/i.test(status ?? '');
}

function stepTitle(step: WorkflowStep, index: number): string {
  return step.step_name || step.step_key || `Step ${index + 1}`;
}

function StepCard({ step, index }: { step: WorkflowStep; index: number }) {
  const failed = isFailure(step.status) || Boolean(step.error);
  const replay = Boolean(step.memoized_replay_hit);
  const attempt = step.attempt ?? 1;

  return (
    <details
      className="group relative rounded-xl border border-line bg-surface shadow-card open:shadow-none"
      open={failed}
    >
      <summary className="flex cursor-pointer list-none flex-wrap items-start gap-3 p-3.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 sm:flex-nowrap [&::-webkit-details-marker]:hidden">
        <span
          className={cn(
            'flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold',
            failed
              ? 'border-bad/40 bg-bad-soft text-bad'
              : replay
                ? 'border-ok/40 bg-ok-soft text-ok'
                : 'border-accent/30 bg-accent-soft text-accent',
          )}
          aria-hidden="true"
        >
          {replay ? <RotateCcw className="h-3.5 w-3.5" /> : index + 1}
        </span>

        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="break-all text-[13px] font-semibold text-fg">{stepTitle(step, index)}</span>
            <StatusBadge status={step.status} />
            {replay && (
              <Badge tone="ok">
                <RotateCcw className="h-3 w-3" /> Memoized replay hit
              </Badge>
            )}
            {attempt > 1 && <Badge tone="warn">Retry · attempt {attempt}</Badge>}
          </span>
          <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-fg-3">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3" /> {formatMs(step.duration_ms)}
            </span>
            {step.created_at ? <span>{formatDateTime(step.created_at)}</span> : null}
            {step.step_key && <span className="font-mono text-[10.5px]">{step.step_key}</span>}
            {replay && (
              <span className="text-ok">Cached result reused — the step handler did not run again.</span>
            )}
          </span>
        </span>

        <ChevronDown
          className="h-4 w-4 shrink-0 text-fg-3 transition-transform group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>

      <div className="border-t border-line px-3.5 py-3">
        {step.error && (
          <div className="mb-3 break-words rounded-lg border border-bad/30 bg-bad-soft px-3 py-2 text-xs leading-relaxed text-bad" role="alert">
            <strong className="font-semibold">Step error:</strong> {step.error}
          </div>
        )}
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="min-w-0">
            <p className="eyebrow mb-1.5">Input</p>
            <JsonView value={step.input} maxHeight="280px" emptyLabel="No input recorded." />
          </div>
          <div className="min-w-0">
            <p className="eyebrow mb-1.5">Output</p>
            <JsonView value={step.output} maxHeight="280px" emptyLabel="No output recorded." />
          </div>
        </div>
      </div>
    </details>
  );
}

function ClaimsTable({ claims }: { claims: WorkflowClaim[] }) {
  return (
    <Card className="overflow-hidden">
      <div className="border-b border-line px-4 py-3">
        <h3 className="text-[13px] font-semibold text-fg">Step claims and replay state</h3>
        <p className="mt-0.5 text-xs text-fg-3">Claims recorded for each durable step in this run.</p>
      </div>
      {claims.length === 0 ? (
        <p className="px-4 py-6 text-center text-xs text-fg-3">No claims have been recorded for this workflow run.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Step</th>
                <th>Status</th>
                <th>Attempt</th>
                {Object.keys(claims[0] ?? {})
                  .filter((key) => !['step_name', 'step_key', 'status', 'attempt'].includes(key))
                  .slice(0, 3)
                  .map((key) => (
                    <th key={key}>{key.replace(/_/g, ' ')}</th>
                  ))}
              </tr>
            </thead>
            <tbody>
              {claims.map((claim, index) => (
                <tr key={`${claim.step_key ?? claim.step_name ?? 'claim'}-${index}`}>
                  <td className="break-all font-medium text-fg">{claim.step_name || claim.step_key || '—'}</td>
                  <td>
                    <StatusBadge status={claim.status} />
                  </td>
                  <td>{claim.attempt ?? 1}</td>
                  {Object.keys(claims[0] ?? {})
                    .filter((key) => !['step_name', 'step_key', 'status', 'attempt'].includes(key))
                    .slice(0, 3)
                    .map((key) => (
                      <td key={key} className="break-all font-mono text-[11px]">
                        {typeof claim[key] === 'object' ? JSON.stringify(claim[key]) : String(claim[key] ?? '—')}
                      </td>
                    ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export function WorkflowsPage() {
  const [workflowParam, setWorkflowParam] = useQueryState<string>('workflow', '');
  const [filter, setFilter] = useState('');

  const listQuery = useQuery({ queryKey: ['workflows'], queryFn: api.workflows.list });
  const steps = useMemo(() => listQuery.data ?? [], [listQuery.data]);

  const groups = useMemo<WorkflowGroup[]>(() => {
    const map = new Map<string, WorkflowStep[]>();
    for (const step of steps) {
      const id = step.workflow_id || 'workflow';
      const bucket = map.get(id);
      if (bucket) bucket.push(step);
      else map.set(id, [step]);
    }
    return [...map.entries()]
      .map(([id, items]) => ({
        id,
        steps: [...items].sort((a, b) => (a.created_at ?? 0) - (b.created_at ?? 0)),
      }))
      .sort((a, b) => (b.steps.at(-1)?.created_at ?? 0) - (a.steps.at(-1)?.created_at ?? 0));
  }, [steps]);

  const filteredGroups = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter((group) => group.id.toLowerCase().includes(q));
  }, [groups, filter]);

  const activeId = workflowParam || filteredGroups[0]?.id || groups[0]?.id || '';
  const detailQuery = useQuery({
    queryKey: ['workflow', activeId],
    queryFn: () => api.workflows.get(activeId),
    enabled: Boolean(activeId),
  });

  const listed = groups.find((group) => group.id === activeId)?.steps ?? [];
  const detailSteps = detailQuery.data?.steps?.length ? detailQuery.data.steps : listed;
  const sortedSteps = useMemo(
    () => [...detailSteps].sort((a, b) => (a.created_at ?? 0) - (b.created_at ?? 0)),
    [detailSteps],
  );
  const claims = detailQuery.data?.claims ?? [];

  const totalSteps = steps.length;
  const replays = steps.filter((step) => step.memoized_replay_hit).length;
  const failures = steps.filter((step) => isFailure(step.status) || Boolean(step.error)).length;
  const retries = steps.filter((step) => (step.attempt ?? 1) > 1).length;

  return (
    <div>
      <PageHeader
        title="Workflows"
        description="Durable workflow runs with their recorded steps, memoized replay hits, retry attempts, and step claims."
        actions={
          <Button variant="secondary" size="sm" onClick={() => void listQuery.refetch()} disabled={listQuery.isFetching}>
            <RefreshCw className={cn('h-3.5 w-3.5', listQuery.isFetching && 'animate-spin')} /> Refresh
          </Button>
        }
      />

      {listQuery.isError ? (
        <QueryError message={`Could not load workflows: ${errorMessage(listQuery.error)}`} onRetry={() => void listQuery.refetch()} />
      ) : listQuery.isPending ? (
        <LoadingBlock label="Loading workflow runs…" />
      ) : steps.length === 0 ? (
        <EmptyState
          icon={<Workflow className="h-4.5 w-4.5" />}
          title="No workflow runs"
          description="Workflow step snapshots appear here when the runtime executes a durable workflow."
        />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <MetricCard label="Recorded steps" value={totalSteps} icon={<Workflow className="h-4 w-4" />} />
            <MetricCard label="Workflow runs" value={groups.length} hint="Distinct workflow IDs" />
            <MetricCard label="Memoized replays" value={replays} hint="Cached steps reused" icon={<RotateCcw className="h-4 w-4" />} />
            <MetricCard
              label="Failures / retries"
              value={
                <span>
                  {failures}
                  <span className="text-fg-3"> / {retries}</span>
                </span>
              }
              hint="Failed steps and retried attempts"
            />
          </div>

          <div className="grid items-start gap-4 lg:grid-cols-[minmax(250px,28%)_minmax(0,1fr)]">
            <Card className="p-3">
              <div className="mb-2">
                <label className="sr-only" htmlFor="workflow-filter">
                  Filter workflow runs
                </label>
                <input
                  id="workflow-filter"
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                  placeholder="Filter by workflow ID"
                  className="h-9 w-full rounded-lg border border-line bg-surface px-3 text-[13px] text-fg placeholder:text-fg-3 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
                />
              </div>
              <p className="px-1 pb-1.5 text-[11px] text-fg-3">
                {filteredGroups.length} of {groups.length} runs
              </p>
              <div className="flex max-h-[calc(100vh-360px)] min-h-[180px] flex-col gap-1 overflow-y-auto pr-0.5">
                {filteredGroups.map((group) => {
                  const latest = group.steps.at(-1);
                  const groupReplays = group.steps.filter((step) => step.memoized_replay_hit).length;
                  const groupFailures = group.steps.filter((step) => isFailure(step.status) || Boolean(step.error)).length;
                  const active = group.id === activeId;
                  return (
                    <button
                      key={group.id}
                      type="button"
                      onClick={() => setWorkflowParam(group.id)}
                      aria-current={active ? 'true' : undefined}
                      className={cn(
                        'rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                        active ? 'border-accent/40 bg-accent-soft/60' : 'border-transparent hover:border-line hover:bg-surface-2',
                      )}
                    >
                      <span className="block break-all font-mono text-[11.5px] font-medium text-fg">{group.id}</span>
                      <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-fg-3">
                        <StatusBadge status={latest?.status} />
                        <span>{group.steps.length} steps</span>
                        {groupReplays > 0 && <span className="text-ok">{groupReplays} replay</span>}
                        {groupFailures > 0 && <span className="text-bad">{groupFailures} failed</span>}
                      </span>
                      <span className="mt-1 block text-[10.5px] text-fg-3">
                        {timeAgo(group.steps[0]?.created_at)} · {formatDateTime(group.steps[0]?.created_at)}
                      </span>
                    </button>
                  );
                })}
                {filteredGroups.length === 0 && (
                  <p className="px-2 py-6 text-center text-xs text-fg-3">No workflow runs match “{filter}”.</p>
                )}
              </div>
            </Card>

            <div className="min-w-0 space-y-4">
              {detailQuery.isError && (
                <QueryError
                  message={`Could not load workflow detail: ${errorMessage(detailQuery.error)}`}
                  onRetry={() => void detailQuery.refetch()}
                />
              )}

              <Card className="p-4">
                <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3">
                  <div className="min-w-0">
                    <p className="eyebrow mb-1">Workflow run</p>
                    <h2 className="break-all font-mono text-[14px] font-semibold text-fg">{activeId || 'Workflow'}</h2>
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-fg-3">
                      <span>{sortedSteps.length} steps</span>
                      <span>{sortedSteps.filter((step) => step.memoized_replay_hit).length} memoized replays</span>
                      <span>{sortedSteps.filter((step) => isFailure(step.status) || Boolean(step.error)).length} failures</span>
                      {detailQuery.isFetching && <span>Refreshing…</span>}
                    </p>
                  </div>
                  <StatusBadge status={sortedSteps.at(-1)?.status} />
                </div>

                {sortedSteps.length === 0 ? (
                  <EmptyState compact title="No steps recorded" description="This workflow run has no step snapshots yet." />
                ) : (
                  <ol className="relative ml-3 flex flex-col gap-3 border-l border-line pl-4">
                    {sortedSteps.map((step, index) => (
                      <li key={step.snapshot_id ?? `${step.step_key ?? 'step'}-${index}`} className="relative">
                        <span className="absolute -left-[22px] top-5 h-2 w-2 rounded-full border-2 border-surface bg-line-strong" aria-hidden="true" />
                        <StepCard step={step} index={index} />
                      </li>
                    ))}
                  </ol>
                )}
              </Card>

              <ClaimsTable claims={claims} />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
