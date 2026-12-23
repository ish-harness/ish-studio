import { useNavigate } from '@tanstack/react-router';
import { Database, ExternalLink, FlaskConical, Square, Table } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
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
import { Badge, type BadgeTone } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Checkbox } from '../../components/ui/Checkbox';
import { EmptyState } from '../../components/ui/EmptyState';
import { Field, Input, Select } from '../../components/ui/Input';
import { MetricCard } from '../../components/ui/MetricCard';
import { Spinner } from '../../components/ui/Spinner';
import { formatCost, formatMs, formatTokens, truncate } from '../../lib/format';
import { uid } from '../../lib/id';
import { exampleValues, recordToText } from '../../lib/prompts';
import { renderTemplate } from '../../lib/template';

const PROVIDERS = [
  { value: 'mock', label: 'Local mock' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'gemini', label: 'Gemini' },
  { value: 'custom', label: 'OpenAI-compatible' },
];

function buildMessages(example: Example, prompt: Prompt | undefined): { role: string; content: string }[] {
  const values = exampleValues(example.inputs);
  if (prompt) {
    const source =
      prompt.type === 'chat' && (prompt.messages?.length ?? 0) > 0
        ? prompt.messages
            .filter((message) => message.role !== 'placeholder')
            .map((message) => ({
              role: message.role === 'tool' ? 'user' : message.role,
              content: message.content ?? '',
            }))
        : [{ role: 'user', content: prompt.template || '{input}' }];
    const rendered = source
      .map((message) => ({ role: message.role, content: renderTemplate(message.content, values) }))
      .filter((message) => message.content.trim().length > 0);
    if (rendered.length) return rendered;
  }
  return [{ role: 'user', content: String(values.input ?? '') }];
}

function exampleInputText(example: Example): string {
  return recordToText(example.inputs, ['input', 'question']);
}

function exampleReferenceText(example: Example): string | undefined {
  if (!example.outputs) return undefined;
  const text = recordToText(example.outputs, ['output', 'sql', 'answer']);
  return text || undefined;
}

function scoreBadgeTone(result: EvalResult | undefined): BadgeTone {
  if (!result) return 'neutral';
  if (result.error) return 'bad';
  if (result.passed === true) return 'ok';
  if (result.passed === false) return 'bad';
  if (result.numeric >= 0.75) return 'ok';
  if (result.numeric >= 0.5) return 'warn';
  return 'bad';
}

function scoreLabel(result: EvalResult): string {
  if (result.error) return 'error';
  if (typeof result.value === 'boolean') return result.value ? 'pass' : 'fail';
  if (typeof result.value === 'number') return Number.isInteger(result.value) ? String(result.value) : result.value.toFixed(2);
  return String(result.value);
}

