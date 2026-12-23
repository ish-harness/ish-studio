import { useEffect, useMemo, useState } from 'react';
import { FlaskConical, Info } from 'lucide-react';
import type { Dataset, Evaluator, Example, ModelConfig, Prompt } from '../../api/studio/types';
import { evaluatorTypeLabel } from '../../api/studio/evaluators';
import { Badge, type BadgeTone } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Checkbox } from '../../components/ui/Checkbox';
import { Dialog, DialogContent } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { Field, Input, Select, Textarea } from '../../components/ui/Input';
import { PROVIDER_OPTIONS, type ExperimentInput } from './utils';

export interface NewExperimentDialogProps {
  open: boolean;
  onClose: () => void;
  datasets: Dataset[];
  prompts: Prompt[];
  evaluators: Evaluator[];
  modelConfigs: ModelConfig[];
  examples: Example[];
  onSubmit: (input: ExperimentInput) => void;
}

const TYPE_TONES: Record<string, BadgeTone> = {
  llm: 'accent',
  code: 'info',
  heuristic: 'ok',
  pairwise: 'violet',
};

export function NewExperimentDialog({
  open,
  onClose,
  datasets,
  prompts,
  evaluators,
  modelConfigs,
  examples,
  onSubmit,
}: NewExperimentDialogProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [datasetId, setDatasetId] = useState('');
  const [split, setSplit] = useState('');
  const [presetId, setPresetId] = useState('custom');
  const [provider, setProvider] = useState('mock');
  const [model, setModel] = useState('mock');
  const [temperature, setTemperature] = useState('0.2');
  const [promptId, setPromptId] = useState('');
  const [selectedEvaluators, setSelectedEvaluators] = useState<string[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    const firstDataset = datasets[0];
    const preset =
      modelConfigs.find((config) => config.id === 'mc_mock') ??
      modelConfigs.find((config) => config.provider === 'mock') ??
      modelConfigs[0];
    setName('');
    setDescription('');
    setDatasetId(firstDataset?.id ?? '');
    setSplit(firstDataset?.splits[0] ?? 'test');
    setPresetId(preset?.id ?? 'custom');
    setProvider(preset?.provider ?? 'mock');
    setModel(preset?.model ?? 'mock');
    setTemperature(String(preset?.temperature ?? 0.2));
    setPromptId('');
    const defaultEvaluators = evaluators.filter((evaluator) => evaluator.type === 'heuristic').map((evaluator) => evaluator.id);
    setSelectedEvaluators((defaultEvaluators.length ? defaultEvaluators : evaluators.slice(0, 1).map((evaluator) => evaluator.id)).slice(0, 3));
    setError('');
    // Reset only when the dialog opens; lists are stable enough for defaults.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const dataset = datasets.find((entry) => entry.id === datasetId);
  const splits = dataset?.splits ?? [];
  const splitCount = useMemo(
    () => examples.filter((example) => example.datasetId === datasetId && example.split === split).length,
    [examples, datasetId, split],
  );

  function changeDataset(nextId: string) {
    setDatasetId(nextId);
    const next = datasets.find((entry) => entry.id === nextId);
    setSplit(next?.splits[0] ?? 'test');
    setError('');
  }

  function changePreset(nextId: string) {
    setPresetId(nextId);
    const preset = modelConfigs.find((config) => config.id === nextId);
    if (preset) {
      setProvider(preset.provider);
      setModel(preset.model);
      setTemperature(String(preset.temperature ?? 0.2));
    }
  }

  function toggleEvaluator(id: string) {
    setSelectedEvaluators((current) => (current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]));
    setError('');
  }

  function submit() {
    if (!name.trim()) {
      setError('Give the experiment a name.');
      return;
    }
    if (!dataset) {
      setError('Choose a dataset.');
      return;
    }
    if (splitCount === 0) {
      setError('The selected split has no examples. Add examples or pick another split.');
      return;
    }
    if (!selectedEvaluators.length) {
      setError('Choose at least one evaluator.');
      return;
    }
    const parsedTemperature = temperature.trim() === '' ? undefined : Number(temperature);
    if (parsedTemperature !== undefined && (!Number.isFinite(parsedTemperature) || parsedTemperature < 0 || parsedTemperature > 2)) {
      setError('Temperature must be between 0 and 2.');
      return;
    }
    const preset = modelConfigs.find((config) => config.id === presetId);
    onSubmit({
      name: name.trim(),
      description: description.trim() || undefined,
      datasetId: dataset.id,
      split,
      provider: provider || 'mock',
      model: model.trim() || 'mock',
      temperature: parsedTemperature,
      promptId: promptId || null,
      evaluatorIds: selectedEvaluators,
      presetName: preset?.name,
    });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent
        title="New experiment"
        description="Run a prompt and model over a dataset split, then score each output with your evaluators."
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" form="experiment-form">
              <FlaskConical className="h-3.5 w-3.5" /> Run experiment
            </Button>
          </>
        }
      >
        {!datasets.length || !evaluators.length ? (
          <EmptyState
            compact
            title={!datasets.length ? 'Add a dataset first' : 'Add an evaluator first'}
            description="Experiments need a dataset with examples and at least one evaluator. Load starter content from the Datasets or Evaluators page to get both."
          />
        ) : (
          <form
            id="experiment-form"
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name" htmlFor="exp-name" required className="sm:col-span-2">
                <Input
                  id="exp-name"
                  autoFocus
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    setError('');
                  }}
                  placeholder="e.g. support-reply v4 vs baseline"
                />
              </Field>
              <Field label="Description (optional)" htmlFor="exp-description" className="sm:col-span-2">
                <Textarea
                  id="exp-description"
                  rows={2}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="What are you testing?"
                />
              </Field>
              <Field label="Dataset" htmlFor="exp-dataset" required>
                <Select id="exp-dataset" value={datasetId} onChange={(event) => changeDataset(event.target.value)} className="w-full">
                  {datasets.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="Split"
                htmlFor="exp-split"
                required
                hint={splitCount === 1 ? '1 example in this split' : `${splitCount} examples in this split`}
              >
                <Select
                  id="exp-split"
                  value={split}
                  onChange={(event) => {
                    setSplit(event.target.value);
                    setError('');
                  }}
                  className="w-full"
                >
                  {splits.map((entry) => (
                    <option key={entry} value={entry}>
                      {entry}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>

            <div className="rounded-xl border border-line bg-surface-2/50 p-3">
              <p className="mb-2 text-xs font-semibold text-fg-2">Model &amp; prompt</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Model preset" htmlFor="exp-preset">
                  <Select id="exp-preset" value={presetId} onChange={(event) => changePreset(event.target.value)} className="w-full">
                    {modelConfigs.map((config) => (
                      <option key={config.id} value={config.id}>
                        {config.name} · {config.provider}/{config.model}
                      </option>
                    ))}
                    <option value="custom">Custom provider / model</option>
                  </Select>
                </Field>
                <Field label="Prompt" htmlFor="exp-prompt">
                  <Select id="exp-prompt" value={promptId} onChange={(event) => setPromptId(event.target.value)} className="w-full">
                    <option value="">No prompt — send raw input</option>
                    {prompts.map((prompt) => (
                      <option key={prompt.id} value={prompt.id}>
                        {prompt.name} ({prompt.type})
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Provider" htmlFor="exp-provider">
                  <Select
                    id="exp-provider"
                    value={provider}
                    onChange={(event) => {
                      setProvider(event.target.value);
                      setPresetId('custom');
                    }}
                    className="w-full"
                  >
                    {PROVIDER_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                    {!PROVIDER_OPTIONS.some((option) => option.value === provider) && <option value={provider}>{provider}</option>}
                  </Select>
                </Field>
                <div className="grid grid-cols-[minmax(0,1fr)_96px] gap-3">
                  <Field label="Model" htmlFor="exp-model">
                    <Input
                      id="exp-model"
                      value={model}
                      onChange={(event) => {
                        setModel(event.target.value);
                        setPresetId('custom');
                      }}
                      placeholder="gpt-4o-mini"
                    />
                  </Field>
                  <Field label="Temp." htmlFor="exp-temp">
                    <Input
                      id="exp-temp"
                      type="number"
                      min="0"
                      max="2"
                      step="0.1"
                      value={temperature}
                      onChange={(event) => setTemperature(event.target.value)}
                    />
                  </Field>
                </div>
              </div>
            </div>

            <fieldset>
              <legend className="mb-1.5 text-xs font-medium text-fg-2">
                Evaluators <span className="text-fg-3">({selectedEvaluators.length} selected)</span>
              </legend>
              <div className="max-h-56 overflow-y-auto rounded-xl border border-line bg-surface">
                {evaluators.map((evaluator) => (
                  <div key={evaluator.id} className="flex items-start gap-2.5 border-b border-line px-3 py-2 last:border-b-0">
                    <Checkbox
                      id={`exp-ev-${evaluator.id}`}
                      className="mt-0.5"
                      checked={selectedEvaluators.includes(evaluator.id)}
                      onCheckedChange={() => toggleEvaluator(evaluator.id)}
                      aria-label={`Use evaluator ${evaluator.name}`}
                    />
                    <label htmlFor={`exp-ev-${evaluator.id}`} className="min-w-0 flex-1 cursor-pointer">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[12.5px] font-medium text-fg">{evaluator.name}</span>
                        <Badge tone={TYPE_TONES[evaluator.type] ?? 'neutral'}>{evaluatorTypeLabel(evaluator.type)}</Badge>
                      </span>
                      {evaluator.description && (
                        <span className="mt-0.5 block line-clamp-1 text-[11px] text-fg-3">{evaluator.description}</span>
                      )}
                    </label>
                  </div>
                ))}
              </div>
            </fieldset>

            {error && (
              <p className="rounded-lg border border-bad/30 bg-bad-soft px-3 py-2 text-xs text-bad" role="alert">
                {error}
              </p>
            )}
            {modelConfigs.length === 0 && (
              <p className="text-[11px] text-fg-3">No model presets yet. Custom provider and model fields are used.</p>
            )}
            <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-fg-3">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Runs in this browser tab: each example calls ish-server /api/decide, then each evaluator scores the output. Keep the
              page open until it finishes (progress is saved per example).
            </p>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
