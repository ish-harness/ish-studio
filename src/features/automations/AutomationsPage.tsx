import { Bot, History, Pencil, Play, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { api } from '../../api/client';
import { runAutomationRule } from '../../api/studio/automations';
import { useRepoList } from '../../api/studio/hooks';
import { automationsRepo, datasetsRepo, evaluatorsRepo, queuesRepo } from '../../api/studio/repos';
import { seedStarterData } from '../../api/studio/seed';
import type {
  AnnotationQueue,
  AutomationRule,
  Dataset,
  Evaluator,
  FilterChip,
} from '../../api/studio/types';
import type { TraceSummary } from '../../api/types';
import { toast } from '../../app/store';
import { Badge, StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Switch } from '../../components/ui/Checkbox';
import { ConfirmDialog } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageHeader } from '../../components/ui/PageHeader';
import { Spinner } from '../../components/ui/Spinner';
import { cn } from '../../lib/cn';
import { formatDateTime, formatNumber, timeAgo } from '../../lib/format';
import { chipToString } from '../../lib/queryChips';
import { AutomationFormDialog } from './AutomationFormDialog';

const TARGET_LABELS: Record<AutomationRule['target'], string> = {
  traces: 'Traces',
  runs: 'Runs',
  threads: 'Threads',
};

function actionSummary(rule: AutomationRule, queues: AnnotationQueue[], datasets: Dataset[], evaluators: Evaluator[]): string {
  switch (rule.action.type) {
    case 'add_to_queue': {
      const queue = queues.find((entry) => entry.id === rule.action.queueId);
      return `Add to annotation queue: ${queue ? queue.name : 'missing queue'}`;
    }
    case 'add_to_dataset': {
      const dataset = datasets.find((entry) => entry.id === rule.action.datasetId);
      return `Add to dataset: ${dataset ? dataset.name : 'missing dataset'}`;
    }
    case 'run_evaluator': {
      const evaluator = evaluators.find((entry) => entry.id === rule.action.evaluatorId);
      return `Run evaluator: ${evaluator ? evaluator.name : 'missing evaluator'}`;
    }
    case 'webhook':
      return `Trigger webhook: ${rule.action.webhookUrl || 'missing URL'}`;
    default:
      return 'Unknown action';
  }
}

function filterSummary(filters: FilterChip[]): string {
  return filters.map(chipToString).join(' ');
}