function mean(values: number[]): number {
  if (!values.length) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function DatasetRunnerPanel() {
  const navigate = useNavigate();
  const { items: datasets } = useRepoList(datasetsRepo);
  const { items: examples } = useRepoList(examplesRepo);
  const { items: evaluators } = useRepoList(evaluatorsRepo);
  const { items: presets } = useRepoList(modelConfigsRepo);
  const { items: prompts } = useRepoList(promptsRepo);

  const [datasetId, setDatasetId] = useState('');
  const [split, setSplit] = useState('');
  const [evalIds, setEvalIds] = useState<string[]>([]);
  const [presetId, setPresetId] = useState('');
  const [provider, setProvider] = useState('mock');
  const [model, setModel] = useState('');
  const [temperature, setTemperature] = useState('0.2');
  const [promptId, setPromptId] = useState('');
  const [runName, setRunName] = useState('');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [rows, setRows] = useState<ExperimentExampleResult[]>([]);
  const [variantId, setVariantId] = useState<string>('');
  const [savedExperimentId, setSavedExperimentId] = useState('');
  const [note, setNote] = useState('');
  const [seeding, setSeeding] = useState(false);
  const cancelRef = useRef(false);

  const activeDataset = datasets.find((dataset) => dataset.id === datasetId) ?? datasets[0];
  const activeDatasetId = activeDataset?.id ?? '';
  const activeSplit = activeDataset && activeDataset.splits.includes(split) ? split : activeDataset?.splits[0] ?? 'test';
  const activePrompt = prompts.find((prompt) => prompt.id === promptId);
  const activePreset = presets.find((preset) => preset.id === presetId);
  const selectedEvaluators = useMemo(() => evaluators.filter((evaluator) => evalIds.includes(evaluator.id)), [evaluators, evalIds]);

  const datasetExamples = useMemo(
    () =>
      examples
        .filter((example) => example.datasetId === activeDatasetId && example.split === activeSplit)
        .sort((a, b) => a.createdAt - b.createdAt),
    [examples, activeDatasetId, activeSplit],
  );

  const applyPreset = (id: string) => {
    setPresetId(id);
    const preset = presets.find((item) => item.id === id);
    if (preset) {
      setProvider(preset.provider);
      setModel(preset.model);
      setTemperature(String(preset.temperature ?? 0.2));
    }
  };

  const toggleEvaluator = (id: string, checked: boolean) => {
    setEvalIds((prev) => (checked ? [...new Set([...prev, id])] : prev.filter((item) => item !== id)));
  };

  const loadStarter = async () => {
    setSeeding(true);
    try {
      await seedStarterData();
      toast('Starter content loaded', { tone: 'success' });
    } catch (err) {
      toast('Could not load starter content', { description: err instanceof Error ? err.message : undefined, tone: 'error' });
    } finally {
      setSeeding(false);
    }
  };

  const runExperiment = async () => {
    if (!activeDataset || running) return;
    if (!datasetExamples.length) {
      toast('No examples in this split', { description: 'Pick another split or add examples to the dataset.', tone: 'error' });
      return;
    }
    const id = uid('exp');
    const variant: ExperimentVariant = {
      id: uid('v'),
      name: `${activePreset?.name ?? `${provider}/${model.trim() || 'default'}`}${activePrompt ? ` · ${activePrompt.name}` : ''}`,
      provider,
      model: model.trim() || 'mock',
      temperature: Number.isFinite(Number(temperature)) && temperature !== '' ? Number(temperature) : 0.2,
      promptId: promptId || null,
    };
    const chosenEvaluators = selectedEvaluators;
    const createdAt = Date.now();
    let experiment: Experiment = {
      id,
      name: runName.trim() || `Run — ${activeDataset.name} · ${activeSplit}`,
      description: activePrompt ? `Prompt ${activePrompt.name} (draft as edited in Prompts).` : 'Direct model call without a prompt template.',
      datasetId: activeDataset.id,
      split: activeSplit,
      variants: [variant],
      evaluatorIds: chosenEvaluators.map((evaluator) => evaluator.id),
      status: 'running',
      createdAt,
      source: 'studio',
      results: [],
    };
    await experimentsRepo.put(experiment);
    cancelRef.current = false;
    setRunning(true);
    setVariantId(variant.id);
    setSavedExperimentId(id);
    setRows([]);
    setNote('');
    setProgress({ done: 0, total: datasetExamples.length });

    try {
      for (let index = 0; index < datasetExamples.length; index++) {
        if (cancelRef.current) break;
        const example = datasetExamples[index];
        const inputText = exampleInputText(example);
        const reference = exampleReferenceText(example);
        const row: ExperimentExampleResult = {
          exampleId: example.id,
          input: inputText,
          referenceOutput: reference,
          outputs: {},
          scores: {},
        };
        try {
          const result = await decide({
            messages: buildMessages(example, activePrompt),
            provider,
            model: model.trim() || undefined,
            temperature: Number.isFinite(Number(temperature)) && temperature !== '' ? Number(temperature) : 0.2,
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
                referenceOutput: reference,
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
        setRows([...experiment.results]);
        setProgress({ done: index + 1, total: datasetExamples.length });
      }

      const cancelled = cancelRef.current;
      experiment = {
        ...experiment,
        status: 'completed',
        completedAt: Date.now(),
        error: cancelled ? `Stopped after ${experiment.results.length} of ${datasetExamples.length} examples.` : undefined,
      };
      await experimentsRepo.put(experiment);
      setNote(cancelled ? `Stopped after ${experiment.results.length} of ${datasetExamples.length} examples. Partial results were saved.` : '');
      toast(cancelled ? 'Run stopped — partial experiment saved' : 'Experiment finished', {
        description: `${experiment.results.length} example${experiment.results.length === 1 ? '' : 's'} evaluated.`,
        tone: cancelled ? 'info' : 'success',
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
    } finally {
      setRunning(false);
      cancelRef.current = false;
    }
  };

  const stop = () => {
    cancelRef.current = true;
  };

  if (!datasets.length) {
    return (
      <EmptyState
        icon={<Database className="h-4 w-4" />}
        title="No datasets for a runner yet"
        description="A dataset holds the examples you evaluate. Load the starter content or create a dataset, then come back to run an experiment."
        action={
          <>
            <Button variant="primary" onClick={() => void loadStarter()} disabled={seeding}>
              {seeding ? 'Loading…' : 'Load starter content'}
            </Button>
            <Button variant="secondary" onClick={() => navigate({ to: '/datasets' } as never)}>
              Open Datasets
            </Button>
          </>
        }
      />
    );
  }

  const completedRows = rows;
  const allScores = completedRows.flatMap((row) => Object.values(row.scores).flatMap((variantScores) => Object.values(variantScores)));
  const validDurations = completedRows.map((row) => row.outputs[variantId]?.latencyMs).filter((value): value is number => typeof value === 'number');
  const validTokens = completedRows.map((row) => row.outputs[variantId]?.tokens).filter((value): value is number => typeof value === 'number');
  const validCosts = completedRows.map((row) => row.outputs[variantId]?.costUsd).filter((value): value is number => typeof value === 'number');

  return (
    <div className="min-w-0 space-y-4">
      <Card className="min-w-0 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-[13px] font-semibold text-fg">Experiment setup</h2>
            <p className="mt-0.5 text-xs text-fg-3">
              Run a prompt or model preset across a dataset split, score every row with evaluators, and save the run as an experiment.
            </p>
          </div>
          {savedExperimentId && !running && (
            <Button variant="secondary" size="sm" onClick={() => navigate({ to: '/experiments', search: { experiment: savedExperimentId } } as never)}>
              <ExternalLink className="h-3.5 w-3.5" /> Open in Experiments
            </Button>
          )}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Field label="Dataset" htmlFor="runner-dataset">
            <Select
              id="runner-dataset"
              value={activeDatasetId}
              onChange={(event) => {
                setDatasetId(event.target.value);
                setSplit('');
              }}
              className="w-full"
            >
              {datasets.map((dataset) => (
                <option key={dataset.id} value={dataset.id}>
                  {dataset.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Split" htmlFor="runner-split">
            <Select
              id="runner-split"
              value={activeSplit}
              onChange={(event) => setSplit(event.target.value)}
              className="w-full"
              disabled={!activeDataset}
            >
              {(activeDataset?.splits ?? []).map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Prompt" htmlFor="runner-prompt" hint="Rendered per example using the example inputs.">
            <Select id="runner-prompt" value={promptId} onChange={(event) => setPromptId(event.target.value)} className="w-full">
              <option value="">No prompt (raw input)</option>
              {prompts.map((prompt) => (
                <option key={prompt.id} value={prompt.id}>
                  {prompt.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Model preset" htmlFor="runner-preset">
            <Select id="runner-preset" value={presetId} onChange={(event) => applyPreset(event.target.value)} className="w-full">
              <option value="">Custom (use fields below)</option>
              {presets.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Field label="Provider" htmlFor="runner-provider">
            <Select id="runner-provider" value={provider} onChange={(event) => setProvider(event.target.value)} className="w-full">
              {PROVIDERS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Model" htmlFor="runner-model">
            <Input id="runner-model" value={model} onChange={(event) => setModel(event.target.value)} placeholder="Provider default" />
          </Field>
          <Field label="Temperature" htmlFor="runner-temperature">
            <Input
              id="runner-temperature"
              type="number"
              min={0}
              max={2}
              step={0.1}
              value={temperature}
              onChange={(event) => setTemperature(event.target.value)}
            />
          </Field>
          <Field label="Run name" htmlFor="runner-name">
            <Input
              id="runner-name"
              value={runName}
              onChange={(event) => setRunName(event.target.value)}
              placeholder={activeDataset ? `Run — ${activeDataset.name} · ${activeSplit}` : 'Run name'}
            />
          </Field>
        </div>

        <div className="mt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-medium text-fg-2">Evaluators</h3>
            <span className="text-[11px] text-fg-3">
              {selectedEvaluators.length} selected · {evaluators.length} in library
            </span>
          </div>
          {evaluators.length === 0 ? (
            <p className="mt-1.5 text-[11.5px] text-fg-3">
              No evaluators yet. You can still run the experiment; add evaluators in the Evaluators page to score rows.
            </p>
          ) : (
            <div className="mt-2 grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
              {evaluators.map((evaluator) => (
                <label
                  key={evaluator.id}
                  className="flex cursor-pointer items-center gap-2 rounded-lg border border-line bg-surface-2/50 px-2.5 py-2 text-xs text-fg-2 transition-colors hover:border-line-strong"
                >
                  <Checkbox
                    checked={evalIds.includes(evaluator.id)}
                    onCheckedChange={(checked) => toggleEvaluator(evaluator.id, checked === true)}
                    aria-label={`Use evaluator ${evaluator.name}`}
                  />
                  <span className="min-w-0 flex-1 truncate font-medium text-fg">{evaluator.name}</span>
                  <Badge tone={evaluator.type === 'llm' ? 'violet' : evaluator.type === 'code' ? 'info' : evaluator.type === 'pairwise' ? 'accent' : 'neutral'}>
                    {evaluator.type}
                  </Badge>
                </label>
              ))}
            </div>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">
          <div className="min-w-0 flex-1 basis-full text-[11px] leading-relaxed text-fg-3 sm:basis-[240px]">
            Calls <code className="font-mono text-fg-2">POST /api/decide</code> once per example, then runs the selected evaluators in this browser. The experiment is
            saved to the Experiments page as rows complete.
          </div>
          {running ? (
            <Button variant="secondary" onClick={stop}>
              <Square className="h-3.5 w-3.5" /> Stop
            </Button>
          ) : null}
          <Button variant="primary" onClick={() => void runExperiment()} disabled={running || !datasetExamples.length}>
            <FlaskConical className="h-3.5 w-3.5" /> {running ? `Running ${progress.done}/${progress.total}…` : 'Run experiment'}
          </Button>
        </div>

        {(running || note) && (
          <div className="mt-3 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-fg-3">
              <span>{running ? `Running ${progress.done} of ${progress.total}` : note}</span>
              <span>{progress.total ? Math.round((progress.done / progress.total) * 100) : 0}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}>
              <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${progress.total ? Math.round((progress.done / progress.total) * 100) : 0}%` }} />
            </div>
          </div>
        )}
        {!datasetExamples.length && (
          <p className="mt-3 rounded-lg border border-warn/30 bg-warn-soft px-3 py-2 text-xs text-warn">
            This split has no examples. Add examples in Datasets or choose another split before running.
          </p>
        )}
      </Card>

      {rows.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard label="Examples scored" value={`${completedRows.length} / ${progress.total || datasetExamples.length}`} />
          <MetricCard label="Mean evaluator score" value={allScores.length ? `${Math.round(mean(allScores.map((score) => score.numeric)) * 100)}%` : '—'} hint={allScores.length ? `${allScores.length} scores` : 'No evaluator scores yet'} />
          <MetricCard label="Mean latency" value={validDurations.length ? formatMs(mean(validDurations)) : '—'} />
          <MetricCard label="Mean tokens / cost" value={validTokens.length ? formatTokens(Math.round(mean(validTokens))) : '—'} hint={validCosts.length ? formatCost(mean(validCosts)) : undefined} />
        </div>
      )}

      <div className="grid min-w-0 gap-4 xl:grid-cols-2">
        <Card className="min-w-0 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 text-[13px] font-semibold text-fg">
              <Table className="h-3.5 w-3.5 text-fg-3" /> Examples in this split
            </h2>
            <div className="flex items-center gap-2">
              <Badge tone="neutral">{datasetExamples.length} examples</Badge>
              {activeDataset && (
                <Button size="xs" variant="ghost" onClick={() => navigate({ to: '/datasets', search: { dataset: activeDataset.id } } as never)}>
                  Open dataset <ExternalLink className="h-3 w-3" />
                </Button>
              )}
            </div>
          </div>
          {datasetExamples.length === 0 ? (
            <EmptyState
              compact
              className="mt-3"
              title="No examples in this split"
              description="Choose another split or add examples to the dataset."
            />
          ) : (
            <div className="mt-3 max-h-[340px] overflow-auto rounded-lg border border-line">
              <table className="table-base">
                <thead>
                  <tr>
                    <th style={{ width: 36 }}>#</th>
                    <th>Input</th>
                    <th>Reference output</th>
                  </tr>
                </thead>
                <tbody>
                  {datasetExamples.map((example, index) => (
                    <tr key={example.id}>
                      <td className="text-fg-3">{index + 1}</td>
                      <td title={exampleInputText(example)}>{truncate(exampleInputText(example), 140)}</td>
                      <td title={exampleReferenceText(example) ?? ''}>{truncate(exampleReferenceText(example) ?? '—', 140)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card className="min-w-0 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[13px] font-semibold text-fg">Results</h2>
            {running && <Spinner label="Evaluating…" />}
          </div>
          {rows.length === 0 ? (
            <p className="mt-3 rounded-lg border border-dashed border-line px-3 py-8 text-center text-xs leading-relaxed text-fg-3">
              {running ? 'Waiting for the first example to finish…' : 'Rows appear here as each example is generated and scored.'}
            </p>
          ) : (
            <div className="mt-3 max-h-[420px] space-y-2.5 overflow-y-auto pr-1">
              {rows.map((row, index) => {
                const output = row.outputs[variantId];
                const variantScores = row.scores[variantId] ?? {};
                return (
                  <div key={`${row.exampleId}-${index}`} className="rounded-lg border border-line bg-surface-2/50 p-3">
                    <div className="flex items-start gap-2">
                      <span className="mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded bg-surface-3 text-[10px] font-semibold text-fg-3">
                        {index + 1}
                      </span>
                      <p className="min-w-0 flex-1 text-[12px] font-medium leading-snug text-fg">{truncate(row.input, 200)}</p>
                    </div>
                    <div className="mt-2 pl-7">
                      {output?.error ? (
                        <p className="rounded-md border border-bad/30 bg-bad-soft px-2.5 py-1.5 text-[11.5px] text-bad">Failed: {output.error}</p>
                      ) : (
                        <p className="whitespace-pre-wrap break-words text-[12px] leading-relaxed text-fg-2">{truncate(output?.output ?? '—', 420)}</p>
                      )}
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {output?.latencyMs != null && <Badge tone="neutral">{formatMs(output.latencyMs)}</Badge>}
                        {output?.tokens != null && <Badge tone="info">{formatTokens(output.tokens)} tokens</Badge>}
                        {output?.costUsd != null && <Badge tone="violet">{formatCost(output.costUsd)}</Badge>}
                      </div>
                      {selectedEvaluators.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {selectedEvaluators.map((evaluator) => {
                            const result = variantScores[evaluator.id];
                            if (!result) {
                              return (
                                <Badge key={evaluator.id} tone="neutral">
                                  {evaluator.name}: —
                                </Badge>
                              );
                            }
                            return (
                              <span key={evaluator.id} title={result.reasoning ?? result.error ?? undefined} className="inline-flex">
                                <Badge tone={scoreBadgeTone(result)}>
                                  {evaluator.name}: {scoreLabel(result)}
                                </Badge>
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
