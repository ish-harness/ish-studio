import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, FlaskConical, Plus, Sparkles } from 'lucide-react';
import { decide } from '../../api/decide';
import { runEvaluator } from '../../api/studio/evaluators';
import { useRepoList } from '../../api/studio/hooks';
import {
  datasetsRepo,
  evaluatorsRepo,
  examplesRepo,
  experimentsRepo,
  modelConfigsRepo,
  promptsRepo,
} from '../../api/studio/repos';
import { seedStarterData } from '../../api/studio/seed';
import type { EvalResult, Example, Experiment, ExperimentExampleResult, ExperimentVariant, Prompt } from '../../api/studio/types';
import { toast } from '../../app/store';
import { StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Checkbox } from '../../components/ui/Checkbox';
import { ConfirmDialog } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageHeader } from '../../components/ui/PageHeader';
import { Segmented } from '../../components/ui/Segmented';
import { cn } from '../../lib/cn';
import { formatMs, formatPercent, timeAgo } from '../../lib/format';
import { uid } from '../../lib/id';
import { useQueryState } from '../../lib/useQueryState';
import { CompareView } from './CompareView';
import { ExperimentDetail } from './ExperimentDetail';
import { ImportedRuns } from './ImportedRuns';
import { NewExperimentDialog } from './NewExperimentDialog';
import {
  aggregateExperiment,
  buildExperimentMessages,
  exampleInputText,
  exampleReferenceText,
  type ExperimentInput,
} from './utils';