export function AutomationsPage() {
  const { items: rules, loading } = useRepoList(automationsRepo);
  const { items: queues } = useRepoList(queuesRepo);
  const { items: datasets } = useRepoList(datasetsRepo);
  const { items: evaluators } = useRepoList(evaluatorsRepo);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AutomationRule | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AutomationRule | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [runBusy, setRunBusy] = useState<Record<string, boolean>>({});
  const [runningAll, setRunningAll] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const sortedRules = useMemo(() => [...rules].sort((a, b) => a.createdAt - b.createdAt), [rules]);
  const enabledCount = rules.filter((rule) => rule.enabled).length;
  const anyBusy = runningAll || Object.values(runBusy).some(Boolean);

  const loadStarter = async () => {
    if (seeding) return;
    setSeeding(true);
    try {
      await seedStarterData();
      toast('Starter content loaded', { tone: 'success' });
    } catch (err) {
      toast('Could not load starter content', {
        description: err instanceof Error ? err.message : undefined,
        tone: 'error',
      });
    } finally {
      setSeeding(false);
    }
  };

  const runRule = async (rule: AutomationRule, traces?: TraceSummary[]) => {
    if (runningAll || runBusy[rule.id]) return;
    setRunBusy((current) => ({ ...current, [rule.id]: true }));
    try {
      const result = await runAutomationRule(rule, traces);
      const status = result.execution.status;
      toast(
        status === 'success' ? 'Automation executed' : status === 'skipped' ? 'Nothing to do' : 'Automation finished with errors',
        {
          description: `${rule.name}: ${result.execution.message}`,
          tone: status === 'success' ? 'success' : status === 'failed' ? 'error' : 'info',
        },
      );
    } catch (err) {
      toast('Automation failed', {
        description: err instanceof Error ? err.message : 'Could not run the rule.',
        tone: 'error',
      });
    } finally {
      setRunBusy((current) => {
        const next = { ...current };
        delete next[rule.id];
        return next;
      });
    }
  };

  const runAllEnabled = async () => {
    if (anyBusy) return;
    const enabled = rules.filter((rule) => rule.enabled);
    if (!enabled.length) {
      toast('No enabled rules to run');
      return;
    }
    setRunningAll(true);
    try {
      let traces: TraceSummary[];
      try {
        traces = (await api.traces.list({ limit: 100, sort: 'start_time' })).traces ?? [];
      } catch (err) {
        toast('Could not load traces', {
          description: err instanceof Error ? err.message : undefined,
          tone: 'error',
        });
        return;
      }
      let ran = 0;
      let failures = 0;
      for (const rule of enabled) {
        setRunBusy((current) => ({ ...current, [rule.id]: true }));
        try {
          const result = await runAutomationRule(rule, traces);
          if (result.execution.status === 'failed') failures++;
          ran++;
        } catch {
          failures++;
        } finally {
          setRunBusy((current) => {
            const next = { ...current };
            delete next[rule.id];
            return next;
          });
        }
      }
      toast('Automation run finished', {
        description: `${ran} rule${ran === 1 ? '' : 's'} ran${failures ? `, ${failures} finished with errors` : ''}. See each rule's history for details.`,
        tone: failures ? 'error' : 'success',
      });
    } finally {
      setRunningAll(false);
    }
  };

  const openNew = () => {
    setEditing(null);
    setFormOpen(true);
  };
  const openEdit = (rule: AutomationRule) => {
    setEditing(rule);
    setFormOpen(true);
  };

  const toggleEnabled = async (rule: AutomationRule, checked: boolean) => {
    try {
      await automationsRepo.put({ ...rule, enabled: checked });
      toast(checked ? `Enabled “${rule.name}”` : `Disabled “${rule.name}”`);
    } catch (err) {
      toast('Could not update the rule', {
        description: err instanceof Error ? err.message : undefined,
        tone: 'error',
      });
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await automationsRepo.remove(deleteTarget.id);
      toast('Automation rule deleted');
      setDeleteTarget(null);
    } catch (err) {
      toast('Could not delete the rule', {
        description: err instanceof Error ? err.message : undefined,
        tone: 'error',
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Automation Rules"
        description="Route, sample, and grade recent traces automatically. Studio evaluates rules in the browser against the latest traces from ish-server and keeps execution history locally."
        actions={
          <>
            {rules.length > 0 && (
              <Button variant="secondary" onClick={() => void loadStarter()} disabled={seeding}>
                <Sparkles className="h-3.5 w-3.5" /> {seeding ? 'Loading…' : 'Load starter content'}
              </Button>
            )}
            <Button variant="secondary" onClick={() => void runAllEnabled()} disabled={anyBusy || enabledCount === 0}>
              {runningAll ? <Spinner /> : <Play className="h-3.5 w-3.5" />} {runningAll ? 'Running rules…' : 'Run enabled rules'}
            </Button>
            <Button variant="primary" onClick={openNew}>
              <Plus className="h-4 w-4" /> New rule
            </Button>
          </>
        }
      />

      {loading ? (
        <div className="py-16 text-center">
          <Spinner label="Loading automation rules…" />
        </div>
      ) : sortedRules.length === 0 ? (
        <EmptyState
          icon={<Bot className="h-5 w-5" />}
          title="No automation rules yet"
          description="Automate review work: send failed traces to an annotation queue, copy slow runs into a dataset, run an evaluator, or call a webhook. Starter content includes two example rules."
          action={
            <>
              <Button variant="primary" onClick={openNew}>
                <Plus className="h-4 w-4" /> New rule
              </Button>
              <Button variant="secondary" onClick={() => void loadStarter()} disabled={seeding}>
                <Sparkles className="h-3.5 w-3.5" /> {seeding ? 'Loading…' : 'Load starter content'}
              </Button>
            </>
          }
        />
      ) : (
        <>
          <Card className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-[11.5px] text-fg-3">
            <span>
              <span className="font-semibold text-fg">{formatNumber(enabledCount)}</span> of {formatNumber(rules.length)} rules enabled
            </span>
            <span>
              Runner reads up to 100 recent traces, matches filter chips, samples deterministically per trace id, then runs the
              action.
            </span>
            <span className="inline-flex items-center gap-1">
              <History className="h-3.5 w-3.5" /> History keeps the last 20 runs per rule.
            </span>
          </Card>

          <div className="space-y-3">
            {sortedRules.map((rule) => {
              const busy = Boolean(runBusy[rule.id]);
              const filtersText = filterSummary(rule.filters ?? []);
              const executions = rule.executions ?? [];
              const percent = Math.round((rule.samplingRate ?? 1) * 100);
              const lastExecution = executions[0];
              return (
                <Card key={rule.id} className="p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <Switch
                        checked={rule.enabled}
                        onCheckedChange={(checked) => void toggleEnabled(rule, checked)}
                        aria-label={`Enable automation rule ${rule.name}`}
                        className="mt-0.5"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-[13.5px] font-semibold text-fg">{rule.name}</h3>
                          <Badge tone="neutral">{TARGET_LABELS[rule.target]}</Badge>
                          <Badge tone={percent >= 100 ? 'info' : 'violet'}>Sampling {percent}%</Badge>
                          {!rule.enabled && <Badge tone="neutral">Disabled</Badge>}
                        </div>
                        {rule.description && <p className="mt-1 text-xs leading-relaxed text-fg-3">{rule.description}</p>}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button variant="primary" size="xs" onClick={() => void runRule(rule)} disabled={anyBusy}>
                        {busy ? <Spinner /> : <Play className="h-3.5 w-3.5" />} {busy ? 'Running…' : 'Run now'}
                      </Button>
                      <Button variant="secondary" size="xs" onClick={() => openEdit(rule)} disabled={busy}>
                        <Pencil className="h-3.5 w-3.5" /> Edit
                      </Button>
                      <Button
                        variant="danger-ghost"
                        size="icon-sm"
                        onClick={() => setDeleteTarget(rule)}
                        disabled={busy}
                        aria-label={`Delete automation rule ${rule.name}`}
                        title="Delete rule"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>

                  <div className="mt-3 grid gap-2 rounded-xl border border-line bg-surface-2/60 p-3 text-[11.5px] sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                    <div className="min-w-0">
                      <p className="eyebrow mb-1">When</p>
                      {rule.filters?.length ? (
                        <div className="flex flex-wrap gap-1.5">
                          {rule.filters.map((filter, index) => (
                            <Badge key={`${filter.key}-${index}`} tone="accent" className="font-mono">
                              {chipToString(filter)}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        <p className="text-fg-3">Every trace (no filters)</p>
                      )}
                      {filtersText && <p className="mt-1.5 text-[11px] text-fg-3">Match traces where {filtersText.replace(/(\S)([<>]=?)/g, '$1 $2 ')}.</p>}
                    </div>
                    <div className="min-w-0">
                      <p className="eyebrow mb-1">Then</p>
                      <p className="break-words text-[12px] font-medium text-fg-2">
                        {actionSummary(rule, queues, datasets, evaluators)}
                      </p>
                      <p className="mt-1 text-[11px] text-fg-3">
                        {percent === 100 ? 'Every matching trace' : `${percent}% of matching traces`}
                      </p>
                    </div>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-fg-3">
                    <span>
                      Created {formatDateTime(rule.createdAt / 1000)}
                    </span>
                    {lastExecution ? (
                      <span title={formatDateTime(lastExecution.at / 1000)}>
                        Last run {timeAgo(lastExecution.at / 1000)} ·{' '}
                        <span
                          className={cn(
                            'font-medium',
                            lastExecution.status === 'success'
                              ? 'text-ok'
                              : lastExecution.status === 'failed'
                                ? 'text-bad'
                                : 'text-fg-2',
                          )}
                        >
                          {lastExecution.message}
                        </span>
                      </span>
                    ) : (
                      <span>Never run</span>
                    )}
                  </div>

                  {executions.length > 0 && (
                    <details className="group mt-3 rounded-xl border border-line bg-surface">
                      <summary className="cursor-pointer select-none px-3 py-2 text-xs font-medium text-fg-2 hover:text-fg">
                        Execution history ({executions.length})
                      </summary>
                      <div className="border-t border-line">
                        {executions.slice(0, 10).map((execution) => (
                          <div
                            key={execution.id}
                            className="flex flex-col gap-1 border-b border-line px-3 py-2 text-[11.5px] last:border-b-0 sm:flex-row sm:items-center sm:gap-3"
                          >
                            <span className="w-[132px] shrink-0 text-fg-3" title={formatDateTime(execution.at / 1000)}>
                              {formatDateTime(execution.at / 1000)}
                            </span>
                            <StatusBadge status={execution.status} />
                            <span className="shrink-0 text-fg-3">{execution.traceIds.length} trace{execution.traceIds.length === 1 ? '' : 's'}</span>
                            <span className="min-w-0 flex-1 text-fg-2">{execution.message}</span>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </Card>
              );
            })}
          </div>
        </>
      )}

      <AutomationFormDialog
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) setEditing(null);
        }}
        rule={editing}
        queues={queues}
        datasets={datasets}
        evaluators={evaluators}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete automation rule"
        description={deleteTarget ? `Delete “${deleteTarget.name}” and its execution history? Items already added to queues or datasets stay.` : undefined}
        confirmLabel="Delete rule"
        tone="danger"
        busy={deleting}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