export function ExperimentsPage() {
  const [experimentId, setExperimentId] = useQueryState<string>('experiment', '');
  const [compareParam, setCompareParam] = useQueryState<string>('compare', '');
  const [tabParam, setTab] = useQueryState<string>('tab', 'runs');
  const tab: 'runs' | 'compare' = tabParam === 'compare' ? 'compare' : 'runs';

  const { items: experiments, loading: experimentsLoading } = useRepoList(experimentsRepo);
  const { items: datasets } = useRepoList(datasetsRepo);
  const { items: examples } = useRepoList(examplesRepo);
  const { items: evaluators } = useRepoList(evaluatorsRepo);
  const { items: prompts } = useRepoList(promptsRepo);
  const { items: modelConfigs } = useRepoList(modelConfigsRepo);

  const [newOpen, setNewOpen] = useState(false);
  const [deleting, setDeleting] = useState<Experiment | null>(null);
  const [seeding, setSeeding] = useState(false);
  const autoCompareRef = useRef(false);

  const sorted = useMemo(() => [...experiments].sort((a, b) => b.createdAt - a.createdAt), [experiments]);
  const selected = experiments.find((experiment) => experiment.id === experimentId);

  const compareIds = useMemo(
    () =>
      compareParam
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean)
        .filter((id) => experiments.some((experiment) => experiment.id === id)),
    [compareParam, experiments],
  );

  // Select the newest experiment when nothing is selected (explicit ids are kept,
  // including a freshly created experiment whose store event has not landed yet).
  useEffect(() => {
    if (tab !== 'runs' || experimentId) return;
    if (experiments.length) setExperimentId(sorted[0]?.id ?? '');
  }, [tab, experimentId, experiments, sorted, setExperimentId]);

  // Drop stale ids from the compare parameter once local stores have loaded.
  useEffect(() => {
    if (experimentsLoading) return;
    if (compareParam && compareIds.join(',') !== compareParam) {
      setCompareParam(compareIds.join(','));
    }
  }, [experimentsLoading, compareParam, compareIds, setCompareParam]);

  // Preselect the two oldest experiments the first time the compare tab is opened.
  useEffect(() => {
    if (tab !== 'compare' || autoCompareRef.current || experimentsLoading) return;
    autoCompareRef.current = true;
    if (!compareParam.trim() && experiments.length >= 2) {
      const ordered = [...experiments].sort((a, b) => a.createdAt - b.createdAt);
      setCompareParam(
        ordered
          .slice(0, 2)
          .map((experiment) => experiment.id)
          .join(','),
      );
    }
  }, [tab, compareParam, experiments, experimentsLoading, setCompareParam]);

  const datasetName = useCallback(
    (id: string) => datasets.find((dataset) => dataset.id === id)?.name ?? id,
    [datasets],
  );

  function toggleCompare(id: string) {
    if (compareIds.includes(id)) {
      setCompareParam(compareIds.filter((entry) => entry !== id).join(','));
    } else if (compareIds.length >= 4) {
      toast('Compare up to 4 experiments', { description: 'Remove one before adding another.', tone: 'info' });
    } else {
      setCompareParam([...compareIds, id].join(','));
    }
  }

  async function loadStarter() {
    setSeeding(true);
    try {
      await seedStarterData();
      toast('Starter content loaded', { tone: 'success' });
    } catch (err) {
      toast('Could not load starter content', {
        description: err instanceof Error ? err.message : String(err),
        tone: 'error',
      });
    } finally {
      setSeeding(false);
    }
  }

  async function createAndRun(input: ExperimentInput) {
    const dataset = datasets.find((entry) => entry.id === input.datasetId);
    if (!dataset) {
      toast('Dataset not found', { tone: 'error' });
      return;
    }
    const exampleRows: Example[] = examples
      .filter((example) => example.datasetId === dataset.id && example.split === input.split)
      .sort((a, b) => a.createdAt - b.createdAt);
    if (!exampleRows.length) {
      toast('This split has no examples', { description: 'Add examples before running an experiment.', tone: 'error' });
      return;
    }
    const chosenEvaluators = evaluators.filter((evaluator) => input.evaluatorIds.includes(evaluator.id));
    const prompt: Prompt | undefined = input.promptId ? prompts.find((entry) => entry.id === input.promptId) : undefined;

    const variant: ExperimentVariant = {
      id: uid('v'),
      name: `${input.presetName ?? input.model ?? input.provider} · ${prompt?.name ?? 'raw input'}`,
      provider: input.provider,
      model: input.model || 'mock',
      temperature: input.temperature,
      promptId: prompt?.id ?? null,
      promptCommitId: prompt?.productionCommitId ?? null,
    };

    const id = uid('exp');
    const createdAt = Date.now();
    let experiment: Experiment = {
      id,
      name: input.name,
      description: input.description,
      datasetId: dataset.id,
      split: input.split,
      variants: [variant],
      evaluatorIds: chosenEvaluators.map((evaluator) => evaluator.id),
      status: 'running',
      createdAt,
      source: 'studio',
      results: [],
    };

    setNewOpen(false);
    setTab('runs');
    setExperimentId(id);
    await experimentsRepo.put(experiment);

    try {
      for (const example of exampleRows) {
        const inputText = exampleInputText(example);
        const reference = exampleReferenceText(example);
        const row: ExperimentExampleResult = {
          exampleId: example.id,
          input: inputText,
          referenceOutput: reference || undefined,
          outputs: {},
          scores: {},
        };
        try {
          const result = await decide({
            messages: buildExperimentMessages(prompt, example),
            provider: input.provider || 'mock',
            model: input.model || undefined,
            temperature: input.temperature,
          });
          const tokens = result.totalTokens ?? ((result.promptTokens ?? 0) + (result.completionTokens ?? 0) || undefined);
          row.outputs[variant.id] = {
            output: result.text,
            latencyMs: result.latencyMs,
            tokens,
            costUsd: result.costUsd,
          };
          if (chosenEvaluators.length) {
            const scores: Record<string, EvalResult> = {};
            for (const evaluator of chosenEvaluators) {
              scores[evaluator.id] = await runEvaluator(evaluator, {
                input: inputText,
                output: result.text,
                referenceOutput: reference || undefined,
                latencyMs: result.latencyMs,
                tokens,
                costUsd: result.costUsd,
              });
            }
            row.scores[variant.id] = scores;
          }
        } catch (err) {
          row.outputs[variant.id] = { output: '', error: err instanceof Error ? err.message : String(err) };
        }
        experiment = { ...experiment, results: [...experiment.results, row] };
        await experimentsRepo.put(experiment);
      }

      experiment = { ...experiment, status: 'completed', completedAt: Date.now() };
      await experimentsRepo.put(experiment);
      toast('Experiment finished', {
        description: `${experiment.results.length} example${experiment.results.length === 1 ? '' : 's'} evaluated.`,
        tone: 'success',
      });
    } catch (err) {
      experiment = {
        ...experiment,
        status: 'failed',
        completedAt: Date.now(),
        error: err instanceof Error ? err.message : String(err),
      };
      await experimentsRepo.put(experiment);
      toast('Experiment failed', { description: experiment.error, tone: 'error' });
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    const id = deleting.id;
    await experimentsRepo.remove(id);
    if (experimentId === id) {
      const next = experiments.find((experiment) => experiment.id !== id);
      setExperimentId(next?.id ?? '');
    }
    if (compareIds.includes(id)) setCompareParam(compareIds.filter((entry) => entry !== id).join(','));
    toast('Experiment deleted', { description: deleting.name });
    setDeleting(null);
  }

  const expectedCount = useMemo(() => {
    if (!selected) return undefined;
    return examples.filter((example) => example.datasetId === selected.datasetId && example.split === selected.split).length;
  }, [selected, examples]);

  return (
    <div>
      <PageHeader
        title="Experiments"
        description="Run prompts and models across dataset splits, score outputs with evaluators, and compare variants row by row."
        actions={
          <>
            {!experiments.length && (
              <Button variant="secondary" onClick={() => void loadStarter()} disabled={seeding}>
                <Sparkles className="h-3.5 w-3.5" /> {seeding ? 'Loading…' : 'Load starter content'}
              </Button>
            )}
            <Button variant="primary" onClick={() => setNewOpen(true)}>
              <Plus className="h-3.5 w-3.5" /> New experiment
            </Button>
          </>
        }
      >
        <Segmented
          options={[
            { value: 'runs', label: 'Experiments' },
            { value: 'compare', label: 'Compare' },
          ]}
          value={tab}
          onChange={(value) => setTab(value)}
          ariaLabel="Experiment views"
        />
      </PageHeader>

      {tab === 'compare' ? (
        <CompareView
          experiments={experiments}
          datasets={datasets}
          evaluators={evaluators}
          compareIds={compareIds}
          onChangeCompareIds={(ids) => setCompareParam(ids.join(','))}
          onLoadStarter={() => void loadStarter()}
        />
      ) : (
        <>
          {experimentsLoading && !experiments.length ? (
            <div className="grid gap-3 lg:grid-cols-[320px_minmax(0,1fr)]">
              <div className="skeleton h-56" />
              <div className="skeleton h-96" />
            </div>
          ) : !experiments.length ? (
            <EmptyState
              icon={<FlaskConical className="h-5 w-5" />}
              title="No experiments yet"
              description="Create an experiment to run a prompt and model over a dataset split. Every output is scored with your evaluators and kept for comparison."
              action={
                <>
                  <Button variant="primary" onClick={() => setNewOpen(true)}>
                    <Plus className="h-3.5 w-3.5" /> New experiment
                  </Button>
                  <Button variant="secondary" onClick={() => void loadStarter()} disabled={seeding}>
                    <Sparkles className="h-3.5 w-3.5" /> Load starter content
                  </Button>
                </>
              }
            />
          ) : (
            <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
              <Card className="h-fit p-3 lg:sticky lg:top-[72px]">
                <div className="flex items-center justify-between gap-2 px-1 pb-2">
                  <h2 className="text-[13px] font-semibold text-fg">Experiments</h2>
                  <span className="text-[11px] text-fg-3">{experiments.length} total</span>
                </div>
                <div className="flex flex-col gap-1">
                  {sorted.map((experiment) => {
                    const active = experiment.id === experimentId;
                    const agg = aggregateExperiment(experiment);
                    const checked = compareIds.includes(experiment.id);
                    return (
                      <div
                        key={experiment.id}
                        className={cn(
                          'flex items-start gap-2 rounded-lg border p-2 transition-colors',
                          active ? 'border-accent/40 bg-accent-soft/50' : 'border-transparent hover:bg-surface-2',
                        )}
                      >
                        <Checkbox
                          className="mt-1"
                          checked={checked}
                          onCheckedChange={() => toggleCompare(experiment.id)}
                          aria-label={`Select ${experiment.name} for comparison`}
                        />
                        <button
                          type="button"
                          onClick={() => setExperimentId(experiment.id)}
                          className="min-w-0 flex-1 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                        >
                          <span className="flex items-center justify-between gap-2">
                            <span className="truncate text-[12.5px] font-semibold text-fg" title={experiment.name}>
                              {experiment.name}
                            </span>
                            <StatusBadge status={experiment.status} />
                          </span>
                          <span className="mt-0.5 block truncate text-[11px] text-fg-3">
                            {datasetName(experiment.datasetId)} · {experiment.split} · {timeAgo(experiment.createdAt / 1000)}
                          </span>
                          <span className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-fg-3">
                            <span>
                              {experiment.results.length} row{experiment.results.length === 1 ? '' : 's'}
                            </span>
                            {agg.avgScore != null && <span>avg {formatPercent(agg.avgScore)}</span>}
                            {agg.meanLatencyMs != null && <span>{formatMs(agg.meanLatencyMs)}</span>}
                          </span>
                        </button>
                      </div>
                    );
                  })}
                </div>
                {compareIds.length > 0 && (
                  <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-accent/30 bg-accent-soft/50 px-3 py-2">
                    <span className="text-[11.5px] text-fg-2">{compareIds.length} selected for compare</span>
                    <Button variant="subtle" size="xs" onClick={() => setTab('compare')}>
                      Compare <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                )}
                <p className="mt-3 px-1 text-[11px] leading-relaxed text-fg-3">
                  Tick experiments to compare them. Pick two or more on the same dataset.
                </p>
              </Card>

              {selected ? (
                <ExperimentDetail
                  experiment={selected}
                  dataset={datasets.find((dataset) => dataset.id === selected.datasetId)}
                  evaluators={evaluators}
                  expectedCount={expectedCount}
                  onDelete={() => setDeleting(selected)}
                  onCompare={() => {
                    if (!compareIds.includes(selected.id) && compareIds.length < 4) {
                      setCompareParam([...compareIds, selected.id].join(','));
                    }
                    setTab('compare');
                  }}
                />
              ) : (
                <EmptyState compact title="Select an experiment" description="Choose an experiment from the list to view its results." />
              )}
            </div>
          )}
          <ImportedRuns />
        </>
      )}

      <NewExperimentDialog
        open={newOpen}
        onClose={() => setNewOpen(false)}
        datasets={datasets}
        prompts={prompts}
        evaluators={evaluators}
        modelConfigs={modelConfigs}
        examples={examples}
        onSubmit={(input) => void createAndRun(input)}
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => { if (!open) setDeleting(null); }}
        title="Delete experiment?"
        description={deleting ? `“${deleting.name}” and its recorded results will be removed from this browser.` : undefined}
        confirmLabel="Delete experiment"
        onConfirm={() => void confirmDelete()}
      />

      {tab === 'runs' && !experiments.length && datasets.length > 0 && evaluators.length === 0 && (
        <p className="mt-4 text-center text-xs text-fg-3">
          Experiments need at least one evaluator. Create one on the Evaluators page or load starter content.
        </p>
      )}
    </div>
  );
}
